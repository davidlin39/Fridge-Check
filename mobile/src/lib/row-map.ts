/**
 * Pure domain<->row mapping for the Supabase tables, plus the id-remapping
 * used by the legacy-data import. No RN/Supabase imports — unit-testable.
 */

import { defaultLocationFor } from '@/domain/categories';
import { DEFAULT_STORE_PREFS } from '@/domain/storePreferences';
import type { AppState } from '@/lib/app-state';
import type {
  AvailabilityObservation,
  AvailabilityStatus,
  Category,
  DietaryPrefs,
  IngredientPreference,
  InventoryEvent,
  InventoryItem,
  Meal,
  MealConsumption,
  MealPlan,
  MealPlanEntry,
  PredictionPrefs,
  PredictionSnapshot,
  Purchase,
  SavedStore,
  ScanRecord,
  ShoppingListItem,
  ShoppingTrip,
  ShoppingTripItem,
  StorageLocation,
  StoreDistanceMiles,
  StorePreferences,
  StoreProvider,
  SubstitutionFeedback,
} from '@/domain/types';

export const invToRow = (userId: string, it: InventoryItem) => ({
  id: it.id,
  user_id: userId,
  name: it.name,
  category: it.category,
  quantity: it.quantity,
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
  store_id: p.storeId ?? null,
  shopping_trip_id: p.shoppingTripId ?? null,
  purchased_at: p.purchasedAt,
});

