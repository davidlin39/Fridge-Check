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
}

export interface Meal {
  id: string;
  name: string;
  servings: number;
  prepMinutes: number;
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
