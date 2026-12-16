/**
 * Ingredient matching + unit conversions.
 *
 * Quantities are converted into a consistent base per measurement family —
 * mass → grams, volume → milliliters, count → each — and arithmetic only
 * ever happens inside one family. Packaging units (pack, can, bottle…) are
 * each their own opaque family: a "pack" never silently becomes a count,
 * because its contents are unknown. Mass and volume never cross.
 *
 * Name matching reuses Phase 5 normalization (plural-tolerant, preserves
 * multi-word identities).
 */

import { normalizeIngredient } from './personalization';
import type { InventoryItem, MealIngredient, Unit } from './types';

export type UnitFamily = 'mass' | 'volume' | 'count' | 'packaging' | 'other';

/** Base-per-family conversion factors; null = opaque unit, no conversion. */
const FAMILY: Record<Unit, { family: UnitFamily; toBase: number }> = {
  g: { family: 'mass', toBase: 1 },
  kg: { family: 'mass', toBase: 1000 },
  oz: { family: 'mass', toBase: 28.3495 },
  lb: { family: 'mass', toBase: 453.592 },
  ml: { family: 'volume', toBase: 1 },
  l: { family: 'volume', toBase: 1000 },
  tsp: { family: 'volume', toBase: 4.92892 },
  tbsp: { family: 'volume', toBase: 14.7868 },
  cup: { family: 'volume', toBase: 236.588 },
  count: { family: 'count', toBase: 1 },
  dozen: { family: 'count', toBase: 12 },
  clove: { family: 'count', toBase: 1 },
  slice: { family: 'count', toBase: 1 },
  pack: { family: 'packaging', toBase: 0 },
  bunch: { family: 'packaging', toBase: 0 },
  can: { family: 'packaging', toBase: 0 },
  bottle: { family: 'packaging', toBase: 0 },
};

export function unitFamily(u: Unit): UnitFamily {
  return FAMILY[u]?.family ?? 'other';
}

/** True when two units can be arithmetically combined. */
export function compatibleUnits(a: Unit, b: Unit): boolean {
  if (a === b) return true;
  const fa = FAMILY[a];
  const fb = FAMILY[b];
  if (!fa || !fb) return false;
  if (fa.family !== fb.family) return false;
  // Packaging units are opaque — only identical units combine.
  return fa.toBase !== 0;
}

export function toBase(quantity: number, unit: Unit): number {
  const f = FAMILY[unit];
  if (!f || f.toBase === 0) return quantity;
  return quantity * f.toBase;
}

export function fromBase(base: number, unit: Unit): number {
  const f = FAMILY[unit];
  if (!f || f.toBase === 0) return base;
  return base / f.toBase;
}

/**
 * Quantity of `amount/unit` expressed in `target` unit, or null when the
 * units are incompatible (e.g. grams → cups without a density).
 */
export function convertQuantity(
  amount: number,
  unit: Unit,
  target: Unit,
): number | null {
  if (unit === target) return amount;
  if (!compatibleUnits(unit, target)) return null;
  return fromBase(toBase(amount, unit), target);
}

/** Display-rounding only — internal math keeps full precision. */
export function displayQty(n: number): number {
  const r = Math.round(n * 4) / 4;
  return Number.isInteger(r) ? r : Math.round(n * 10) / 10;
}

// ── matching ────────────────────────────────────────────────────────────

export const ingredientKey = normalizeIngredient;

/** Inventory rows matching an ingredient name (normalized). */
export function matchInventory(
  inventory: InventoryItem[],
  name: string,
): InventoryItem[] {
  const key = normalizeIngredient(name);
  return inventory.filter((it) => normalizeIngredient(it.name) === key);
}

export type Availability = 'have' | 'partial' | 'missing' | 'uncertain';

export interface IngredientAvailability {
  ingredient: MealIngredient;
  /** How much inventory holds, expressed in the ingredient's unit; null when
   * the units are incompatible. */
  have: number | null;
  /** Still needed, in the ingredient's unit; null when unknown. */
  missing: number | null;
  status: Availability;
  matched: InventoryItem[];
}

/**
 * Compares one ingredient requirement against inventory. `uncertain` means
 * we can't prove coverage — null quantity, or incompatible units (recipe
 * says grams, inventory counts bottles) — and the user should eyeball it.
 */
export function ingredientAvailability(
  ingredient: MealIngredient,
  inventory: InventoryItem[],
): IngredientAvailability {
  const matched = matchInventory(inventory, ingredient.name);

  if (ingredient.quantity <= 0) {
    return { ingredient, have: null, missing: null, status: 'uncertain', matched };
  }

  let haveInUnit: number | null = 0;
  for (const it of matched) {
    if (it.quantity <= 0) continue;
    const conv = convertQuantity(it.quantity, it.unit, ingredient.unit);
    if (conv === null) {
      haveInUnit = null;
      break;
    }
    haveInUnit += conv;
  }

  if (matched.length === 0 || matched.every((it) => it.quantity <= 0)) {
    return {
      ingredient,
      have: 0,
      missing: ingredient.quantity,
      status: 'missing',
      matched,
    };
  }
  if (haveInUnit === null) {
    return { ingredient, have: null, missing: null, status: 'uncertain', matched };
  }
  const missing = Math.max(0, ingredient.quantity - haveInUnit);
  return {
    ingredient,
    have: haveInUnit,
    missing,
    status: missing === 0 ? 'have' : 'partial',
    matched,
  };
}

/** Full meal → per-ingredient availability rows. */
export function mealAvailability(
  ingredients: MealIngredient[],
  inventory: InventoryItem[],
): IngredientAvailability[] {
  return ingredients.map((ing) => ingredientAvailability(ing, inventory));
}