export const purchaseFromRow = (r: Record<string, unknown>): Purchase => ({
  id: r.id as string,
  name: r.name as string,
  category: r.category as Category,
  quantity: r.quantity as number,
  batchId: r.batch_id as string,
  storeId: (r.store_id as string | null) ?? undefined,
  shoppingTripId: (r.shopping_trip_id as string | null) ?? undefined,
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

export const eventToRow = (userId: string, e: InventoryEvent) => ({
  id: e.id,
  user_id: userId,
  normalized_name: e.key,
  display_name: e.name,
  kind: e.kind,
  quantity: e.quantity ?? null,
  source_id: e.sourceId ?? '',
  occurred_at: e.at,
});

export const eventFromRow = (r: Record<string, unknown>): InventoryEvent => ({
  id: r.id as string,
  key: r.normalized_name as string,
  name: r.display_name as string,
  kind: r.kind as InventoryEvent['kind'],
  quantity: (r.quantity as number | null) ?? undefined,
  sourceId: (r.source_id as string | null) || undefined,
  at: r.occurred_at as string,
});

export const predPrefsToRow = (userId: string, p: PredictionPrefs) => ({
  user_id: userId,
  shopping_days: p.shoppingDays,
  coverage_days: p.coverageDays,
  reminder_days: p.reminderDays,
  safety_days: p.safetyDays,
  auto_suggest: p.autoSuggest,
  notifications_enabled: p.notificationsEnabled,
});

export const predPrefsFromRow = (r: Record<string, unknown>): PredictionPrefs => ({
  shoppingDays: ((r.shopping_days as number[] | null) ?? [6]).filter(
    (d) => d >= 0 && d <= 6,
  ),
  coverageDays: (r.coverage_days as number | null) ?? 7,
  reminderDays: (r.reminder_days as number | null) ?? 3,
  safetyDays: (r.safety_days as number | null) ?? 0,
  autoSuggest: (r.auto_suggest as boolean | null) ?? true,
  notificationsEnabled: (r.notifications_enabled as boolean | null) ?? false,
});

export const snapshotToRow = (userId: string, s: PredictionSnapshot) => ({
  id: s.id,
  user_id: userId,
  normalized_name: s.key,
  display_name: s.name,
  predicted_at: s.predictedAt,
  predicted_depletion_at: s.predictedDepletionAt ?? null,
  daily_rate: s.dailyRate ?? null,
  resolved_at: s.resolvedAt ?? null,
  outcome: s.outcome ?? null,
});

export const snapshotFromRow = (r: Record<string, unknown>): PredictionSnapshot => ({
  id: r.id as string,
  key: r.normalized_name as string,
  name: r.display_name as string,
  predictedAt: r.predicted_at as string,
  predictedDepletionAt: (r.predicted_depletion_at as string | null) ?? null,
  dailyRate: (r.daily_rate as number | null) ?? null,
  resolvedAt: (r.resolved_at as string | null) ?? undefined,
  outcome: (r.outcome as PredictionSnapshot['outcome'] | null) ?? undefined,
});

export const storeToRow = (userId: string, s: SavedStore) => ({
  id: s.id,
  user_id: userId,
  name: s.name,
  label: s.label ?? null,
  address: s.address ?? null,
  latitude: s.latitude ?? null,
  longitude: s.longitude ?? null,
  provider: s.provider,
  provider_id: s.providerId ?? null,
  favorite: s.favorite,
  selected: s.selected,
  created_at: s.createdAt,
  updated_at: s.updatedAt,
});

export const storeFromRow = (r: Record<string, unknown>): SavedStore => ({
  id: r.id as string,
  name: r.name as string,
  label: (r.label as string | null) ?? undefined,
  address: (r.address as string | null) ?? undefined,
  latitude: (r.latitude as number | null) ?? undefined,
  longitude: (r.longitude as number | null) ?? undefined,
  provider: (r.provider as StoreProvider | null) ?? 'manual',
  providerId: (r.provider_id as string | null) ?? undefined,
  favorite: Boolean(r.favorite),
  selected: Boolean(r.selected),
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
});

export const tripToRow = (userId: string, t: ShoppingTrip) => ({
  id: t.id,
  user_id: userId,
  batch_id: t.batchId,
  store_id: t.storeId ?? null,
  store_name: t.storeName,
  shopped_at: t.shoppedAt,
  item_count: t.itemCount,
  total_spend: t.totalSpend ?? null,
  items: t.items,
});

export const tripFromRow = (r: Record<string, unknown>): ShoppingTrip => ({
  id: r.id as string,
  userId: (r.user_id as string | null) ?? undefined,
  batchId: r.batch_id as string,
  storeId: (r.store_id as string | null) ?? undefined,
  storeName: r.store_name as string,
  shoppedAt: r.shopped_at as string,
  itemCount: Number(r.item_count ?? 0),
  totalSpend:
    r.total_spend !== null && r.total_spend !== undefined ? Number(r.total_spend) : undefined,
  items: ((r.items as ShoppingTripItem[] | null) ?? []) as ShoppingTripItem[],
});

export const storePrefsToRow = (userId: string, p: StorePreferences) => ({
  user_id: userId,
  primary_store_id: p.primaryStoreId ?? null,
  personalization_enabled: p.personalizationEnabled,
  max_distance_miles: p.maxDistanceMiles,
  updated_at: new Date().toISOString(),
});

export const storePrefsFromRow = (r: Record<string, unknown>): StorePreferences => ({
  primaryStoreId: (r.primary_store_id as string | null) ?? undefined,
  personalizationEnabled:
    typeof r.personalization_enabled === 'boolean'
      ? r.personalization_enabled
      : DEFAULT_STORE_PREFS.personalizationEnabled,
  maxDistanceMiles:
    ([1, 3, 5, 10, 25].includes(Number(r.max_distance_miles))
      ? Number(r.max_distance_miles)
      : DEFAULT_STORE_PREFS.maxDistanceMiles) as StoreDistanceMiles,
});

export const subFeedbackToRow = (userId: string, f: SubstitutionFeedback) => ({
  id: f.id,
  user_id: userId,
  original_normalized: f.originalNormalized,
  replacement_normalized: f.replacementNormalized,
  accepted_count: f.acceptedCount,
  rejected_count: f.rejectedCount,
  last_decision: f.lastDecision,
  updated_at: f.updatedAt,
});

export const subFeedbackFromRow = (r: Record<string, unknown>): SubstitutionFeedback => ({
  id: r.id as string,
  originalNormalized: r.original_normalized as string,
  replacementNormalized: r.replacement_normalized as string,
  acceptedCount: Number(r.accepted_count ?? 0),
  rejectedCount: Number(r.rejected_count ?? 0),
  lastDecision: r.last_decision === 'rejected' ? 'rejected' : 'accepted',
  updatedAt: r.updated_at as string,
});

export const availToRow = (userId: string, a: AvailabilityObservation) => ({
  id: a.id,
  user_id: userId,
  store_id: a.storeId ?? null,
  store_name: a.storeName,
  item_name: a.itemName,
  normalized_name: a.normalizedName,
  status: a.status,
  observed_at: a.observedAt,
});

export const availFromRow = (r: Record<string, unknown>): AvailabilityObservation => ({
  id: r.id as string,
  storeId: (r.store_id as string | null) ?? undefined,
  storeName: r.store_name as string,
  itemName: r.item_name as string,
  normalizedName: r.normalized_name as string,
  status: (r.status as AvailabilityStatus) ?? 'unknown',
  observedAt: r.observed_at as string,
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
  events: Set<string>;
  snapshots: Set<string>;
  stores: Set<string>;
  trips: Set<string>;
  subFeedback: Set<string>;
  availability: Set<string>;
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
  events: new Set(),
  snapshots: new Set(),
  stores: new Set(),
  trips: new Set(),
  subFeedback: new Set(),
  availability: new Set(),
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
    events: new Set((state.inventoryEvents ?? []).map((i) => i.id)),
    snapshots: new Set((state.predictionSnapshots ?? []).map((i) => i.id)),
    stores: new Set((state.savedStores ?? []).map((i) => i.id)),
    trips: new Set((state.shoppingTrips ?? []).map((i) => i.id)),
    subFeedback: new Set((state.substitutionFeedback ?? []).map((i) => i.id)),
    availability: new Set((state.availabilityObservations ?? []).map((i) => i.id)),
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
      batchId: batch,
    })),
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
    shoppingTrips: [],
    storePrefs: { ...DEFAULT_STORE_PREFS },
  };
}
