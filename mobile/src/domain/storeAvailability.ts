/**
 * Historical Store Availability & Shopping Trip Recommendations — 100% local.
 *
 * - Never scrapes external websites or calls paid retailer APIs.
 * - Never claims access to live real-time store inventory.
 * - Never treats 'skipped' or 'available_not_purchased' or 'unknown' as unavailability.
 * - Uses Laplace/Bayesian smoothing + recency decay so incomplete data is never
 *   unfairly favored over stores with richer confirmed history.
 */

import { normalizeIngredient } from './personalization';
import { compareShoppingListAcrossStores } from './priceIntelligence';
import { rankStores } from './storePreferences';
import { normalizeStoreText } from './stores';
import { findSubstitutionsForItem } from './substitutions';
import type {
  AvailabilityLabel,
  AvailabilityObservation,
  AvailabilityStatus,
  DietaryPrefs,
  MealPlan,
  PriceHistoryEntry,
  Purchase,
  ReceiptCurrency,
  SavedStore,
  ShoppingListItem,
  ShoppingTrip,
  StorePreferences,
  SubstitutionFeedback,
} from './types';

export const AVAILABILITY_DISCLAIMER =
  'Based on your historical visits — not confirmed real-time store inventory.';

export const AVAILABILITY_STATUS_LABELS: Record<AvailabilityStatus, string> = {
  purchased: 'Purchased',
  available_not_purchased: 'Available (not bought)',
  out_of_stock: 'Out of stock',
  could_not_find: 'Could not find',
  skipped: 'Skipped',
  unknown: 'Unknown',
};

export interface TripRecommendationWeights {
  availability: number;
  price: number;
  distance: number;
  preference: number;
  substitution: number;
}

export const DEFAULT_TRIP_WEIGHTS: TripRecommendationWeights = {
  availability: 0.4,
  price: 0.25,
  distance: 0.15,
  preference: 0.15,
  substitution: 0.05,
};

export type AvailabilityConfidence = 'high' | 'medium' | 'low' | 'none';

export interface ItemAvailabilityEstimate {
  itemName: string;
  normalizedName: string;
  storeName: string;
  /** Smoothed historical availability probability in [0, 1]. */
  probability: number;
  label: AvailabilityLabel;
  confidence: AvailabilityConfidence;
  positiveCount: number;
  negativeCount: number;
  purchaseCount: number;
  latestObservedAt?: string;
  isOutdated: boolean;
}

const DEFAULT_AVAIL_HALF_LIFE_DAYS = 60;
const STALE_OBS_DAYS = 90;
const RECENT_UNAVAILABLE_DAYS = 30;

function recencyWeight(ageDays: number, halfLifeDays: number): number {
  return Math.pow(0.5, Math.max(0, ageDays) / Math.max(1, halfLifeDays));
}

function storeKeyOf(storeId?: string, storeName?: string): string {
  if (storeId) return `id:${storeId}`;
  return `name:${normalizeStoreText(storeName ?? '')}`;
}

/**
 * Estimates historical item availability at a specific store using smoothed,
 * recency-weighted frequencies.
 *
 * Rules:
 * - 'purchased' -> positive evidence (weight 1.0)
 * - 'available_not_purchased' -> positive evidence (weight 0.9) — NOT unavailability
 * - 'out_of_stock' -> negative evidence (weight 1.0)
 * - 'could_not_find' -> softer negative evidence (weight 0.6)
 * - 'skipped' & 'unknown' -> ignored (never treated as unavailability)
 */
