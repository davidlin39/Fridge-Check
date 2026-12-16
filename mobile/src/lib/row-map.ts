/**
 * Pure domain<->row mapping for the Supabase tables, plus the id-remapping
 * used by the legacy-data import. No RN/Supabase imports — unit-testable.
 */

import { defaultLocationFor } from '@/domain/categories';
import type { AppState } from '@/lib/app-state';
import type {
  Category,
  DietaryPrefs,
  IngredientPreference,
  InventoryItem,
  Meal,
  MealConsumption,
  MealPlan,
  MealPlanEntry,
  Purchase,
  ScanRecord,
  ShoppingListItem,
  StorageLocation,
  Unit,
} from '@/domain/types';

export const invToRow = (userId: string, it: InventoryItem) => ({
  id: it.id,
  user_id: userId,
  name: it.name,
  category: it.category,
  quantity: it.quantity,
  unit: it.unit,
  low_at: it.lowAt,
  location: it.location,
  staple: it.staple,
  expires_at: it.expiresAt ?? null,
  added_at: it.addedAt,
});

export const invFromRow = (r: Record<string, unknown>): InventoryItem => ({
  id: r.id as string,
  name: r.name as string,
  category: r.category as Category,
  quantity: r.quantity as number,
  unit: r.unit as Unit,
  lowAt: r.low_at as number,
  location: r.location as StorageLocation,
  staple: r.staple as boolean,
  expiresAt: (r.expires_at as string | null) ?? undefined,
  addedAt: r.added_at as string,
});

export const listToRow = (userId: string, it: ShoppingListItem) => ({
  id: it.id,
  user_id: userId,
  name: it.name,
  category: it.category,
  quantity: it.quantity,
  unit: it.unit,
  checked: it.checked,
  source: it.source,
  reason: it.reason ?? null,
  contributions: it.contributions ?? null,
  added_at: it.addedAt,
});

export const listFromRow = (r: Record<string, unknown>): ShoppingListItem => ({
  id: r.id as string,
  name: r.name as string,
  category: r.category as Category,
  quantity: r.quantity as number,
  unit: r.unit as Unit,
  checked: r.checked as boolean,
  source: r.source as ShoppingListItem['source'],
  reason: (r.reason as string | null) ?? undefined,
  contributions: (r.contributions as string[] | null) ?? undefined,
  addedAt: r.added_at as string,
});

export const scanToRow = (userId: string, s: ScanRecord) => ({
  id: s.id,
  user_id: userId,
  created_at: s.createdAt,
  source: s.source,
  detections: s.detections,
});

export const scanFromRow = (r: Record<string, unknown>): ScanRecord => ({
  id: r.id as string,
  createdAt: r.created_at as string,
  source: r.source as ScanRecord['source'],
  detections: (r.detections ?? []) as ScanRecord['detections'],
});

export const purchaseToRow = (userId: string, p: Purchase) => ({
  id: p.id,
  user_id: userId,
  batch_id: p.batchId ?? 'single',
  name: p.name,
  category: p.category,
  quantity: p.quantity,
  unit: p.unit,
  purchased_at: p.purchasedAt,
});

export const purchaseFromRow = (r: Record<string, unknown>): Purchase => ({
  id: r.id as string,
  name: r.name as string,
  category: r.category as Category,
  quantity: r.quantity as number,
  unit: r.unit as Unit,
  batchId: r.batch_id as string,
  purchasedAt: r.purchased_at as string,
});

export const recipeToRow = (userId: string, m: Meal) => ({
  id: m.id,
  user_id: userId,
  name: m.name,
  servings: m.servings,
  prep_minutes: m.prepMinutes,
  ingredients: m.ingredients,
  instructions: m.instructions ?? [],
});

export const recipeFromRow = (r: Record<string, unknown>): Meal => ({
  id: r.id as string,
  name: r.name as string,
  servings: r.servings as number,
  prepMinutes: r.prep_minutes as number,
  ingredients: (r.ingredients ?? []) as Meal['ingredients'],
  instructions: ((r.instructions as string[] | null) ?? []).length
    ? (r.instructions as string[])
    : undefined,
});

export const prefToRow = (userId: string, p: IngredientPreference) => ({
  id: p.id,
  user_id: userId,
  normalized_name: p.normalizedName,
  display_name: p.displayName,
  preference: p.preference ?? null,
  preferred_quantity: p.preferredQuantity ?? null,
  preferred_unit: p.preferredUnit ?? null,
  dismissed_until: p.dismissedUntil ?? null,
  created_at: p.createdAt,
  updated_at: p.updatedAt,
});

