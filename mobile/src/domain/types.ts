/**
 * Core domain vocabulary shared by the UI, the store, and (eventually) the
 * FastAPI backend.
 */

export type Category =
  | 'produce'
  | 'dairy'
  | 'meat'
  | 'bakery'
  | 'pantry'
  | 'frozen'
  | 'beverages'
  | 'condiments'
  | 'snacks'
  | 'other';

export type Unit =
  | 'count'
  | 'pack'
  | 'bunch'
  | 'can'
  | 'bottle'
  | 'dozen'
  | 'g'
  | 'kg'
  | 'oz'
  | 'lb'
  | 'ml'
  | 'l'
  | 'cup'
  | 'tbsp'
  | 'tsp'
  | 'clove'
  | 'slice';

export type StockStatus = 'in-stock' | 'low' | 'out';

export type StorageLocation = 'fridge' | 'freezer' | 'pantry';

export interface InventoryItem {
  id: string;
  name: string;
  category: Category;
  quantity: number;
  unit: Unit;
  /** Quantity at or below which the item counts as low. Defaults to 1. */
  lowAt: number;
  location: StorageLocation;
  /** User typically keeps this stocked — drives restock suggestions. */
  staple: boolean;
  /** ISO date the item is expected to expire, when known. */
  expiresAt?: string;
  addedAt: string;
}

export type ShoppingSource = 'restock' | 'meal' | 'manual';

export interface ShoppingListItem {
  id: string;
  name: string;
  category: Category;
  quantity: number;
  unit: Unit;
  checked: boolean;
  source: ShoppingSource;
  /** Human-readable reason the item is on the list, e.g. "Running low". */
  reason?: string;
  /** Meal names that contributed to this quantity (planner-generated rows). */
  contributions?: string[];
  addedAt: string;
}

export interface DetectedItem {
  name: string;
  category: Category;
  /** Model confidence, 0–1. */
  confidence: number;
  /** Null when the model couldn't estimate an amount — never invented. */
  quantity: number | null;
  unit: Unit;
  /** Backend-suggested storage location, when it had a guess. */
  location?: StorageLocation;
  /** True when the quantity is unknown and needs a human glance. */
  requiresConfirmation?: boolean;
}

export interface ScanRecord {
  id: string;
  createdAt: string;
  source: 'camera' | 'library';
  /** Local URI of the scanned photo, when captured. */
  imageUri?: string;
  detections: DetectedItem[];
}

export interface MealIngredient {
  name: string;
  category: Category;
  quantity: number;
  unit: Unit;
  /** Optional/finishing ingredient — never auto-added to the list. */
  optional?: boolean;
  /** True when the quantity was inferred/unreliable — ask before buying. */
  uncertain?: boolean;
}

/** Where a recipe came from — AI vs. catalog vs. screenshot import. */
export type MealSource = 'catalog' | 'generated' | 'imported' | 'saved';

export interface Meal {
  id: string;
  name: string;
  servings: number;
  prepMinutes: number;
  /** Cook time in minutes (0 = no active cooking). */
  cookMinutes?: number;
  description?: string;
  source?: MealSource;
  /** Cache key for generated recipes (normalized request signature). */
  cacheKey?: string;
  ingredients: MealIngredient[];
  /** Extracted cooking steps, when a recipe scan provided them. */
  instructions?: string[];
}

export type IngredientPreferenceKind = 'always' | 'never';

/** Per-ingredient user preference — overrides learned scores. */
export interface IngredientPreference {
  id: string;
  /** normalizeIngredient() key — uniqueness anchor per user. */
  normalizedName: string;
  displayName: string;
  /** 'always' = keep stocked; 'never' = no recommendations. Absent on
   * dismiss-only rows (dismissedUntil set without a preference). */
  preference?: IngredientPreferenceKind;
  /** Suggested restock amount when the user set one. */
  preferredQuantity?: number;
  preferredUnit?: Unit;
  /** ISO timestamp — dismissed recommendations hide until then. */
  dismissedUntil?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Purchase {
  id: string;
  name: string;
  category: Category;
  quantity: number;
  unit: Unit;
  /** Groups purchases made in one checkout — the idempotency key for sync. */
  batchId?: string;
  purchasedAt: string;
}

// ── Phase 6: meal planning ──────────────────────────────────────────────

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface MealPlanEntry {
  id: string;
  /** 0 = Monday … 6 = Sunday, relative to the plan's weekStart. */
  day: number;
  slot: MealSlot;
  /** Snapshot of the recipe at plan time (scaled when cooked). */
  meal: Meal;
  servings: number;
  /** Set once cooked — guards against duplicate deductions. */
  cookedAt?: string;
}

export interface MealPlan {
  id: string;
  /** ISO date of the plan's Monday. */
  weekStart: string;
  entries: MealPlanEntry[];
  createdAt: string;
  updatedAt: string;
}

/** One cooked meal — append-only, batch-id idempotent like purchases. */
export interface MealConsumption {
  id: string;
  /** The plan entry this consumption fulfills, when applicable. */
  entryId?: string;
  batchId: string;
  mealName: string;
  servings: number;
  /** Actual quantities deducted (user-adjustable before confirming). */
  ingredients: MealIngredient[];
  cookedAt: string;
}

export interface DietaryPrefs {
  tags: string[];
  /** Preferred max total minutes; meals over it rank lower. */
  maxMinutes?: number;
}