export function estimateItemAvailabilityAtStore(
  itemName: string,
  store: { id?: string; name: string },
  observations: AvailabilityObservation[],
  purchases: Purchase[] = [],
  options: { now?: Date; halfLifeDays?: number; storeTripCount?: number } = {},
): ItemAvailabilityEstimate {
  const normItem = normalizeIngredient(itemName);
  const nowMs = (options.now ?? new Date()).getTime();
  const halfLife = options.halfLifeDays ?? DEFAULT_AVAIL_HALF_LIFE_DAYS;
  const targetStoreKey = storeKeyOf(store.id, store.name);
  const targetNameNorm = normalizeStoreText(store.name);

  const matchesStore = (sId?: string, sName?: string): boolean => {
    // When both IDs are present, require exact ID equality so same-name branches stay isolated.
    if (store.id && sId) return store.id === sId;
    if (sName && normalizeStoreText(sName) === targetNameNorm && targetNameNorm.length > 0) {
      return true;
    }
    return storeKeyOf(sId, sName) === targetStoreKey;
  };

  let weightedPos = 0;
  let weightedNeg = 0;
  let positiveCount = 0;
  let negativeCount = 0;
  let purchaseCount = 0;
  let latestObservedAt = '';
  let recentNegative = false;

  // 1. Explicit availability observations
  const seenPurchaseTimestamps = new Set<string>();
  for (const obs of observations) {
    if (normalizeIngredient(obs.normalizedName || obs.itemName) !== normItem) continue;
    if (!matchesStore(obs.storeId, obs.storeName)) continue;

    // Skipped and unknown are NEVER treated as evidence of unavailability.
    if (obs.status === 'skipped' || obs.status === 'unknown') continue;

    const ageDays = Math.max(0, (nowMs - new Date(obs.observedAt).getTime()) / 86_400_000);
    const w = recencyWeight(ageDays, halfLife);
    if (obs.observedAt > latestObservedAt) latestObservedAt = obs.observedAt;

    if (obs.status === 'purchased') {
      weightedPos += w * 1.0;
      positiveCount += 1;
      purchaseCount += 1;
      seenPurchaseTimestamps.add(obs.observedAt.slice(0, 16));
    } else if (obs.status === 'available_not_purchased') {
      weightedPos += w * 0.9;
      positiveCount += 1;
    } else if (obs.status === 'out_of_stock') {
      weightedNeg += w * 1.0;
      negativeCount += 1;
      if (ageDays <= RECENT_UNAVAILABLE_DAYS) recentNegative = true;
    } else if (obs.status === 'could_not_find') {
      weightedNeg += w * 0.6;
      negativeCount += 1;
      if (ageDays <= RECENT_UNAVAILABLE_DAYS) recentNegative = true;
    }
  }

  // 2. Confirmed historical purchases linked to this store (avoid double-counting same timestamp)
  for (const p of purchases) {
    if (!p.storeId || !store.id || p.storeId !== store.id) continue;
    if (normalizeIngredient(p.name) !== normItem) continue;
    if (seenPurchaseTimestamps.has(p.purchasedAt.slice(0, 16))) continue;

    const ageDays = Math.max(0, (nowMs - new Date(p.purchasedAt).getTime()) / 86_400_000);
    const w = recencyWeight(ageDays, halfLife);
    if (p.purchasedAt > latestObservedAt) latestObservedAt = p.purchasedAt;
    weightedPos += w * 1.0;
    positiveCount += 1;
    purchaseCount += 1;
  }

  const totalCount = positiveCount + negativeCount;
  if (totalCount === 0) {
    return {
      itemName,
      normalizedName: normItem,
      storeName: store.name,
      probability: 0.45, // Conservative neutral prior — never favors unknown stores
      label: 'Unknown',
      confidence: 'none',
      positiveCount: 0,
      negativeCount: 0,
      purchaseCount: 0,
      isOutdated: false,
    };
  }

  // Laplace / Beta(1.0, 1.1) smoothing so sparse stores start slightly conservative
  const priorAlpha = 1.0;
  const priorBeta = 1.1;
  // Small store-specific purchase-frequency boost when user shops here often & bought item repeatedly
  const storeFreqBoost =
    options.storeTripCount && options.storeTripCount >= 3 && purchaseCount >= 2 ? 0.15 : 0;

  const smoothed =
    (weightedPos + priorAlpha + storeFreqBoost) /
    (weightedPos + weightedNeg + priorAlpha + priorBeta + storeFreqBoost);
  const probability = Math.max(0, Math.min(1, smoothed));

  const latestAgeDays = latestObservedAt
    ? Math.max(0, (nowMs - new Date(latestObservedAt).getTime()) / 86_400_000)
    : STALE_OBS_DAYS + 1;
  const isOutdated = latestAgeDays > STALE_OBS_DAYS;

  const effectiveWeight = weightedPos + weightedNeg;
  let confidence: AvailabilityConfidence = 'low';
  if (!isOutdated && totalCount >= 3 && effectiveWeight >= 1.5) {
    confidence = 'high';
  } else if (!isOutdated && totalCount >= 2) {
    confidence = 'medium';
  }

  let label: AvailabilityLabel;
  if (recentNegative && weightedNeg >= weightedPos * 0.75) {
    label = 'Recently reported unavailable';
  } else if (probability < 0.4) {
    label = 'Recently reported unavailable';
  } else if (!isOutdated && positiveCount >= 2 && probability >= 0.65) {
    label = 'Frequently found here';
  } else if (purchaseCount >= 1 && probability >= 0.5 && !isOutdated) {
    label = 'Previously purchased here';
  } else {
    label = 'Limited information';
  }

  return {
    itemName,
    normalizedName: normItem,
    storeName: store.name,
    probability,
    label,
    confidence,
    positiveCount,
    negativeCount,
    purchaseCount,
    latestObservedAt: latestObservedAt || undefined,
    isOutdated,
  };
}

