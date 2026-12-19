/**
 * Maps the backend recognition vocabulary onto the app's domain vocabulary.
 *
 * The backend speaks in grocery terms (seafood, vegetables, grains, …) while
 * the app groups items coarser (produce, pantry, …). All normalization lives
 * here so both the live API path and tests share one implementation.
 */

import { UNITS } from '@/domain/categories';
import type {
  Category,
  DetectedItem,
  Meal,
  MealIngredient,
  StorageLocation,
  Unit,
} from '@/domain/types';

/** Response shape of POST /api/scan/fridge. */
export interface BackendDetection {
  name: string;
  category: string;
  quantity: number | null;
  unit: string | null;
  confidence: number;
  location: string;
  requires_confirmation: boolean;
}

/** Response shape of POST /api/scan/recipe. */
export interface BackendRecipe {
  name: string;
  name_inferred: boolean;
  servings: number | null;
  servings_inferred: boolean;
  ingredients: {
    name: string;
    quantity: number | null;
    unit: string | null;
    inferred: boolean;
  }[];
  instructions: string[];
}

const BACKEND_CATEGORY: Record<string, Category> = {
  dairy: 'dairy',
  meat: 'meat',
  seafood: 'meat', // app has no seafood aisle — closest bucket
  vegetables: 'produce',
  fruits: 'produce',
  beverages: 'beverages',
  condiments: 'condiments',
  grains: 'pantry',
  frozen_foods: 'frozen',
  takeout: 'takeout',
  leftovers: 'takeout',
  other: 'other',
};

const BACKEND_LOCATION: Record<string, StorageLocation> = {
  fridge: 'fridge',
  freezer: 'freezer',
  pantry: 'pantry',
};

const APP_UNITS = new Set<string>(UNITS);

export function mapCategory(raw: string): Category {
  return BACKEND_CATEGORY[raw] ?? 'other';
}

export function mapUnit(raw: string | null): Unit {
  return raw && APP_UNITS.has(raw) ? (raw as Unit) : 'count';
}

export function mapBackendDetection(raw: BackendDetection): DetectedItem | null {
  const name = raw.name?.trim();
  if (!name) return null;
  return {
    name,
    category: mapCategory(raw.category),
    confidence: Math.min(1, Math.max(0, raw.confidence ?? 0.5)),
    quantity: raw.quantity,
    unit: mapUnit(raw.unit),
    location: BACKEND_LOCATION[raw.location],
    requiresConfirmation: raw.requires_confirmation || raw.quantity === null,
  };
}

/** Dedupes by normalized name — safety net on top of the backend's dedupe. */
export function mapBackendDetections(raw: BackendDetection[]): DetectedItem[] {
  const seen = new Set<string>();
  const out: DetectedItem[] = [];
  for (const item of raw) {
    const mapped = mapBackendDetection(item);
    if (!mapped) continue;
    const key = mapped.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(mapped);
  }
  return out;
}

export interface ScannedRecipe {
  meal: Meal;
  /** Field names the model had to infer rather than read off the image. */
  inferredFields: string[];
  instructions: string[];
}

let scanMealCounter = 0;

/** Converts a backend recipe extraction into an app Meal for the compare flow. */
export function mapBackendRecipe(raw: BackendRecipe): ScannedRecipe {
  const inferredFields: string[] = [];
  if (raw.name_inferred) inferredFields.push('recipe name');
  if (raw.servings_inferred || raw.servings === null) inferredFields.push('servings');
  if (raw.ingredients.some((i) => i.inferred)) inferredFields.push('some ingredient amounts');

  const ingredients: MealIngredient[] = raw.ingredients
    .filter((i) => i.name?.trim())
    .map((i) => ({
      name: i.name.trim(),
      category: 'other' as Category,
      quantity: i.quantity ?? 1,
      unit: mapUnit(i.unit),
    }));

  return {
    meal: {
      id: `meal-scanned-${scanMealCounter++}`,
      name: raw.name?.trim() || 'Scanned recipe',
      servings: raw.servings ?? 4,
      prepMinutes: 0,
      ingredients,
    },
    inferredFields,
    instructions: raw.instructions ?? [],
  };
}
