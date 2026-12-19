/**
 * The persisted shape of the app — shared by the reducer, the local cache,
 * and the Supabase sync layer.
 */

import type {
  DietaryPrefs,
  IngredientPreference,
  InventoryEvent,
  InventoryItem,
  Meal,
  MealConsumption,
  MealPlan,
  PredictionPrefs,
  PredictionSnapshot,
  Purchase,
  SavedStore,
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
  inventoryEvents: InventoryEvent[];
  predictionPrefs: PredictionPrefs;
  predictionSnapshots: PredictionSnapshot[];
  savedStores: SavedStore[];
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
  inventoryEvents: [],
  predictionPrefs: {
    shoppingDays: [6],
    coverageDays: 7,
    reminderDays: 3,
    safetyDays: 0,
    autoSuggest: true,
    notificationsEnabled: false,
  },
  predictionSnapshots: [],
  savedStores: [],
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
    (state.consumptions?.length ?? 0) === 0 &&
    (state.inventoryEvents?.length ?? 0) === 0 &&
    (state.predictionSnapshots?.length ?? 0) === 0 &&
    (state.savedStores?.length ?? 0) === 0
  );
}

/**
 * Resets sample inventory/list/demo collections while preserving the user's
 * saved grocery stores and their active selection.
 */
export function preserveSavedStoresOnReset(current: AppState, seed: AppState): AppState {
  return {
    ...seed,
    savedStores: current.savedStores ?? [],
  };
}
