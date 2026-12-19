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

import { DEFAULT_STORE_PREFS } from '@/domain/storePreferences';
import { normalizeSavedStoresSelection } from '@/domain/stores';
import type { AppState } from '@/lib/app-state';
import {
  availFromRow,
  availToRow,
  consumptionFromRow,
  consumptionToRow,
  dietaryFromRow,
  dietaryToRow,
  emptyRemoteIds,
  eventFromRow,
  eventToRow,
  invFromRow,
  invToRow,
  listFromRow,
  listToRow,
  planFromRow,
  planToRow,
  predPrefsFromRow,
  predPrefsToRow,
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
  snapshotFromRow,
  snapshotToRow,
  storeFromRow,
  storePrefsFromRow,
  storePrefsToRow,
  storeToRow,
  subFeedbackFromRow,
  subFeedbackToRow,
  tripFromRow,
  tripToRow,
  type RemoteIds,
} from '@/lib/row-map';
import { DEFAULT_PREDICTION_PREFS } from '@/domain/predictions';
import type { DietaryPrefs, PredictionPrefs, StorePreferences } from '@/domain/types';
import { supabase } from '@/lib/supabase';

export { emptyRemoteIds, remoteIdsFromState, type RemoteIds };

// ---------- remote load ----------

/** Fetches the full account state. Throws on network failure. */
export async function loadRemoteState(): Promise<AppState> {
  const [
    inv,
    list,
    scans,
    purchases,
    recipes,
    prefs,
    plans,
    cooks,
    dietary,
    events,
    predPrefs,
    snaps,
    stores,
    trips,
    storePrefs,
    subFeedback,
    availability,
  ] = await Promise.all([
    supabase.from('inventory_items').select('*').order('added_at'),
    supabase.from('shopping_list_items').select('*').order('added_at'),
    supabase.from('scan_history').select('*').order('created_at', { ascending: false }),
    supabase.from('purchase_history').select('*').order('purchased_at'),
    supabase.from('saved_recipes').select('*').order('created_at'),
    supabase.from('ingredient_preferences').select('*').order('created_at'),
    supabase.from('meal_plans').select('*').order('week_start'),
    supabase.from('meal_consumption_history').select('*').order('cooked_at'),
    supabase.from('dietary_preferences').select('*').maybeSingle(),
    supabase.from('inventory_events').select('*').order('occurred_at'),
    supabase.from('prediction_preferences').select('*').maybeSingle(),
    supabase.from('prediction_history').select('*').order('predicted_at'),
    supabase.from('saved_stores').select('*').order('created_at', { ascending: false }),
    supabase.from('shopping_trips').select('*').order('shopped_at', { ascending: false }),
    supabase.from('store_preferences').select('*').maybeSingle(),
    supabase.from('substitution_feedback').select('*'),
    supabase
      .from('store_availability_observations')
      .select('*')
      .order('observed_at', { ascending: false }),
  ]);
  const err =
    inv.error ?? list.error ?? scans.error ?? purchases.error ?? recipes.error ??
    prefs.error ?? plans.error ?? cooks.error ?? dietary.error ?? events.error ??
    predPrefs.error ?? snaps.error;
  if (err) throw new Error(err.message);
  return {
    inventory: (inv.data ?? []).map(invFromRow),
    shoppingList: (list.data ?? []).map(listFromRow),
    scans: (scans.data ?? []).map(scanFromRow),
    purchases: (purchases.data ?? []).map(purchaseFromRow),
    savedRecipes: (recipes.data ?? []).map(recipeFromRow),
    preferences: (prefs.data ?? []).map(prefFromRow),
    mealPlans: (plans.data ?? []).map(planFromRow),
    consumptions: (cooks.data ?? []).map(consumptionFromRow),
    dietary: dietary.data ? dietaryFromRow(dietary.data) : { tags: [] },
    inventoryEvents: (events.data ?? []).map(eventFromRow),
    predictionPrefs: predPrefs.data ? predPrefsFromRow(predPrefs.data) : DEFAULT_PREDICTION_PREFS,
    predictionSnapshots: (snaps.data ?? []).map(snapshotFromRow),
    savedStores: stores.error
      ? []
      : normalizeSavedStoresSelection((stores.data ?? []).map(storeFromRow)),
    shoppingTrips: trips.error ? [] : (trips.data ?? []).map(tripFromRow),
    storePrefs:
      !storePrefs.error && storePrefs.data
        ? storePrefsFromRow(storePrefs.data)
        : { ...DEFAULT_STORE_PREFS },
    substitutionFeedback: subFeedback.error
      ? []
      : (subFeedback.data ?? []).map(subFeedbackFromRow),
    availabilityObservations: availability.error
      ? []
      : (availability.data ?? []).map(availFromRow),
  };
}