export const prefFromRow = (r: Record<string, unknown>): IngredientPreference => ({
  id: r.id as string,
  normalizedName: r.normalized_name as string,
  displayName: r.display_name as string,
  preference: (r.preference as IngredientPreference['preference'] | null) ?? undefined,
  preferredQuantity: (r.preferred_quantity as number | null) ?? undefined,
  preferredUnit: (r.preferred_unit as Unit | null) ?? undefined,
  dismissedUntil: (r.dismissed_until as string | null) ?? undefined,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
});

export const planToRow = (userId: string, p: MealPlan) => ({
  id: p.id,
  user_id: userId,
  week_start: p.weekStart,
  entries: p.entries,
});

export const planFromRow = (r: Record<string, unknown>): MealPlan => ({
  id: r.id as string,
  weekStart: r.week_start as string,
  entries: (r.entries ?? []) as MealPlanEntry[],
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
});

export const consumptionToRow = (userId: string, c: MealConsumption) => ({
  id: c.id,
  user_id: userId,
  entry_id: c.entryId ?? null,
  batch_id: c.batchId,
  meal_name: c.mealName,
  servings: c.servings,
  ingredients: c.ingredients,
  cooked_at: c.cookedAt,
});

export const consumptionFromRow = (r: Record<string, unknown>): MealConsumption => ({
  id: r.id as string,
  entryId: (r.entry_id as string | null) ?? undefined,
  batchId: r.batch_id as string,
  mealName: r.meal_name as string,
  servings: r.servings as number,
  ingredients: (r.ingredients ?? []) as MealConsumption['ingredients'],
  cookedAt: r.cooked_at as string,
});

export const dietaryToRow = (userId: string, d: DietaryPrefs) => ({
  user_id: userId,
  tags: d.tags,
  max_minutes: d.maxMinutes ?? null,
});

export const dietaryFromRow = (r: Record<string, unknown>): DietaryPrefs => ({
  tags: (r.tags as string[] | null) ?? [],
  maxMinutes: (r.max_minutes as number | null) ?? undefined,
});

/** The set of row ids believed to exist remotely, per collection. */
export interface RemoteIds {
  inventory: Set<string>;
  list: Set<string>;
  scans: Set<string>;
  purchases: Set<string>;
  recipes: Set<string>;
  prefs: Set<string>;
  plans: Set<string>;
  consumptions: Set<string>;
}

export const emptyRemoteIds = (): RemoteIds => ({
  inventory: new Set(),
  list: new Set(),
  scans: new Set(),
  purchases: new Set(),
  recipes: new Set(),
  prefs: new Set(),
  plans: new Set(),
  consumptions: new Set(),
});

export function remoteIdsFromState(state: AppState): RemoteIds {
  return {
    inventory: new Set(state.inventory.map((i) => i.id)),
    list: new Set(state.shoppingList.map((i) => i.id)),
    scans: new Set(state.scans.map((i) => i.id)),
    purchases: new Set(state.purchases.map((i) => i.id)),
    recipes: new Set(state.savedRecipes.map((i) => i.id)),
    prefs: new Set(state.preferences.map((i) => i.id)),
    plans: new Set(state.mealPlans.map((i) => i.id)),
    consumptions: new Set(state.consumptions.map((i) => i.id)),
  };
}

/**
 * Legacy snapshot → uploadable domain state: every id remapped through
 * `genId` (uuid, as the uuid-PK tables require), photos dropped (never
 * uploaded), purchases bound to one import batch for dedupe.
 */
export function remapLegacy(
  legacy: Partial<AppState>,
  genId: () => string,
): AppState {
  const batch = `legacy-import-${Date.now()}`;
  return {
    inventory: (legacy.inventory ?? []).map((it) => ({
      ...it,
      id: genId(),
      location: it.location ?? defaultLocationFor(it.category),
    })),
    shoppingList: (legacy.shoppingList ?? []).map((it) => ({ ...it, id: genId() })),
    scans: (legacy.scans ?? []).map((s) => ({
      ...s,
      id: genId(),
      imageUri: undefined,
    })),
    purchases: (legacy.purchases ?? []).map((p) => ({
      ...p,
      id: genId(),
      quantity: p.quantity ?? 1,
      unit: p.unit ?? 'count',
      batchId: batch,
    })),
    savedRecipes: [],
    preferences: [],
    mealPlans: [],
    consumptions: [],
    dietary: { tags: [] },
  };
}
