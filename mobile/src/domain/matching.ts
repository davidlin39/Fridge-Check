/**
 * Ingredient matching against inventory using normalized ingredient names
 * and numeric quantities.
 */

import { normalizeIngredient } from './personalization';
import type { InventoryItem, MealIngredient } from './types';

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
  /** How much inventory holds; null when unknown. */
  have: number | null;
  /** Still needed; null when unknown. */
  missing: number | null;
  status: Availability;
  matched: InventoryItem[];
}

/**
 * Compares one ingredient requirement against inventory. `uncertain` means
 * the ingredient has a non-positive quantity and should be eyeballed.
 */
export function ingredientAvailability(
  ingredient: MealIngredient,
  inventory: InventoryItem[],
): IngredientAvailability {
  const matched = matchInventory(inventory, ingredient.name);

  if (ingredient.quantity <= 0) {
    return { ingredient, have: null, missing: null, status: 'uncertain', matched };
  }

  let have = 0;
  for (const it of matched) {
    if (it.quantity > 0) have += it.quantity;
  }

  if (matched.length === 0 || have <= 0) {
    return {
      ingredient,
      have: 0,
      missing: ingredient.quantity,
      status: 'missing',
      matched,
    };
  }
  const missing = Math.max(0, ingredient.quantity - have);
  return {
    ingredient,
    have,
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
