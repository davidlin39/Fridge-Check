/**
 * Autofill for manual entry: builds a catalog of grocery items the app
 * already knows about — preferences, inventory, purchases, scans, saved
 * recipe ingredients — topped up with COMMON_STAPLES, then ranks matches
 * for a partially-typed name.
 *
 * Pure functions — deterministic, offline, unit-testable.
 */

import { normalizeName } from './inventory';
import { COMMON_STAPLES, normalizeIngredient } from './personalization';
import type {
  Category,
  IngredientPreference,
  InventoryItem,
  Meal,
  Purchase,
  ScanRecord,
  Unit,
} from './types';

export interface ItemSuggestion {
  /** normalizeIngredient() key — dedupe/lookup anchor. */
  key: string;
  name: string;
  category: Category;
  unit: Unit;
  /** Typical buy-again amount when known, else 1. */
  quantity: number;
  /** True when learned from the user's own data (not the staples list). */
  personal: boolean;
}

interface Entry {
  name?: string;
  category?: Category;
  unit?: Unit;
  quantity?: number;
  personal: boolean;
}

/**
 * One suggestion per known ingredient. Fields fill in precedence order —
 * explicit preferences first, then the user's own records (inventory,
 * newest purchase, scan sightings, recipe ingredients), then the generic
 * staples list for anything still unknown.
 */
export function knownItems(args: {
  inventory: InventoryItem[];
  purchases: Purchase[];
  scans: ScanRecord[];
  savedRecipes: Meal[];
  preferences: IngredientPreference[];
}): ItemSuggestion[] {
  const map = new Map<string, Entry>();
  const entry = (name: string, personal: boolean): Entry | undefined => {
    const key = normalizeIngredient(name);
    if (!key) return undefined;
    let e = map.get(key);
    if (!e) {
      e = { personal };
      map.set(key, e);
    }
    e.personal ||= personal;
    return e;
  };

  for (const p of args.preferences) {
    const e = entry(p.displayName, true);
    if (!e) continue;
    e.name ??= p.displayName;
    e.unit ??= p.preferredUnit;
    e.quantity ??= p.preferredQuantity;
  }
  for (const it of args.inventory) {
    const e = entry(it.name, true);
    if (!e) continue;
    e.name ??= it.name;
    e.category ??= it.category;
    e.unit ??= it.unit;
    e.quantity ??= Math.max(1, it.lowAt + 1 - it.quantity);
  }
  // Purchases are appended chronologically — newest first wins.
  for (const p of [...args.purchases].reverse()) {
    const e = entry(p.name, true);
    if (!e) continue;
    e.name ??= p.name;
    e.category ??= p.category;
    e.unit ??= p.unit;
    e.quantity ??= Math.max(1, p.quantity);
  }
  for (const s of args.scans) {
    for (const d of s.detections) {
      const e = entry(d.name, true);
      if (!e) continue;
      e.name ??= d.name;
      e.category ??= d.category;
      e.unit ??= d.unit;
      if (e.quantity === undefined && d.quantity !== null) {
        e.quantity = Math.max(1, d.quantity);
      }
    }
  }
  for (const m of args.savedRecipes) {
    for (const ing of m.ingredients) {
      const e = entry(ing.name, true);
      if (!e) continue;
      e.name ??= ing.name;
      e.category ??= ing.category;
      e.unit ??= ing.unit;
      e.quantity ??= Math.max(1, ing.quantity);
    }
  }
  for (const s of COMMON_STAPLES) {
    const e = entry(s.name, false);
    if (!e) continue;
    e.name ??= s.name;
    e.category ??= s.category;
    e.unit ??= s.unit;
  }

  return [...map.entries()]
    .map(([key, e]) => ({
      key,
      name: e.name ?? key,
      category: e.category ?? 'other',
      unit: e.unit ?? 'count',
      quantity: e.quantity ?? 1,
      personal: e.personal,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Ranked matches for a partially-typed name. Prefix matches first, then
 * the user's own items before generic staples, then alphabetical.
 */
export function autocomplete(
  catalog: ItemSuggestion[],
  query: string,
  limit = 6,
): ItemSuggestion[] {
  const q = normalizeName(query);
  if (!q) return [];
  return catalog
    .map((s) => {
      const n = normalizeName(s.name);
      const prefix = n.startsWith(q) || s.key.startsWith(q);
      const match = prefix || n.includes(q) || s.key.includes(q);
      return match ? { s, prefix } : null;
    })
    .filter((r): r is { s: ItemSuggestion; prefix: boolean } => r !== null)
    .sort(
      (a, b) =>
        Number(b.prefix) - Number(a.prefix) ||
        Number(b.s.personal) - Number(a.s.personal) ||
        a.s.name.localeCompare(b.s.name),
    )
    .slice(0, limit)
    .map((r) => r.s);
}

/** Catalog entry whose normalized key exactly matches the typed name. */
export function exactMatch(
  catalog: ItemSuggestion[],
  name: string,
): ItemSuggestion | undefined {
  const key = normalizeIngredient(name);
  return key ? catalog.find((s) => s.key === key) : undefined;
}
