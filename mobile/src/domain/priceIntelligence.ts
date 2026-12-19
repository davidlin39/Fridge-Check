/**
 * Historical Grocery Price Intelligence — 100% local, zero external APIs.
 *
 * Uses ONLY user-confirmed receipt data and manually entered purchase prices.
 * - All monetary math uses integer minor currency units (e.g., cents).
 * - Never compares incompatible measurement families (mass vs volume vs count).
 * - Never assumes unknown package sizes.
 * - Never presents historical prices as live store prices.
 * - Never treats missing prices as zero.
 * - Never mixes currencies (USD, CAD, EUR, GBP are always isolated).
 */

import { normalizeIngredient } from './personalization';
import { normalizeStoreText } from './stores';
import type {
  Category,
  PriceHistoryEntry,
  PriceUnit,
  ReceiptCurrency,
  SavedStore,
  ShoppingListItem,
  ShoppingTrip,
  StoreOptimizationStrategy,
} from './types';

// ── 1. Integer minor currency unit helpers ──────────────────────────────

const CURRENCY_SYMBOL: Record<ReceiptCurrency, string> = {
  USD: '$',
  CAD: 'CA$',
  EUR: '€',
  GBP: '£',
};

/** Converts major currency amount (e.g. 4.99) to exact integer minor units (499). */
export function toMinorUnits(majorAmount: number): number {
  if (!Number.isFinite(majorAmount)) return 0;
  return Math.round(majorAmount * 100);
}

/** Converts integer minor units (499) back to major units (4.99). */
export function fromMinorUnits(minorUnits: number): number {
  return Math.round(minorUnits) / 100;
}

