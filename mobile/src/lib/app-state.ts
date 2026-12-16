/**
 * The persisted shape of the app — shared by the reducer, the local cache,
 * and the Supabase sync layer.
 */

import type {
  DietaryPrefs,
  IngredientPreference,
  InventoryItem,
  Meal,
  MealConsumption,
  MealPlan,
  Purchase,
  ScanRecord,
  ShoppingListItem,
} from '@/domain/types';

export interface AppState {
  inventory: InventoryItem[];
  shoppingList: ShoppingListItem[];
  scans: ScanRecord[];
  purchases: Purchase[];
  savedRecipes: Meal[];
  preferences: IngredientPreference[];
  mealPlans: MealPlan[];
  consumptions: MealConsumption[];
  dietary: DietaryPrefs;
}

export const emptyState = (): AppState => ({
  inventory: [],
  shoppingList: [],
  scans: [],
  purchases: [],
  savedRecipes: [],
  preferences: [],
  mealPlans: [],
  consumptions: [],
  dietary: { tags: [] },
});

/** True when a snapshot has no user data worth migrating or caching. */
export function isEmptyState(state: Partial<AppState> | null | undefined): boolean {
  if (!state) return true;
  return (
    (state.inventory?.length ?? 0) === 0 &&
    (state.shoppingList?.length ?? 0) === 0 &&
    (state.purchases?.length ?? 0) === 0 &&
    (state.scans?.length ?? 0) === 0 &&
    (state.savedRecipes?.length ?? 0) === 0 &&
    (state.preferences?.length ?? 0) === 0 &&
    (state.mealPlans?.length ?? 0) === 0 &&
    (state.consumptions?.length ?? 0) === 0
  );
}
