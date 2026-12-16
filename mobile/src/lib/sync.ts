/**
 * Supabase persistence for the app store.
 *
 * Strategy: collections are small (dozens of rows), so each mutation replays
 * the changed collection — upsert every local row, delete remote rows that
 * disappeared. Self-healing: a failed push is naturally retried by the next
 * mutation. Append-only tables (scans, purchases) only ever insert.
 * Row<->domain mapping lives in `row-map.ts` (pure, unit-tested).
 */

import * as Crypto from 'expo-crypto';

import type { AppState } from '@/lib/app-state';
import {
  emptyRemoteIds,
  invFromRow,
  invToRow,
  listFromRow,
  listToRow,
  prefFromRow,
  prefToRow,
  purchaseFromRow,
  purchaseToRow,
  recipeFromRow,
  recipeToRow,
  remapLegacy,
  remoteIdsFromState,
  scanFromRow,
  scanToRow,
  type RemoteIds,
} from '@/lib/row-map';
import { supabase } from '@/lib/supabase';

export { emptyRemoteIds, remoteIdsFromState, type RemoteIds };

// ---------- remote load ----------

/** Fetches the full account state. Throws on network failure. */
export async function loadRemoteState(): Promise<AppState> {
  const [inv, list, scans, purchases, recipes, prefs] = await Promise.all([
    supabase.from('inventory_items').select('*').order('added_at'),
    supabase.from('shopping_list_items').select('*').order('added_at'),
    supabase.from('scan_history').select('*').order('created_at', { ascending: false }),
    supabase.from('purchase_history').select('*').order('purchased_at'),
    supabase.from('saved_recipes').select('*').order('created_at'),
    supabase.from('ingredient_preferences').select('*').order('created_at'),
  ]);
  const err =
    inv.error ?? list.error ?? scans.error ?? purchases.error ?? recipes.error ?? prefs.error;
  if (err) throw new Error(err.message);
  return {
    inventory: (inv.data ?? []).map(invFromRow),
    shoppingList: (list.data ?? []).map(listFromRow),
    scans: (scans.data ?? []).map(scanFromRow),
    purchases: (purchases.data ?? []).map(purchaseFromRow),
    savedRecipes: (recipes.data ?? []).map(recipeFromRow),
    preferences: (prefs.data ?? []).map(prefFromRow),
  };
}

// ---------- replay-diff sync ----------

export type TableName = 'inventory' | 'list' | 'scans' | 'purchases' | 'recipes' | 'prefs';

interface TableSpec {
  table: string;
  toRow: (userId: string, item: never) => Record<string, unknown>;
  /** Append-only tables never delete remote rows. */
  appendOnly?: boolean;
}

const TABLES: Record<TableName, TableSpec> = {
  inventory: { table: 'inventory_items', toRow: invToRow as TableSpec['toRow'] },
  list: { table: 'shopping_list_items', toRow: listToRow as TableSpec['toRow'] },
  scans: { table: 'scan_history', toRow: scanToRow as TableSpec['toRow'], appendOnly: true },
  purchases: { table: 'purchase_history', toRow: purchaseToRow as TableSpec['toRow'], appendOnly: true },
  recipes: { table: 'saved_recipes', toRow: recipeToRow as TableSpec['toRow'] },
  prefs: { table: 'ingredient_preferences', toRow: prefToRow as TableSpec['toRow'] },
};

/**
 * Pushes `items` for `collection`: upserts everything local, deletes remote
 * rows missing locally (unless append-only). Mutates `remoteIds` to match.
 * Returns true on success.
 */
export async function pushCollection(
  userId: string,
  collection: TableName,
  items: { id: string }[],
  remoteIds: RemoteIds,
): Promise<boolean> {
  const spec = TABLES[collection];
  const known = remoteIds[collection];
  try {
    if (items.length) {
      const rows = items.map((it) => spec.toRow(userId, it as never));
      const { error } = await supabase
        .from(spec.table)
        .upsert(rows, { onConflict: 'id' });
      if (error) throw new Error(error.message);
    }
    if (!spec.appendOnly) {
      const gone = [...known].filter((id) => !items.some((it) => it.id === id));
      if (gone.length) {
        const { error } = await supabase.from(spec.table).delete().in('id', gone);
        if (error) throw new Error(error.message);
      }
    }
    remoteIds[collection] = new Set(items.map((it) => it.id));
    return true;
  } catch (err) {
    console.warn(`sync ${collection} failed:`, err instanceof Error ? err.message : err);
    return false;
  }
}

// ---------- purchases (transactional) ----------

export interface PurchaseItemInput {
  /** Client-generated uuid so the RPC writes the same id the app holds. */
  id?: string;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  location?: string;
}

/**
 * Records a checked-out shopping batch in one transaction: purchase rows,
 * inventory upserts, and removal of the checked list items. Safe to retry —
 * a repeated `batchId` is a server-side no-op.
 */
export async function recordPurchaseBatch(
  batchId: string,
  items: PurchaseItemInput[],
  listItemIds: string[],
): Promise<void> {
  const { error } = await supabase.rpc('record_purchases', {
    p_batch_id: batchId,
    p_items: items,
    p_list_item_ids: listItemIds,
  });
  if (error) throw new Error(error.message);
}

// ---------- one-time legacy import ----------

/**
 * Uploads a pre-auth snapshot, remapping every id to a fresh uuid (via
 * `remapLegacy`). Merges with (never overwrites) existing cloud rows.
 * Returns the migrated state in domain form so the store can hydrate it.
 */
export async function importLegacyState(
  userId: string,
  legacy: Partial<AppState>,
): Promise<AppState> {
  const migrated = remapLegacy(legacy, () => Crypto.randomUUID());

  if (migrated.inventory.length) {
    const { error } = await supabase
      .from('inventory_items')
      .upsert(migrated.inventory.map((it) => invToRow(userId, it)), { onConflict: 'id' });
    if (error) throw new Error(error.message);
  }
  if (migrated.shoppingList.length) {
    const { error } = await supabase
      .from('shopping_list_items')
      .upsert(migrated.shoppingList.map((it) => listToRow(userId, it)), { onConflict: 'id' });
    if (error) throw new Error(error.message);
  }
  if (migrated.scans.length) {
    const { error } = await supabase
      .from('scan_history')
      .insert(migrated.scans.map((s) => scanToRow(userId, s)));
    if (error) throw new Error(error.message);
  }
  if (migrated.purchases.length) {
    const { error } = await supabase
      .from('purchase_history')
      .insert(migrated.purchases.map((p) => purchaseToRow(userId, p)));
    if (error) throw new Error(error.message);
  }

  return migrated;
}

export const newBatchId = () => Crypto.randomUUID();