/** Formats integer minor units as a display string, e.g. 499 USD -> "$4.99". */
export function formatMinorCurrency(
  minorUnits: number,
  currency: ReceiptCurrency = 'USD',
): string {
  const sym = CURRENCY_SYMBOL[currency] ?? '$';
  const sign = minorUnits < 0 ? '-' : '';
  const abs = Math.abs(Math.round(minorUnits));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${sym}${whole}.${frac}`;
}

/** Net paid in integer minor units (price paid minus discounts, floored at 0). */
export function effectivePaidCents(entry: PriceHistoryEntry): number {
  const gross =
    entry.pricePaidCents !== undefined
      ? Math.round(entry.pricePaidCents)
      : toMinorUnits(entry.unitPrice * (entry.quantity ?? 1));
  const disc = Math.max(0, Math.round(entry.discountCents ?? 0));
  return Math.max(0, gross - disc);
}

// ── 2. Unit price normalization (mass, volume, count) ───────────────────

export type MeasurementFamily = 'mass' | 'volume' | 'count';

export interface NormalizedUnitPrice {
  family: MeasurementFamily;
  /** Canonical basis label: 'kg', 'l', or 'item'. */
  canonicalBasis: 'kg' | 'l' | 'item';
  /** Integer minor units per canonical basis (per kg, per liter, or per item). */
  centsPerCanonical: number;
  /** Integer minor units per kg (mass only). */
  centsPerKg?: number;
  /** Integer minor units per lb (mass only). */
  centsPerLb?: number;
  /** Integer minor units per liter (volume only). */
  centsPerLiter?: number;
  /** Integer minor units per item (count only). */
  centsPerItem?: number;
  /** Integer minor units per dozen (count only). */
  centsPerDozen?: number;
  currency: ReceiptCurrency;
}

const MASS_TO_GRAMS: Partial<Record<PriceUnit, number>> = {
  g: 1,
  kg: 1000,
  oz: 28.349523125,
  lb: 453.59237,
};

const VOLUME_TO_ML: Partial<Record<PriceUnit, number>> = {
  ml: 1,
  l: 1000,
  fl_oz: 29.5735295625,
  gal: 3785.411784,
};

export function measurementFamilyFor(unit?: PriceUnit): MeasurementFamily | null {
  if (!unit) return null;
  if (unit in MASS_TO_GRAMS) return 'mass';
  if (unit in VOLUME_TO_ML) return 'volume';
  if (unit === 'item' || unit === 'dozen') return 'count';
  return null;
}

/**
 * Computes comparable unit prices in integer minor units.
 *
 * Rules:
 * - Never assumes unknown package sizes: mass/volume units REQUIRE an explicit
 *   positive `packageSize`, otherwise returns `null`.
 * - Count units (`item` / `dozen`) use `quantity * (packageSize ?? 1)`.
 * - Returns `null` when price or quantity is invalid.
 */
export function normalizeUnitPrice(entry: PriceHistoryEntry): NormalizedUnitPrice | null {
  const netCents = effectivePaidCents(entry);
  if (netCents <= 0) return null;

  const qty = entry.quantity ?? 1;
  if (!Number.isFinite(qty) || qty <= 0) return null;

  const unit = entry.unit;
  const family = measurementFamilyFor(unit);
  if (!family) return null;

  if (family === 'mass') {
    // Never assume package size when unknown for weight-based items!
    if (!entry.packageSize || !Number.isFinite(entry.packageSize) || entry.packageSize <= 0) {
      return null;
    }
    const gramsPerUnit = MASS_TO_GRAMS[unit!]!;
    const totalGrams = entry.packageSize * qty * gramsPerUnit;
    if (totalGrams <= 0) return null;

    const centsPerKg = Math.round((netCents * 1000) / totalGrams);
    const centsPerLb = Math.round((netCents * 453.59237) / totalGrams);
    return {
      family: 'mass',
      canonicalBasis: 'kg',
      centsPerCanonical: centsPerKg,
      centsPerKg,
      centsPerLb,
      currency: entry.currency,
    };
  }

  if (family === 'volume') {
    if (!entry.packageSize || !Number.isFinite(entry.packageSize) || entry.packageSize <= 0) {
      return null;
    }
    const mlPerUnit = VOLUME_TO_ML[unit!]!;
    const totalMl = entry.packageSize * qty * mlPerUnit;
    if (totalMl <= 0) return null;

    const centsPerLiter = Math.round((netCents * 1000) / totalMl);
    return {
      family: 'volume',
      canonicalBasis: 'l',
      centsPerCanonical: centsPerLiter,
      centsPerLiter,
      currency: entry.currency,
    };
  }

  // Count family: 'item' or 'dozen'
  const itemsPerPkg = unit === 'dozen' ? 12 * (entry.packageSize ?? 1) : (entry.packageSize ?? 1);
  const totalItems = qty * itemsPerPkg;
  if (totalItems <= 0) return null;

  const centsPerItem = Math.round(netCents / totalItems);
  const centsPerDozen = Math.round((netCents * 12) / totalItems);
  return {
    family: 'count',
    canonicalBasis: 'item',
    centsPerCanonical: centsPerItem,
    centsPerItem,
    centsPerDozen,
    currency: entry.currency,
  };
}

export interface UnitPriceComparison {
  compatible: boolean;
  reason?: string;
  basis?: 'kg' | 'l' | 'item';
  aCents?: number;
  bCents?: number;
  /** Signed difference: aCents - bCents (negative means A is cheaper). */
  deltaCents?: number;
}

/**
 * Compares two PriceHistoryEntry records ONLY when they share the same
 * currency and measurement family (never compares mass vs volume vs count,
 * and never compares entries with unknown package sizes).
 */
export function compareNormalizedUnitPrices(
  a: PriceHistoryEntry,
  b: PriceHistoryEntry,
): UnitPriceComparison {
  if (a.currency !== b.currency) {
    return {
      compatible: false,
      reason: `Cannot compare ${a.currency} with ${b.currency} without an exchange rate.`,
    };
  }
  const na = normalizeUnitPrice(a);
  const nb = normalizeUnitPrice(b);
  if (!na || !nb) {
    return {
      compatible: false,
      reason: 'Package size or unit is unknown for one or both items.',
    };
  }
  if (na.family !== nb.family) {
    return {
      compatible: false,
      reason: `Incompatible units: cannot compare ${na.family} (${a.unit}) with ${nb.family} (${b.unit}).`,
    };
  }
  return {
    compatible: true,
    basis: na.canonicalBasis,
    aCents: na.centsPerCanonical,
    bCents: nb.centsPerCanonical,
    deltaCents: na.centsPerCanonical - nb.centsPerCanonical,
  };
}

// ── 3. Recency-weighted price estimation & basket comparison ────────────

export type PriceConfidence = 'high' | 'medium' | 'low';

export interface IngredientPriceEstimate {
  normalizedName: string;
  itemName: string;
  currency: ReceiptCurrency;
  /** Recency-weighted estimated unit price per item in integer minor units. */
  weightedUnitCents: number;
  /** Latest observed unit price in integer minor units. */
  latestUnitCents: number;
  /** ISO date of the most recent observation. */
  latestObservedAt: string;
  observationCount: number;
  /** True when the latest observation is older than staleDays (default 90d). */
  isOutdated: boolean;
  confidence: PriceConfidence;
}

export const DEFAULT_PRICE_HALF_LIFE_DAYS = 45;
export const DEFAULT_STALE_PRICE_DAYS = 90;

function priceDecayWeight(ageDays: number, halfLifeDays: number): number {
  const safeAge = Math.max(0, ageDays);
  const safeHalfLife = Math.max(1, halfLifeDays);
  return Math.pow(0.5, safeAge / safeHalfLife);
}

/**
 * Estimates the historical per-item cost for one ingredient at one store
 * using recency-weighted exponential decay. Never mixes currencies.
 */
export function estimateIngredientPrice(
  entries: PriceHistoryEntry[],
  options: {
    now?: Date;
    halfLifeDays?: number;
    staleDays?: number;
    currency?: ReceiptCurrency;
  } = {},
): IngredientPriceEstimate | null {
  if (entries.length === 0) return null;
  const nowMs = (options.now ?? new Date()).getTime();
  const halfLife = options.halfLifeDays ?? DEFAULT_PRICE_HALF_LIFE_DAYS;
  const staleDays = options.staleDays ?? DEFAULT_STALE_PRICE_DAYS;

  const targetCurrency = options.currency ?? entries[0].currency;
  const matching = entries
    .filter((e) => e.currency === targetCurrency && effectivePaidCents(e) > 0)
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));

  if (matching.length === 0) return null;

  let weightedSum = 0;
  let totalWeight = 0;
  for (const e of matching) {
    const qty = Math.max(1, e.quantity ?? 1);
    const perItemCents = Math.round(effectivePaidCents(e) / qty);
    const ageDays = Math.max(0, (nowMs - new Date(e.recordedAt).getTime()) / 86_400_000);
    const w = priceDecayWeight(ageDays, halfLife);
    weightedSum += perItemCents * w;
    totalWeight += w;
  }

  const latest = matching[0];
  const latestQty = Math.max(1, latest.quantity ?? 1);
  const latestUnitCents = Math.round(effectivePaidCents(latest) / latestQty);
  const latestAgeDays = Math.max(0, (nowMs - new Date(latest.recordedAt).getTime()) / 86_400_000);
  const isOutdated = latestAgeDays > staleDays;

  let confidence: PriceConfidence = 'low';
  if (!isOutdated && matching.length >= 2) {
    confidence = 'high';
  } else if (!isOutdated || matching.length >= 2) {
    confidence = 'medium';
  }

  return {
    normalizedName: latest.normalizedName,
    itemName: latest.itemName,
    currency: targetCurrency,
    weightedUnitCents: Math.round(weightedSum / Math.max(1e-9, totalWeight)),
    latestUnitCents,
    latestObservedAt: latest.recordedAt,
    observationCount: matching.length,
    isOutdated,
    confidence,
  };
}

export interface StoreBasketEstimate {
  storeKey: string;
  storeId?: string;
  storeName: string;
  currency: ReceiptCurrency;
  /** Estimated cost in integer minor units for ONLY the items with known prices. */
  estimatedKnownCents: number;
  /** Number of list items with a known historical price at this store. */
  pricedItemCount: number;
  /** Total unchecked items on the shopping list. */
  totalItemCount: number;
  /** Percentage (0..100) of shopping list items with known prices at this store. */
  coveragePct: number;
  /** True only when 100% of shopping list items have known prices at this store. */
  isCompleteBasket: boolean;
  /** Latest observation date among priced items at this store. */
  latestObservedAt: string;
  confidence: PriceConfidence;
  /** Difference vs the cheapest comparable store (0 for cheapest; positive = more expensive). */
  diffFromCheapestCents: number | null;
  /** Normalized item keys priced at this store (used for identical-basket overlap checks). */
  pricedItemKeys: string[];
  /** Per-item estimates for display of latest price & observation date. */
  itemEstimates: Record<string, IngredientPriceEstimate>;
}

export interface ShoppingListPriceComparison {
  currency: ReceiptCurrency;
  stores: StoreBasketEstimate[];
  cheapestStore: StoreBasketEstimate | null;
  /** Recommended store according to the user's chosen optimization strategy. */
  recommendedStore: StoreBasketEstimate | null;
  /** Estimated savings in integer minor units between the highest and cheapest comparable stores
   * computed strictly over the IDENTICAL set of overlapping items. */
  estimatedSavingsCents: number;
  /** Number of items shared across the compared stores for the savings calculation. */
  comparedOverlapItemCount: number;
  /** True when stores do not all have 100% basket coverage. */
  isPartialComparison: boolean;
  strategy: StoreOptimizationStrategy;
  disclaimer: string;
}

export function compareShoppingListAcrossStores(
  shoppingList: ShoppingListItem[],
  priceHistory: PriceHistoryEntry[],
  options: {
    savedStores?: SavedStore[];
    primaryStoreId?: string;
    storeDistancesMiles?: Record<string, number>;
    strategy?: StoreOptimizationStrategy;
    currency?: ReceiptCurrency;
    now?: Date;
  } = {},
): ShoppingListPriceComparison {
  const strategy = options.strategy ?? 'balanced';
  const disclaimer =
    'Estimates use your historical receipts and manual prices — not live store prices.';
  const activeItems = shoppingList.filter((i) => !i.checked);

  if (activeItems.length === 0 || priceHistory.length === 0) {
    return {
      currency: options.currency ?? 'USD',
      stores: [],
      cheapestStore: null,
      recommendedStore: null,
      estimatedSavingsCents: 0,
      comparedOverlapItemCount: 0,
      isPartialComparison: false,
      strategy,
      disclaimer,
    };
  }

  // Pick dominant or requested currency — never mix currencies.
  const currencyCounts = new Map<ReceiptCurrency, number>();
  for (const e of priceHistory) {
    currencyCounts.set(e.currency, (currencyCounts.get(e.currency) ?? 0) + 1);
  }
  const currency =
    options.currency ??
    [...currencyCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ??
    'USD';

  // Group price history by store key (storeId or normalized storeName).
  const byStore = new Map<
    string,
    { storeId?: string; storeName: string; entries: PriceHistoryEntry[] }
  >();
  for (const entry of priceHistory) {
    if (entry.currency !== currency) continue;
    const storeName = entry.storeName?.trim() || 'Unknown Store';
    const key = entry.storeId ?? `name:${normalizeStoreText(storeName)}`;
    const bucket = byStore.get(key) ?? {
      storeId: entry.storeId,
      storeName,
      entries: [],
    };
    bucket.entries.push(entry);
    byStore.set(key, bucket);
  }

  const stores: StoreBasketEstimate[] = [];
  for (const [storeKey, bucket] of byStore.entries()) {
    let estimatedKnownCents = 0;
    let pricedItemCount = 0;
    let latestObservedAt = '';
    const pricedItemKeys: string[] = [];
    const itemEstimates: Record<string, IngredientPriceEstimate> = {};
    let outdatedCount = 0;

    for (const item of activeItems) {
      const key = normalizeIngredient(item.name);
      const matchingEntries = bucket.entries.filter(
        (e) => normalizeIngredient(e.normalizedName || e.itemName) === key,
      );
      const est = estimateIngredientPrice(matchingEntries, {
        now: options.now,
        currency,
      });
      // Never treat missing prices as zero!
      if (!est) continue;

      pricedItemCount += 1;
      pricedItemKeys.push(key);
      itemEstimates[key] = est;
      estimatedKnownCents += est.weightedUnitCents * Math.max(1, Math.round(item.quantity));
      if (est.latestObservedAt > latestObservedAt) {
        latestObservedAt = est.latestObservedAt;
      }
      if (est.isOutdated) outdatedCount += 1;
    }

    if (pricedItemCount === 0) continue;

    const coveragePct = Math.round((pricedItemCount / activeItems.length) * 100);
    const isCompleteBasket = pricedItemCount === activeItems.length;
    const confidence: PriceConfidence =
      coveragePct >= 80 && outdatedCount === 0
        ? 'high'
        : coveragePct >= 50 && outdatedCount < pricedItemCount
          ? 'medium'
          : 'low';

    stores.push({
      storeKey,
      storeId: bucket.storeId,
      storeName: bucket.storeName,
      currency,
      estimatedKnownCents,
      pricedItemCount,
      totalItemCount: activeItems.length,
      coveragePct,
      isCompleteBasket,
      latestObservedAt,
      confidence,
      diffFromCheapestCents: null,
      pricedItemKeys,
      itemEstimates,
    });
  }

  if (stores.length === 0) {
    return {
      currency,
      stores: [],
      cheapestStore: null,
      recommendedStore: null,
      estimatedSavingsCents: 0,
      comparedOverlapItemCount: 0,
      isPartialComparison: false,
      strategy,
      disclaimer,
    };
  }

  // Compute identical-item overlap across stores so savings are NEVER distorted by missing items!
  const isPartialComparison = stores.some((s) => !s.isCompleteBasket);

  // Find common overlapping item keys across all stores that have >= 1 item
  let commonKeys = new Set<string>(stores[0].pricedItemKeys);
  for (let i = 1; i < stores.length; i++) {
    const next = new Set(stores[i].pricedItemKeys);
    commonKeys = new Set([...commonKeys].filter((k) => next.has(k)));
  }

  const overlapTotals = new Map<string, number>();
  if (commonKeys.size > 0) {
    for (const s of stores) {
      let sum = 0;
      for (const item of activeItems) {
        const key = normalizeIngredient(item.name);
        if (!commonKeys.has(key)) continue;
        const est = s.itemEstimates[key];
        if (est) sum += est.weightedUnitCents * Math.max(1, Math.round(item.quantity));
      }
      overlapTotals.set(s.storeKey, sum);
    }
  }

  // Sort by comparable overlap total (or complete basket cost when 100% covered)
  stores.sort((a, b) => {
    if (commonKeys.size > 0) {
      const diff = (overlapTotals.get(a.storeKey) ?? 0) - (overlapTotals.get(b.storeKey) ?? 0);
      if (diff !== 0) return diff;
    }
    if (b.coveragePct !== a.coveragePct) return b.coveragePct - a.coveragePct;
    return a.estimatedKnownCents - b.estimatedKnownCents;
  });

  const cheapestStore = stores[0] ?? null;
  let estimatedSavingsCents = 0;
  if (stores.length >= 2 && commonKeys.size > 0) {
    const minOverlap = overlapTotals.get(stores[0].storeKey) ?? 0;
    const maxOverlap = Math.max(...stores.map((s) => overlapTotals.get(s.storeKey) ?? minOverlap));
    estimatedSavingsCents = Math.max(0, maxOverlap - minOverlap);
    for (const s of stores) {
      s.diffFromCheapestCents = (overlapTotals.get(s.storeKey) ?? minOverlap) - minOverlap;
    }
  } else if (stores.length === 1) {
    stores[0].diffFromCheapestCents = 0;
  }

  // Pick recommended store according to user's optimization strategy
  const savedById = new Map((options.savedStores ?? []).map((s) => [s.id, s]));
  const distances = options.storeDistancesMiles ?? {};

  const recommendedStore = selectStoreByStrategy(stores, {
    strategy,
    primaryStoreId: options.primaryStoreId,
    savedById,
    distances,
    overlapTotals,
  });

  return {
    currency,
    stores,
    cheapestStore,
    recommendedStore,
    estimatedSavingsCents,
    comparedOverlapItemCount: commonKeys.size,
    isPartialComparison,
    strategy,
    disclaimer,
  };
}

function selectStoreByStrategy(
  stores: StoreBasketEstimate[],
  ctx: {
    strategy: StoreOptimizationStrategy;
    primaryStoreId?: string;
    savedById: Map<string, SavedStore>;
    distances: Record<string, number>;
    overlapTotals: Map<string, number>;
  },
): StoreBasketEstimate | null {
  if (stores.length === 0) return null;
  if (ctx.strategy === 'lowest-price') return stores[0];

  if (ctx.strategy === 'preferred-store') {
    const primary = stores.find((s) => s.storeId && s.storeId === ctx.primaryStoreId);
    if (primary) return primary;
    const fav = stores.find((s) => s.storeId && ctx.savedById.get(s.storeId)?.favorite);
    if (fav) return fav;
    return stores[0];
  }

  if (ctx.strategy === 'closest-store') {
    const withDist = stores
      .map((s) => ({ s, dist: s.storeId ? ctx.distances[s.storeId] : undefined }))
      .filter((x): x is { s: StoreBasketEstimate; dist: number } => x.dist !== undefined);
    if (withDist.length > 0) {
      withDist.sort((a, b) => a.dist - b.dist);
      return withDist[0].s;
    }
    return stores[0];
  }

  // 'balanced': 50% normalized price score + 50% normalized distance score (missing distance neutral)
  const costs = stores.map((s) => ctx.overlapTotals.get(s.storeKey) ?? s.estimatedKnownCents);
  const minCost = Math.min(...costs);
  const maxCost = Math.max(...costs);
  const knownDists = stores
    .map((s) => (s.storeId ? ctx.distances[s.storeId] : undefined))
    .filter((d): d is number => d !== undefined);
  const maxDist = knownDists.length > 0 ? Math.max(...knownDists, 1) : 1;

  let best = stores[0];
  let bestScore = -1;
  for (let i = 0; i < stores.length; i++) {
    const s = stores[i];
    const priceScore =
      maxCost === minCost ? 1 : 1 - (costs[i] - minCost) / Math.max(1, maxCost - minCost);
    const dist = s.storeId ? ctx.distances[s.storeId] : undefined;
    const distScore = dist !== undefined ? Math.max(0, 1 - dist / maxDist) : 0.5;
    const score = 0.5 * priceScore + 0.5 * distScore;
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

// ── 4. Grocery Spending Insights ────────────────────────────────────────

export interface SpendBucket {
  label: string;
  cents: number;
  count: number;
}

export interface IngredientPriceTrend {
  normalizedName: string;
  itemName: string;
  currency: ReceiptCurrency;
  latestCents: number;
  minCents: number;
  maxCents: number;
  /** Signed percentage change from earliest to latest observation. */
  changePct: number;
  observations: number;
  latestObservedAt: string;
}

export interface SavingsOpportunity {
  normalizedName: string;
  itemName: string;
  currency: ReceiptCurrency;
  cheaperStore: string;
  pricierStore: string;
  cheaperCents: number;
  pricierCents: number;
  savingsCents: number;
  basisLabel: string;
}

export interface GrocerySpendingInsights {
  currency: ReceiptCurrency;
  weeklySpendCents: number;
  monthlySpendCents: number;
  byStore: SpendBucket[];
  byCategory: SpendBucket[];
  mostExpensive: {
    itemName: string;
    storeName?: string;
    cents: number;
    recordedAt: string;
  }[];
  priceTrends: IngredientPriceTrend[];
  savingsOpportunities: SavingsOpportunity[];
}

export function computeSpendingInsights(
  priceHistory: PriceHistoryEntry[],
  trips: ShoppingTrip[] = [],
  options: { now?: Date; currency?: ReceiptCurrency } = {},
): GrocerySpendingInsights {
  const nowMs = (options.now ?? new Date()).getTime();
  const weekCutoff = nowMs - 7 * 86_400_000;
  const monthCutoff = nowMs - 30 * 86_400_000;

  const currency =
    options.currency ?? priceHistory[0]?.currency ?? 'USD';

  const entries = priceHistory.filter((e) => e.currency === currency);

  let weeklySpendCents = 0;
  let monthlySpendCents = 0;

  const storeMap = new Map<string, { cents: number; count: number }>();
  const catMap = new Map<Category, { cents: number; count: number }>();
  const byIngredient = new Map<string, PriceHistoryEntry[]>();

  for (const e of entries) {
    const cents = effectivePaidCents(e);
    const ts = new Date(e.recordedAt).getTime();
    if (ts >= weekCutoff) weeklySpendCents += cents;
    if (ts >= monthCutoff) monthlySpendCents += cents;

    const store = e.storeName?.trim() || 'Other';
    const sb = storeMap.get(store) ?? { cents: 0, count: 0 };
    sb.cents += cents;
    sb.count += 1;
    storeMap.set(store, sb);

    const cb = catMap.get(e.category) ?? { cents: 0, count: 0 };
    cb.cents += cents;
    cb.count += 1;
    catMap.set(e.category, cb);

    const key = normalizeIngredient(e.normalizedName || e.itemName);
    const list = byIngredient.get(key) ?? [];
    list.push(e);
    byIngredient.set(key, list);
  }

  // Include trip totals for checkouts not already itemized in priceHistory (matched by store + day).
  const itemizedStoreDays = new Set(
    entries.map(
      (e) => `${normalizeStoreText(e.storeName ?? '')}|${e.recordedAt.slice(0, 10)}`,
    ),
  );
  for (const t of trips) {
    if (t.totalSpend === undefined) continue;
    const tripKey = `${normalizeStoreText(t.storeName)}|${t.shoppedAt.slice(0, 10)}`;
    if (itemizedStoreDays.has(tripKey)) continue;
    const cents = toMinorUnits(t.totalSpend);
    const ts = new Date(t.shoppedAt).getTime();
    if (ts >= weekCutoff) weeklySpendCents += cents;
    if (ts >= monthCutoff) monthlySpendCents += cents;
    const sb = storeMap.get(t.storeName) ?? { cents: 0, count: 0 };
    sb.cents += cents;
    sb.count += 1;
    storeMap.set(t.storeName, sb);
  }

  const byStore: SpendBucket[] = [...storeMap.entries()]
    .map(([label, v]) => ({ label, ...v }))
    .sort((a, b) => b.cents - a.cents);

  const byCategory: SpendBucket[] = [...catMap.entries()]
    .map(([label, v]) => ({ label, ...v }))
    .sort((a, b) => b.cents - a.cents);

  const mostExpensive = [...entries]
    .map((e) => ({
      itemName: e.itemName,
      storeName: e.storeName,
      cents: effectivePaidCents(e),
      recordedAt: e.recordedAt,
    }))
    .sort((a, b) => b.cents - a.cents)
    .slice(0, 5);

  const priceTrends: IngredientPriceTrend[] = [];
  const savingsOpportunities: SavingsOpportunity[] = [];

  for (const [key, list] of byIngredient.entries()) {
    const sorted = [...list].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    const perItems = sorted.map((e) => Math.round(effectivePaidCents(e) / Math.max(1, e.quantity ?? 1)));
    const first = perItems[0];
    const latest = perItems[perItems.length - 1];
    const changePct = first > 0 ? Math.round(((latest - first) / first) * 100) : 0;

    priceTrends.push({
      normalizedName: key,
      itemName: sorted[sorted.length - 1].itemName,
      currency,
      latestCents: latest,
      minCents: Math.min(...perItems),
      maxCents: Math.max(...perItems),
      changePct,
      observations: sorted.length,
      latestObservedAt: sorted[sorted.length - 1].recordedAt,
    });

    // Cross-store comparable savings opportunities (only compare compatible units!).
    const latestByStore = new Map<string, PriceHistoryEntry>();
    for (const e of sorted) {
      if (!e.storeName) continue;
      latestByStore.set(e.storeName, e);
    }
    const storeEntries = [...latestByStore.values()];
    if (storeEntries.length >= 2) {
      let bestPair: SavingsOpportunity | null = null;
      for (let i = 0; i < storeEntries.length; i++) {
        for (let j = i + 1; j < storeEntries.length; j++) {
          const cmp = compareNormalizedUnitPrices(storeEntries[i], storeEntries[j]);
          if (!cmp.compatible || cmp.aCents === undefined || cmp.bCents === undefined) continue;
          const diff = Math.abs(cmp.aCents - cmp.bCents);
          if (diff <= 0) continue;
          const aCheaper = cmp.aCents < cmp.bCents;
          const candidate: SavingsOpportunity = {
            normalizedName: key,
            itemName: storeEntries[i].itemName,
            currency,
            cheaperStore: aCheaper ? storeEntries[i].storeName! : storeEntries[j].storeName!,
            pricierStore: aCheaper ? storeEntries[j].storeName! : storeEntries[i].storeName!,
            cheaperCents: Math.min(cmp.aCents, cmp.bCents),
            pricierCents: Math.max(cmp.aCents, cmp.bCents),
            savingsCents: diff,
            basisLabel: `per ${cmp.basis}`,
          };
          if (!bestPair || candidate.savingsCents > bestPair.savingsCents) {
            bestPair = candidate;
          }
        }
      }
      if (bestPair) savingsOpportunities.push(bestPair);
    }
  }

  priceTrends.sort((a, b) => b.observations - a.observations || b.latestCents - a.latestCents);
  savingsOpportunities.sort((a, b) => b.savingsCents - a.savingsCents);

  return {
    currency,
    weeklySpendCents,
    monthlySpendCents,
    byStore,
    byCategory,
    mostExpensive,
    priceTrends: priceTrends.slice(0, 8),
    savingsOpportunities: savingsOpportunities.slice(0, 5),
  };
}
