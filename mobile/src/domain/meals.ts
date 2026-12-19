/**
 * Meal catalog + ingredient-vs-inventory comparison. In milestone 3 the
 * catalog lookup is replaced by `POST /meals/ingredients` on the backend
 * (OpenAI recipe extraction) — the comparison math stays identical.
 */

import { findByName } from './inventory';
import type { InventoryItem, Meal, MealIngredient } from './types';

export const MEAL_CATALOG: Meal[] = [
  {
    id: 'meal-stir-fry',
    name: 'Chicken Stir-Fry',
    servings: 4,
    prepMinutes: 25,
    ingredients: [
      { name: 'Chicken Breast', category: 'meat', quantity: 1 },
      { name: 'Broccoli', category: 'produce', quantity: 1 },
      { name: 'Bell Peppers', category: 'produce', quantity: 2 },
      { name: 'Soy Sauce', category: 'condiments', quantity: 1 },
      { name: 'Jasmine Rice', category: 'pantry', quantity: 1 },
      { name: 'Garlic', category: 'produce', quantity: 3 },
    ],
  },
  {
    id: 'meal-pasta',
    name: 'Creamy Tomato Pasta',
    servings: 4,
    prepMinutes: 30,
    ingredients: [
      { name: 'Penne Pasta', category: 'pantry', quantity: 1 },
      { name: 'Crushed Tomatoes', category: 'pantry', quantity: 2 },
      { name: 'Heavy Cream', category: 'dairy', quantity: 1 },
      { name: 'Parmesan', category: 'dairy', quantity: 1 },
      { name: 'Garlic', category: 'produce', quantity: 3 },
      { name: 'Fresh Basil', category: 'produce', quantity: 1 },
    ],
  },
  {
    id: 'meal-tacos',
    name: 'Salmon Tacos',
    servings: 3,
    prepMinutes: 20,
    ingredients: [
      { name: 'Salmon Fillet', category: 'meat', quantity: 2 },
      { name: 'Tortillas', category: 'bakery', quantity: 1 },
      { name: 'Avocados', category: 'produce', quantity: 2 },
      { name: 'Lime', category: 'produce', quantity: 2 },
      { name: 'Greek Yogurt', category: 'dairy', quantity: 1 },
    ],
  },
  {
    id: 'meal-omelette',
    name: 'Garden Omelette',
    servings: 2,
    prepMinutes: 15,
    ingredients: [
      { name: 'Eggs', category: 'dairy', quantity: 6 },
      { name: 'Spinach', category: 'produce', quantity: 1 },
      { name: 'Cheddar Cheese', category: 'dairy', quantity: 1 },
      { name: 'Tomatoes', category: 'produce', quantity: 2 },
      { name: 'Butter', category: 'dairy', quantity: 1 },
    ],
  },
  {
    id: 'meal-curry',
    name: 'Coconut Chickpea Curry',
    servings: 4,
    prepMinutes: 35,
    ingredients: [
      { name: 'Chickpeas', category: 'pantry', quantity: 2 },
      { name: 'Coconut Milk', category: 'pantry', quantity: 1 },
      { name: 'Jasmine Rice', category: 'pantry', quantity: 1 },
      { name: 'Spinach', category: 'produce', quantity: 1 },
      { name: 'Curry Paste', category: 'condiments', quantity: 1 },
      { name: 'Onion', category: 'produce', quantity: 1 },
    ],
  },
  {
    id: 'meal-salad',
    name: 'Caesar Salad',
    servings: 2,
    prepMinutes: 15,
    ingredients: [
      { name: 'Romaine Lettuce', category: 'produce', quantity: 1 },
      { name: 'Parmesan', category: 'dairy', quantity: 1 },
      { name: 'Sourdough Bread', category: 'bakery', quantity: 1 },
      { name: 'Chicken Breast', category: 'meat', quantity: 1 },
      { name: 'Caesar Dressing', category: 'condiments', quantity: 1 },
    ],
  },
];

/** Fallback when a typed dish isn't in the catalog — a plausible guess. */
const FALLBACK_MEAL = (name: string): Meal => ({
  id: 'meal-custom',
  name,
  servings: 4,
  prepMinutes: 30,
  ingredients: [
    { name: 'Chicken Breast', category: 'meat', quantity: 1 },
    { name: 'Onion', category: 'produce', quantity: 1 },
    { name: 'Garlic', category: 'produce', quantity: 3 },
    { name: 'Olive Oil', category: 'condiments', quantity: 1 },
    { name: 'Jasmine Rice', category: 'pantry', quantity: 1 },
  ],
});

/** Matches a typed dish name against the catalog (case-insensitive substring). */
export function resolveMeal(query: string): Meal | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const exact = MEAL_CATALOG.find(
    (m) => m.name.toLowerCase() === q || m.name.toLowerCase().includes(q),
  );
  if (exact) return exact;
  const byWord = MEAL_CATALOG.find((m) =>
    q.split(/\s+/).some((w) => w.length > 2 && m.name.toLowerCase().includes(w)),
  );
  return byWord ?? FALLBACK_MEAL(query.trim());
}

export interface MissingIngredient {
  ingredient: MealIngredient;
  /** Quantity already in inventory (0 when absent). */
  have: number;
  /** Quantity still needed for the list. */
  missing: number;
  covered: boolean;
}

/**
 * Compares a meal's ingredients against the current inventory. An ingredient
 * is "covered" when the inventory holds at least the required quantity; the
 * difference is what gets pushed to the shopping list.
 */
export function compareMealToInventory(
  meal: Meal,
  inventory: InventoryItem[],
): MissingIngredient[] {
  return meal.ingredients.map((ingredient) => {
    const held = findByName(inventory, ingredient.name);
    const have = held?.quantity ?? 0;
    const missing = Math.max(0, ingredient.quantity - have);
    return { ingredient, have, missing, covered: missing === 0 };
  });
}

export function missingCount(rows: MissingIngredient[]): number {
  return rows.filter((r) => !r.covered).length;
}

/**
 * Scales a meal's ingredients to a new serving count — quantities round to
 * the nearest half (and never below 0.5).
 */
export function scaleMeal(meal: Meal, servings: number): Meal {
  const ratio = servings / meal.servings;
  return {
    ...meal,
    servings,
    ingredients: meal.ingredients.map((ing) => ({
      ...ing,
      quantity: Math.max(0.5, Math.round(ing.quantity * ratio * 2) / 2),
    })),
  };
}

export interface MealSuggestion {
  meal: Meal;
  covered: number;
  total: number;
  /** 0–1 share of ingredients fully covered by inventory. */
  coverage: number;
}

/** Catalog meals ranked by how much of them the current inventory covers. */
export function suggestMeals(inventory: InventoryItem[], limit = 4): MealSuggestion[] {
  return MEAL_CATALOG.map((meal) => {
    const rows = compareMealToInventory(meal, inventory);
    const covered = rows.filter((r) => r.covered).length;
    return { meal, covered, total: rows.length, coverage: covered / rows.length };
  })
    .sort((a, b) => b.coverage - a.coverage)
    .slice(0, limit);
}
