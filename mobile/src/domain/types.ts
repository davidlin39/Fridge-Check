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
  | 'takeout'
  | 'other';

export type StockStatus = 'in-stock' | 'low' | 'out';

export type StorageLocation = 'fridge' | 'freezer' | 'pantry';

export interface InventoryItem {
  id: string;
  name: string;
  category: Category;
  quantity: number;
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
  /** Groups purchases made in one checkout — the idempotency key for sync. */
  batchId?: string;
  /** Optional saved store visited for this purchase. */
  storeId?: string;
  /** Optional shopping trip record linking this checkout batch. */
  shoppingTripId?: string;
  /** Optional unit price recorded from a receipt scan. */
  unitPrice?: number;
  /** Optional receipt fingerprint for idempotent duplicate prevention. */
  receiptFingerprint?: string;
  purchasedAt: string;
}

// ── Phase 6: meal planning ──────────────────────────────────────────────

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface MealPlanEntry {
  id: string;
  /** 0 = Monday … 6 = Sunday, relative to the plan's weekStart. */
  day: number;
  slot: MealSlot;
  /** Optional scheduled time in 24-hour "HH:MM" format (defaults to slot time). */
  time?: string;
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

// ── Phase 7: consumption intelligence ────────────────────────────────────

/**
 * Why an inventory-affecting record happened. 'purchased', 'consumed', and
 * 'observed' are also derivable from purchases/consumptions/scans — the
 * event rows exist chiefly for what has no other record: corrections,
 * discards, manual removals.
 */
export type InventoryEventKind =
  | 'purchased'
  | 'consumed'
  | 'discarded'
  | 'correction'
  | 'observed'
  | 'removed';

export interface InventoryEvent {
  id: string;
  /** normalizeIngredient() key of the affected ingredient. */
  key: string;
  /** Display name at the time of the event. */
  name: string;
  kind: InventoryEventKind;
  /** Absolute quantity involved (positive number). */
  quantity?: number;
  /** Origin record — batchId for purchased/consumed, scan id for observed;
   * lets derived events dedupe against stored ones. */
  sourceId?: string;
  at: string;
}

export interface PredictionPrefs {
  /** Weekday numbers 0=Sunday … 6=Saturday the user typically shops. */
  shoppingDays: number[];
  /** Days of grocery coverage to buy for. */
  coverageDays: number;
  /** "Running low soon" threshold — days of predicted supply. */
  reminderDays: number;
  /** Extra buffer on top of coverage, in days of consumption. */
  safetyDays: number;
  /** Master switch for proactive "Running low soon" suggestions. */
  autoSuggest: boolean;
  /** Local notifications opt-in (permission requested only on enable). */
  notificationsEnabled: boolean;
}

/** A prediction written down so its accuracy can be evaluated later. */
export interface PredictionSnapshot {
  id: string;
  /** normalizeIngredient() key. */
  key: string;
  name: string;
  /** When the prediction was made. */
  predictedAt: string;
  /** Predicted depletion date (ISO), null when only a rate was forecast. */
  predictedDepletionAt: string | null;
  /** Predicted daily consumption rate. */
  dailyRate: number | null;
  /** Set once a confirmed outcome resolves the prediction. */
  resolvedAt?: string;
  outcome?: 'depleted' | 'invalidated';
}

export type StoreProvider = 'apple-mapkit' | 'manual';

export type StoreDistanceMiles = 1 | 3 | 5 | 10 | 25;

export interface Coordinates {
  latitude: number;
  longitude: number;
}

/** Ephemeral nearby store search result (not persisted wholesale). */
export interface DiscoveredStore {
  id: string;
  name: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  /** Straight-line distance in miles computed locally via Haversine, or null if unknown. */
  distanceMiles: number | null;
  provider: StoreProvider;
  /** Optional provider identifier (e.g. Apple MapKit MKMapItem identifier). */
  providerId?: string;
}

/**
 * User's saved store reference and personal label.
 * Persists only the user's explicit choices (never bulk provider catalogs or location history).
 */
export interface SavedStore {
  id: string;
  name: string;
  /** Optional user-authored label, e.g. "Weekly run" or "Near work". */
  label?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  provider: StoreProvider;
  providerId?: string;
  favorite: boolean;
  selected: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ShoppingTripItem {
  name: string;
  category: Category;
  quantity: number;
}

export interface ShoppingTrip {
  id: string;
  /** Optional owner user ID for strict multi-user isolation checks. */
  userId?: string;
  /** Checkout batch id — deduplicates retried/duplicate transactions. */
  batchId: string;
  /** Linked SavedStore id when the user selected a saved store. */
  storeId?: string;
  storeName: string;
  shoppedAt: string;
  items: ShoppingTripItem[];
  itemCount: number;
  /** Optional total spending in the user's currency when entered. */
  totalSpend?: number;
}

export type StoreOptimizationStrategy =
  | 'lowest-price'
  | 'preferred-store'
  | 'closest-store'
  | 'balanced';

export interface StorePreferences {
  primaryStoreId?: string;
  personalizationEnabled: boolean;
  maxDistanceMiles: StoreDistanceMiles;
  /** How to prioritize store recommendations on the shopping list. */
  optimizationStrategy?: StoreOptimizationStrategy;
}

// ── On-device grocery receipt scanning ─────────────────────────────────

export type ReceiptCurrency = 'USD' | 'CAD' | 'EUR' | 'GBP';

export interface ParsedReceiptDiscount {
  label: string;
  /** Positive dollar amount saved (e.g. 1.50 for -$1.50). */
  amount: number;
}

export interface ParsedReceiptItem {
  id: string;
  /** Original OCR line label before abbreviation expansion. */
  rawName: string;
  /** Normalized human-friendly grocery name. */
  name: string;
  category: Category;
  /** Count of units (e.g. 2 for "2 @ $3.50"); undefined when not printed. */
  quantity?: number;
  /** Weight in lbs for weighted produce (e.g. 1.85 lb). */
  weightLb?: number;
  /** Price per single unit or per lb when present on receipt. */
  unitPrice?: number;
  /** Extended line total as printed on receipt (negative for refunds). */
  lineTotal?: number;
  /** True when the line represents a refund or return. */
  isRefund?: boolean;
  /** True when likely non-grocery (bag fee, household paper, detergent, deposit). */
  isNonGrocery?: boolean;
  /** True if the name was expanded from an abbreviation dictionary or learned map. */
  expandedFromAbbrev?: boolean;
}

export interface ReceiptTotalDiscrepancy {
  hasDiscrepancy: boolean;
  itemsSum: number;
  discountsSum: number;
  computedSubtotal: number;
  computedTotal: number;
  printedSubtotal?: number;
  printedTotal?: number;
  /** Signed difference: computedTotal - printedTotal (or computedSubtotal - printedSubtotal). */
  delta: number;
  message?: string;
}

export interface ParsedReceipt {
  storeName?: string;
  storeAddress?: string;
  /** Normalized YYYY-MM-DD transaction date when detected. */
  transactionDate?: string;
  currency: ReceiptCurrency;
  items: ParsedReceiptItem[];
  discounts: ParsedReceiptDiscount[];
  subtotal?: number;
  tax?: number;
  total?: number;
  discrepancy: ReceiptTotalDiscrepancy;
  /** Deterministic fingerprint for duplicate receipt detection. */
  fingerprint: string;
  /** Number of sensitive lines stripped by the privacy redactor. */
  redactedLineCount: number;
}

export type PriceUnit =
  | 'g'
  | 'kg'
  | 'oz'
  | 'lb'
  | 'ml'
  | 'l'
  | 'fl_oz'
  | 'gal'
  | 'item'
  | 'dozen';

export interface PriceHistoryEntry {
  id: string;
  itemName: string;
  normalizedName: string;
  /** Optional product brand when known (e.g. "Chobani", "Kirkland"). */
  brand?: string;
  category: Category;
  /** Legacy major-unit price retained for compatibility; prefer pricePaidCents. */
  unitPrice: number;
  /** Total price paid in integer minor currency units (e.g. cents) BEFORE discount. */
  pricePaidCents?: number;
  /** Discount applied in integer minor currency units (e.g. 150 = $1.50 off). */
  discountCents?: number;
  /** Number of packages/items purchased (defaults to 1). */
  quantity?: number;
  /** Size of each package in `unit` when known (never assumed if omitted). */
  packageSize?: number;
  /** Measurement unit for `packageSize` or count (`item` / `dozen`). */
  unit?: PriceUnit;
  currency: ReceiptCurrency;
  storeId?: string;
  storeName?: string;
  recordedAt: string;
}

export interface ReceiptImageQuality {
  valid: boolean;
  warnings: string[];
}

// ── Offline intelligent grocery substitutions ──────────────────────────

export type SubstitutionTier =
  | 'same-product-different-size'
  | 'equivalent-brand'
  | 'similar-category'
  | 'recipe-alternative';

export type CookingContext =
  | 'general'
  | 'baking'
  | 'sauce'
  | 'pasta'
  | 'soup'
  | 'salad'
  | 'stir-fry'
  | 'roasting'
  | 'breakfast'
  | 'raw';

export type DietaryAttribute =
  | 'vegan'
  | 'vegetarian'
  | 'gluten-free'
  | 'dairy-free'
  | 'nut-free';

export type AllergenTag =
  | 'dairy'
  | 'eggs'
  | 'tree-nuts'
  | 'peanuts'
  | 'soy'
  | 'wheat'
  | 'fish'
  | 'shellfish'
  | 'sesame'
  | 'unknown';

export type SubstitutionConfidence = 'high' | 'medium' | 'low';

export interface SubstitutionRule {
  original: string;
  replacement: string;
  category: Category;
  tier: 'similar-category' | 'recipe-alternative';
  /** Multiplier applied to original quantity when well-established; null when unknown (never fabricated). */
  quantityRatio: number | null;
  /** Human-readable conversion note when known, e.g. "1:1 by volume" or "Use 3/4 the amount". */
  ratioNote: string;
  /** Contexts where this substitution works well. */
  cookingContexts: CookingContext[];
  /** Contexts where this substitution should be avoided or warned against. */
  avoidContexts?: CookingContext[];
  flavorDiff: string;
  textureDiff: string;
  dietaryAttributes: DietaryAttribute[];
  potentialAllergens: AllergenTag[];
  confidence: SubstitutionConfidence;
}

export interface SubstitutionFeedback {
  id: string;
  originalNormalized: string;
  replacementNormalized: string;
  acceptedCount: number;
  rejectedCount: number;
  lastDecision: 'accepted' | 'rejected';
  updatedAt: string;
}

// ── Historical store availability & trip recommendations ───────────────

export type AvailabilityStatus =
  | 'purchased'
  | 'available_not_purchased'
  | 'out_of_stock'
  | 'could_not_find'
  | 'skipped'
  | 'unknown';

export type AvailabilityLabel =
  | 'Frequently found here'
  | 'Previously purchased here'
  | 'Recently reported unavailable'
  | 'Limited information'
  | 'Unknown';

export interface AvailabilityObservation {
  id: string;
  storeId?: string;
  storeName: string;
  itemName: string;
  normalizedName: string;
  status: AvailabilityStatus;
  observedAt: string;
}