// ---------- replay-diff sync ----------

export type TableName =
  | 'inventory'
  | 'list'
  | 'scans'
  | 'purchases'
  | 'recipes'
  | 'prefs'
  | 'plans'
  | 'consumptions'
  | 'events'
  | 'snapshots'
  | 'stores'
  | 'trips'
  | 'subFeedback'
  | 'availability';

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
  plans: { table: 'meal_plans', toRow: planToRow as TableSpec['toRow'] },
  consumptions: {
    table: 'meal_consumption_history',
    toRow: consumptionToRow as TableSpec['toRow'],
    appendOnly: true,
  },
  events: {
    table: 'inventory_events',
    toRow: eventToRow as TableSpec['toRow'],
    appendOnly: true,
  },
  // Snapshots do update in place (resolved_at/outcome) — but rows are never
  // deleted, so treating the table as append-only is still correct: the
  // upsert covers resolutions and nothing is ever pruned.
  snapshots: {
    table: 'prediction_history',
    toRow: snapshotToRow as TableSpec['toRow'],
    appendOnly: true,
  },
  stores: {
    table: 'saved_stores',
    toRow: storeToRow as TableSpec['toRow'],
  },
  trips: {
    table: 'shopping_trips',
    toRow: tripToRow as TableSpec['toRow'],
  },
  subFeedback: {
    table: 'substitution_feedback',
    toRow: subFeedbackToRow as TableSpec['toRow'],
  },
  availability: {
    table: 'store_availability_observations',
    toRow: availToRow as TableSpec['toRow'],
    appendOnly: true,
  },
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
      // For saved_stores, ensure at most one row is selected remotely (clearing
      // any store selected on another device) before upserting so the partial
      // unique index `saved_stores_one_selected_idx` is never violated.
      if (collection === 'stores') {
        const selectedRow = rows.find((r) => r.selected === true);
        if (selectedRow && typeof selectedRow.id === 'string') {
          const { error: clearErr } = await supabase
            .from(spec.table)
            .update({ selected: false })
            .eq('user_id', userId)
            .eq('selected', true)
            .neq('id', selectedRow.id);
          if (clearErr) throw new Error(clearErr.message);
        }
      }
      const onConflict =
        collection === 'subFeedback'
          ? 'user_id,original_normalized,replacement_normalized'
          : 'id';
      const { error } = await supabase
        .from(spec.table)
        .upsert(rows, { onConflict });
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

// ---------- cooked meals (transactional) ----------

export interface CookDeductionInput {
  itemId: string;
  amount: number;
}

/**
 * Records a cooked meal in one transaction: consumption row, inventory
 * deductions (clamped ≥ 0), and the plan entry marked cooked. Safe to
 * retry — a repeated `batchId` is a server-side no-op.
 */
export async function recordCookedMeal(
  batchId: string,
  entryId: string | null,
  mealName: string,
  servings: number,
  ingredients: unknown[],
  deductions: CookDeductionInput[],
): Promise<void> {
  const { error } = await supabase.rpc('cook_meal', {
    p_batch_id: batchId,
    p_entry_id: entryId,
    p_meal_name: mealName,
    p_servings: servings,
    p_ingredients: ingredients,
    p_deductions: deductions,
  });
  if (error) throw new Error(error.message);
}

/** Upserts the single dietary-preferences row for the user. */
export async function pushDietary(userId: string, prefs: DietaryPrefs): Promise<boolean> {
  const { error } = await supabase
    .from('dietary_preferences')
    .upsert(dietaryToRow(userId, prefs), { onConflict: 'user_id' });
  if (error) {
    console.warn('sync dietary failed:', error.message);
    return false;
  }
  return true;
}

/** Upserts the single prediction-preferences row for the user. */
export async function pushPredictionPrefs(
  userId: string,
  prefs: PredictionPrefs,
): Promise<boolean> {
  const { error } = await supabase
    .from('prediction_preferences')
    .upsert(predPrefsToRow(userId, prefs), { onConflict: 'user_id' });
  if (error) {
    console.warn('sync prediction prefs failed:', error.message);
    return false;
  }
  return true;
}

/** Upserts the single store-preferences row for the user. */
export async function pushStorePrefs(
  userId: string,
  prefs: StorePreferences,
): Promise<boolean> {
  const { error } = await supabase
    .from('store_preferences')
    .upsert(storePrefsToRow(userId, prefs), { onConflict: 'user_id' });
  if (error) {
    console.warn('sync store prefs failed:', error.message);
    return false;
  }
  return true;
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