export interface SuggestedTripSubstitution {
  forItem: string;
  replacement: string;
  reason: string;
}

export interface StoreTripRecommendation {
  store: SavedStore;
  /** Final weighted score in [0, 1]. */
  score: number;
  components: {
    availability: number;
    price: number;
    distance: number;
    preference: number;
    substitution: number;
  };
  historicallyAvailableItems: string[];
  uncertainAvailabilityItems: string[];
  estimatedBasketCents?: number;
  priceCurrency?: ReceiptCurrency;
  priceCoveragePct: number;
  suggestedSubstitutions: SuggestedTripSubstitution[];
  reason: string;
}

export interface ShoppingTripRecommendationResult {
  recommendedStore: StoreTripRecommendation | null;
  alternativeStores: StoreTripRecommendation[];
  allStores: StoreTripRecommendation[];
  disclaimer: string;
}

export interface RecommendStoresOptions {
  savedStores: SavedStore[];
  observations?: AvailabilityObservation[];
  purchases?: Purchase[];
  priceHistory?: PriceHistoryEntry[];
  shoppingTrips?: ShoppingTrip[];
  storePrefs?: StorePreferences;
  storeDistancesMiles?: Record<string, number>;
  mealPlans?: MealPlan[];
  dietary?: DietaryPrefs;
  substitutionFeedback?: SubstitutionFeedback[];
  weights?: Partial<TripRecommendationWeights>;
  now?: Date;
}

/**
 * Deterministic 5-factor store recommendation engine for the current shopping list:
 *   40% estimated item availability
 *   25% historical price competitiveness
 *   15% distance
 *   15% user store preference
 *    5% substitution quality
 */
