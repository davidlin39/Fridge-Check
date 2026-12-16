import { describe, expect, it } from 'vitest';

import { emptyState, isEmptyState } from '@/lib/app-state';
import {
  emptyRemoteIds,
  invFromRow,
  invToRow,
  listFromRow,
  listToRow,
  purchaseFromRow,
  purchaseToRow,
  recipeFromRow,
  recipeToRow,
  remapLegacy,
  remoteIdsFromState,
  scanFromRow,
  scanToRow,
} from '@/lib/row-map';
import type { AppState } from '@/lib/app-state';
import type { InventoryItem, Meal, Purchase, ScanRecord, ShoppingListItem } from '@/domain/types';

const UID = 'u-1';
const inv: InventoryItem = {
  id: 'i-1', name: 'Milk', category: 'dairy', quantity: 2, unit: 'bottle',
  lowAt: 1, location: 'fridge', staple: true, expiresAt: '2025-01-02T00:00:00Z',
  addedAt: '2025-01-01T00:00:00Z',
};
const li: ShoppingListItem = {
  id: 'l-1', name: 'Eggs', category: 'dairy', quantity: 1, unit: 'dozen',
  checked: true, source: 'restock', reason: 'Running low', addedAt: '2025-01-01T00:00:00Z',
};
const sc: ScanRecord = {
  id: 's-1', createdAt: '2025-01-01T00:00:00Z', source: 'camera',
  detections: [{ name: 'Milk', category: 'dairy', confidence: 0.9, quantity: 1, unit: 'bottle' }],
};
const pu: Purchase = {
  id: 'p-1', name: 'Bread', category: 'bakery', quantity: 1, unit: 'pack',
  batchId: 'b-1', purchasedAt: '2025-01-01T00:00:00Z',
};
const meal: Meal = {
  id: 'm-1', name: 'Soup', servings: 2, prepMinutes: 15,
  ingredients: [{ name: 'Milk', category: 'dairy', quantity: 1, unit: 'cup' }],
  instructions: ['Boil.'],
};

describe('row mapping round-trips', () => {
  it('inventory survives row mapping', () => {
    expect(invFromRow(invToRow(UID, inv))).toEqual(inv);
  });
  it('inventory expires_at null -> undefined', () => {
    const noExp = { ...inv, expiresAt: undefined };
    expect(invFromRow(invToRow(UID, noExp)).expiresAt).toBeUndefined();
    expect(invToRow(UID, noExp).expires_at).toBeNull();
  });
  it('list survives row mapping incl. reason null', () => {
    expect(listFromRow(listToRow(UID, li))).toEqual(li);
    expect(listToRow(UID, { ...li, reason: undefined }).reason).toBeNull();
  });
  it('scan survives row mapping', () => {
    expect(scanFromRow(scanToRow(UID, sc))).toEqual(sc);
  });
  it('purchase survives row mapping incl. batch', () => {
    expect(purchaseFromRow(purchaseToRow(UID, pu))).toEqual(pu);
    expect(purchaseToRow(UID, { ...pu, batchId: undefined }).batch_id).toBe('single');
  });
  it('recipe survives row mapping; empty instructions -> undefined', () => {
    expect(recipeFromRow(recipeToRow(UID, meal))).toEqual(meal);
    const noInstr = { ...meal, instructions: undefined };
    expect(recipeFromRow(recipeToRow(UID, noInstr)).instructions).toBeUndefined();
  });
});

describe('remote id tracking', () => {
  it('remoteIdsFromState captures every collection', () => {
    const s: AppState = {
      inventory: [inv], shoppingList: [li], scans: [sc], purchases: [pu],
      savedRecipes: [meal], preferences: [], mealPlans: [], consumptions: [],
      dietary: { tags: [] },
      inventoryEvents: [], predictionSnapshots: [],
      predictionPrefs: {
        shoppingDays: [6], coverageDays: 7, reminderDays: 3,
        safetyDays: 0, autoSuggest: true, notificationsEnabled: false,
      },
    };
    const ids = remoteIdsFromState(s);
    expect(ids.inventory.has('i-1')).toBe(true);
    expect(ids.list.has('l-1')).toBe(true);
    expect(ids.scans.has('s-1')).toBe(true);
    expect(ids.purchases.has('p-1')).toBe(true);
    expect(ids.recipes.has('m-1')).toBe(true);
    expect([...emptyRemoteIds().inventory].length).toBe(0);
  });
});

describe('empty-state detection', () => {
  it('empty and undefined are empty', () => {
    expect(isEmptyState(emptyState())).toBe(true);
    expect(isEmptyState(undefined)).toBe(true);
    expect(isEmptyState({})).toBe(true);
  });
  it('any collection with rows is non-empty', () => {
    expect(isEmptyState({ ...emptyState(), inventory: [inv] })).toBe(false);
    expect(isEmptyState({ ...emptyState(), savedRecipes: [meal] })).toBe(false);
  });
});

describe('legacy migration remap', () => {
  const seq = (() => { let n = 0; return () => `uuid-${++n}`; })();
  const legacy: Partial<AppState> = {
    inventory: [{ ...inv, id: 'inv-old' }],
    shoppingList: [{ ...li, id: 'list-old', checked: false }],
    scans: [{ ...sc, id: 'scan-old', imageUri: 'file:///photo.jpg' }],
    purchases: [{ id: 'pur-old', name: 'X', category: 'other', purchasedAt: 't' } as Purchase],
  };
  const migrated = remapLegacy(legacy, seq);

  it('remaps every id and never reuses the legacy id', () => {
    const all = [
      ...migrated.inventory, ...migrated.shoppingList,
      ...migrated.scans, ...migrated.purchases,
    ];
    expect(all.every((x) => x.id.startsWith('uuid-'))).toBe(true);
    expect(new Set(all.map((x) => x.id)).size).toBe(all.length);
  });
  it('drops image URIs (photos are never uploaded)', () => {
    expect(migrated.scans[0].imageUri).toBeUndefined();
    expect(migrated.scans[0].detections).toEqual(sc.detections);
  });
  it('defaults missing purchase quantity/unit and shares one batch', () => {
    expect(migrated.purchases[0].quantity).toBe(1);
    expect(migrated.purchases[0].unit).toBe('count');
    expect(migrated.purchases[0].batchId).toMatch(/^legacy-import-/);
  });
  it('defaults missing inventory location from category', () => {
    const noLoc = { ...inv, id: 'x' };
    delete (noLoc as Partial<InventoryItem>).location;
    const m = remapLegacy({ inventory: [noLoc] }, seq);
    expect(m.inventory[0].location).toBe('fridge'); // dairy default
  });
  it('empty legacy migrates to empty state', () => {
    expect(isEmptyState(remapLegacy({}, seq))).toBe(true);
  });
});