export function recommendStoresForShoppingList(
  shoppingList: ShoppingListItem[],
  options: RecommendStoresOptions,
): ShoppingTripRecommendationResult {
  const activeItems = shoppingList.filter((i) => !i.checked);
  const stores = options.savedStores ?? [];

  if (stores.length === 0 || activeItems.length === 0) {
    return {
      recommendedStore: null,
      alternativeStores: [],
      allStores: [],
      disclaimer: AVAILABILITY_DISCLAIMER,
    };
  }

  const rawW: TripRecommendationWeights = {
    ...DEFAULT_TRIP_WEIGHTS,
    ...(options.weights ?? {}),
  };
  const wSum =
    rawW.availability + rawW.price + rawW.distance + rawW.preference + rawW.substitution;
  const w: TripRecommendationWeights =
    wSum > 0
      ? {
          availability: rawW.availability / wSum,
          price: rawW.price / wSum,
          distance: rawW.distance / wSum,
          preference: rawW.preference / wSum,
          substitution: rawW.substitution / wSum,
        }
      : DEFAULT_TRIP_WEIGHTS;

  const observations = options.observations ?? [];
  const purchases = options.purchases ?? [];
  const priceHistory = options.priceHistory ?? [];
  const trips = options.shoppingTrips ?? [];
  const distances = options.storeDistancesMiles ?? {};
  const maxDistMiles = options.storePrefs?.maxDistanceMiles ?? 10;

  // 1. Existing store preference rankings (normalized [0, 1])
  const prefRanked = rankStores(stores, trips, {
    prefs: options.storePrefs,
    now: options.now,
  });
  const prefByStoreId = new Map(prefRanked.map((r) => [r.store.id, r]));

  // 2. Existing historical price comparison across stores
  const priceCmp = compareShoppingListAcrossStores(activeItems, priceHistory, {
    savedStores: stores,
    primaryStoreId: options.storePrefs?.primaryStoreId,
    now: options.now,
  });
  const priceByStoreId = new Map(
    priceCmp.stores.filter((s) => s.storeId).map((s) => [s.storeId!, s]),
  );
  // Name fallback only for price estimates that have no explicit storeId (prevents same-name branch leakage)
  const priceByUnscopedName = new Map(
    priceCmp.stores
      .filter((s) => !s.storeId)
      .map((s) => [normalizeStoreText(s.storeName), s]),
  );

  // Per-item lowest observed unit price across all stores so missing expensive items never reward a costlier store
  const minPriceByItem = new Map<string, number>();
  for (const s of priceCmp.stores) {
    for (const [key, est] of Object.entries(s.itemEstimates)) {
      if (est.weightedUnitCents <= 0) continue;
      const prev = minPriceByItem.get(key);
      if (prev === undefined || est.weightedUnitCents < prev) {
        minPriceByItem.set(key, est.weightedUnitCents);
      }
    }
  }

  const tripCountByStore = new Map<string, number>();
  for (const t of trips) {
    if (t.storeId) tripCountByStore.set(t.storeId, (tripCountByStore.get(t.storeId) ?? 0) + 1);
  }

  const recommendations: StoreTripRecommendation[] = stores.map((store) => {
    // ── Factor 1: Availability (40%) ──
    const historicallyAvailableItems: string[] = [];
    const uncertainAvailabilityItems: string[] = [];
    let availProbSum = 0;

    for (const item of activeItems) {
      const est = estimateItemAvailabilityAtStore(item.name, store, observations, purchases, {
        now: options.now,
        storeTripCount: tripCountByStore.get(store.id) ?? 0,
      });
      availProbSum += est.probability;
      if (
        est.label === 'Frequently found here' ||
        est.label === 'Previously purchased here'
      ) {
        historicallyAvailableItems.push(item.name);
      } else {
        uncertainAvailabilityItems.push(item.name);
      }
    }
    const availabilityScore = availProbSum / activeItems.length;

    // ── Factor 2: Historical Price Competitiveness (25%) ──
    const priceEst =
      priceByStoreId.get(store.id) ?? priceByUnscopedName.get(normalizeStoreText(store.name));
    let priceScore = 0.5; // Neutral when price history is missing
    if (priceEst && priceEst.pricedItemCount > 0) {
      // Compare each priced item strictly against the lowest price observed for THAT SAME item
      let relSum = 0;
      let relCount = 0;
      for (const [key, est] of Object.entries(priceEst.itemEstimates)) {
        if (est.weightedUnitCents <= 0) continue;
        const best = minPriceByItem.get(key);
        if (!best || best <= 0) continue;
        // Ratio in (0, 1]: 1.0 when tied for cheapest on this item, lower when costlier
        relSum += Math.min(1, best / est.weightedUnitCents);
        relCount += 1;
      }
      const rawPriceScore = relCount > 0 ? relSum / relCount : 0.5;
      // Shrink toward neutral 0.5 when coverage is sparse so incomplete data isn't unfairly favored
      const covRatio = priceEst.coveragePct / 100;
      priceScore = 0.5 * (1 - covRatio) + rawPriceScore * covRatio;
    }

    // ── Factor 3: Distance (15%) ──
    const dist = distances[store.id];
    const distanceScore =
      dist !== undefined ? Math.max(0, Math.min(1, 1 - dist / Math.max(1, maxDistMiles))) : 0.5;

    // ── Factor 4: User Store Preference (15%) ──
    const prefEntry = prefByStoreId.get(store.id);
    let preferenceScore = prefEntry
      ? Math.max(0, Math.min(1, prefEntry.breakdown.learnedScore))
      : 0.25;
    if (options.storePrefs?.primaryStoreId === store.id) preferenceScore = 1;
    else if (store.favorite) preferenceScore = Math.max(preferenceScore, 0.85);

    // ── Factor 5: Substitution Quality (5%) ──
    const suggestedSubstitutions: SuggestedTripSubstitution[] = [];
    let coveredUncertain = 0;
    for (const itemName of uncertainAvailabilityItems) {
      const listItem = activeItems.find((i) => i.name === itemName);
      if (!listItem) continue;
      const alts = findSubstitutionsForItem(listItem, {
        priceHistory,
        purchases,
        mealPlans: options.mealPlans,
        dietary: options.dietary,
        feedback: options.substitutionFeedback,
      });
      const best = alts.find((a) => !a.contextWarning);
      if (best) {
        coveredUncertain += 1;
        if (suggestedSubstitutions.length < 3) {
          suggestedSubstitutions.push({
            forItem: itemName,
            replacement: best.replacementName,
            reason: best.reason,
          });
        }
      }
    }
    const substitutionScore =
      uncertainAvailabilityItems.length === 0
        ? 1
        : coveredUncertain / uncertainAvailabilityItems.length;

    const score =
      w.availability * availabilityScore +
      w.price * priceScore +
      w.distance * distanceScore +
      w.preference * preferenceScore +
      w.substitution * substitutionScore;

    // Truthful explanation
    const reasons: string[] = [];
    if (historicallyAvailableItems.length > 0) {
      reasons.push(
        `${historicallyAvailableItems.length}/${activeItems.length} items historically found here`,
      );
    } else {
      reasons.push('Limited item availability history so far');
    }
    if (options.storePrefs?.primaryStoreId === store.id) {
      reasons.push('your primary store');
    } else if (store.favorite) {
      reasons.push('saved favorite');
    }
    if (priceEst && priceEst.coveragePct >= 50 && priceScore >= 0.7) {
      reasons.push('competitive historical prices');
    }
    if (dist !== undefined) {
      reasons.push(`${dist.toFixed(1)} mi away`);
    }

    return {
      store,
      score: Math.round(score * 1000) / 1000,
      components: {
        availability: Math.round(availabilityScore * 1000) / 1000,
        price: Math.round(priceScore * 1000) / 1000,
        distance: Math.round(distanceScore * 1000) / 1000,
        preference: Math.round(preferenceScore * 1000) / 1000,
        substitution: Math.round(substitutionScore * 1000) / 1000,
      },
      historicallyAvailableItems,
      uncertainAvailabilityItems,
      estimatedBasketCents: priceEst?.estimatedKnownCents,
      priceCurrency: priceEst?.currency,
      priceCoveragePct: priceEst?.coveragePct ?? 0,
      suggestedSubstitutions,
      reason: reasons.join(' · '),
    };
  });

  recommendations.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.store.name.localeCompare(b.store.name);
  });

  return {
    recommendedStore: recommendations[0] ?? null,
    alternativeStores: recommendations.slice(1, 4),
    allStores: recommendations,
    disclaimer: AVAILABILITY_DISCLAIMER,
  };
}
