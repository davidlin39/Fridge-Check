/**
 * Pure TypeScript personalized grocery store preference learning algorithm.
 *
 * Runs 100% locally with zero paid APIs or external AI requests:
 * - Score weights: 50% historical shopping frequency, 30% recent shopping
 *   frequency (configurable exponential decay), 20% proximity.
 * - All components normalized strictly between 0 and 1.
 * - Missing location data is NEVER treated as evidence that a store is
 *   undesirable (remaining weights are re-normalized when proximity is absent).
 * - Explicit user preferences (primary store, favorite stores) override learned
 *   rankings.
 * - Deduplicates duplicate transactions by `batchId` and enforces optional
 *   `userId` isolation.
 * - Generates truthful explanations based strictly on observed history/distance.
 */

import {
  formatDistanceMiles,
  haversineMiles,
  normalizeStoreText,
} from '@/domain/stores';
import type {
  Coordinates,
  Purchase,
  SavedStore,
  ShoppingTrip,
  ShoppingTripItem,
  StoreDistanceMiles,
  StorePreferences,
} from '@/domain/types';

export const STORE_PREFERENCE_WEIGHTS = {
  historical: 0.5,
  recent: 0.3,
  proximity: 0.2,
} as const;

export const DEFAULT_DECAY_HALF_LIFE_DAYS = 14;
export const DEFAULT_MAX_DISTANCE_MILES: StoreDistanceMiles = 10;

export const DEFAULT_STORE_PREFS: StorePreferences = {
  personalizationEnabled: true,
  maxDistanceMiles: DEFAULT_MAX_DISTANCE_MILES,
  optimizationStrategy: 'balanced',
};

export interface StoreScoreCandidate {
  id: string;
  name: string;
  latitude?: number;
  longitude?: number;
  distanceMiles?: number | null;
  favorite?: boolean;
  selected?: boolean;
}

export interface StoreScoreBreakdown {
  historicalFrequency: number;
  recentFrequency: number;
  proximity: number | null;
  learnedScore: number;
  totalVisits: number;
  monthlyVisits: number;
  distanceMiles: number | null;
  isPrimary: boolean;
  isFavorite: boolean;
  explanations: string[];
}

export interface RankedStore<T extends StoreScoreCandidate = StoreScoreCandidate> {
  store: T;
  breakdown: StoreScoreBreakdown;
}

export interface RankStoresOptions {
  /** Reference timestamp for recency decay and "this month" counts. */
  now?: Date;
  /** User's current foreground coordinates, if granted. */
  origin?: Coordinates | null;
  /** Half-life in days for exponential recency decay (default 14 days). */
  halfLifeDays?: number;
  /** Explicit store preferences (primary store, personalization toggle, max distance). */
  prefs?: Partial<StorePreferences>;
  /** When set, only shopping trips belonging to this userId (or unscoped local trips) are used. */
  userId?: string;
}

const MS_PER_DAY = 86_400_000;
const MONTH_WINDOW_DAYS = 30;

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

/**
 * Exponential decay weight in [0, 1] for a trip `ageDays` old.
 * `ageDays = 0` -> 1.0, `ageDays = halfLifeDays` -> 0.5.
 */
export function exponentialDecayWeight(
  ageDays: number,
  halfLifeDays: number = DEFAULT_DECAY_HALF_LIFE_DAYS,
): number {
  if (!Number.isFinite(ageDays) || !Number.isFinite(halfLifeDays) || halfLifeDays <= 0) {
    return 0;
  }
  const clampedAge = Math.max(0, ageDays);
  return Math.exp((-Math.LN2 * clampedAge) / halfLifeDays);
}

/**
 * Filters trips to the requested user (if `userId` is specified) and
 * deduplicates duplicate transactions sharing the same `batchId` or `id`.
 */
export function dedupeShoppingTrips(
  trips: ShoppingTrip[],
  userId?: string,
): ShoppingTrip[] {
  const seenBatch = new Set<string>();
  const seenId = new Set<string>();
  const out: ShoppingTrip[] = [];

  for (const trip of trips) {
    if (userId !== undefined && trip.userId !== undefined && trip.userId !== userId) {
      continue;
    }
    const batchKey = trip.batchId?.trim();
    if (batchKey && seenBatch.has(batchKey)) continue;
    if (seenId.has(trip.id)) continue;
    if (batchKey) seenBatch.add(batchKey);
    seenId.add(trip.id);
    out.push(trip);
  }
  return out;
}

/** Matches a shopping trip to a candidate store by storeId (strict when both IDs exist) or normalized name. */
function tripMatchesStore(trip: ShoppingTrip, store: StoreScoreCandidate): boolean {
  if (trip.storeId && store.id) {
    return trip.storeId === store.id;
  }
  const a = normalizeStoreText(trip.storeName);
  const b = normalizeStoreText(store.name);
  return Boolean(a && b && a === b);
}

/**
 * Reconstructs synthetic ShoppingTrip records from `Purchase[]` rows that carry
 * a `storeId` when no explicit ShoppingTrip exists for their `batchId`.
 */
export function tripsFromPurchases(
  purchases: Purchase[],
  stores: SavedStore[],
  existingTrips: ShoppingTrip[],
): ShoppingTrip[] {
  const existingBatches = new Set(existingTrips.map((t) => t.batchId));
  const storeById = new Map(stores.map((s) => [s.id, s]));
  const byBatch = new Map<string, Purchase[]>();

  for (const p of purchases) {
    if (!p.storeId || !p.batchId || existingBatches.has(p.batchId)) continue;
    const list = byBatch.get(p.batchId) ?? [];
    list.push(p);
    byBatch.set(p.batchId, list);
  }

  const derived: ShoppingTrip[] = [];
  for (const [batchId, group] of byBatch) {
    const storeId = group[0].storeId;
    const store = storeId ? storeById.get(storeId) : undefined;
    derived.push({
      id: `derived:${batchId}`,
      batchId,
      storeId,
      storeName: store?.name ?? 'Grocery Store',
      shoppedAt: group[0].purchasedAt,
      items: group.map((p) => ({
        name: p.name,
        category: p.category,
        quantity: p.quantity,
      })),
      itemCount: group.reduce((sum, p) => sum + Math.max(1, p.quantity), 0),
    });
  }
  return derived;
}

/** Builds a new ShoppingTrip record from checkout items and optional store/spend. */
export function buildShoppingTrip(params: {
  id: string;
  userId?: string;
  batchId: string;
  storeId?: string;
  storeName: string;
  items: ShoppingTripItem[];
  totalSpend?: number;
  shoppedAt?: string;
}): ShoppingTrip {
  const cleanSpend =
    params.totalSpend !== undefined && Number.isFinite(params.totalSpend) && params.totalSpend >= 0
      ? Math.round(params.totalSpend * 100) / 100
      : undefined;
  const itemCount = params.items.reduce(
    (sum, it) => sum + (Number.isFinite(it.quantity) && it.quantity > 0 ? it.quantity : 1),
    0,
  );
  return {
    id: params.id,
    userId: params.userId,
    batchId: params.batchId,
    storeId: params.storeId,
    storeName: params.storeName.trim() || 'Grocery Store',
    shoppedAt: params.shoppedAt ?? new Date().toISOString(),
    items: params.items,
    itemCount: Math.round(itemCount),
    totalSpend: cleanSpend,
  };
}

function resolveDistanceMiles(
  store: StoreScoreCandidate,
  origin?: Coordinates | null,
): number | null {
  if (store.distanceMiles !== undefined && store.distanceMiles !== null && Number.isFinite(store.distanceMiles)) {
    return Math.max(0, store.distanceMiles);
  }
  if (
    origin &&
    store.latitude !== undefined &&
    store.longitude !== undefined &&
    Number.isFinite(store.latitude) &&
    Number.isFinite(store.longitude)
  ) {
    const d = haversineMiles(origin, { latitude: store.latitude, longitude: store.longitude });
    return Number.isFinite(d) ? Math.max(0, d) : null;
  }
  return null;
}

/**
 * Generates truthful, human-readable explanations based strictly on observed
 * shopping history, explicit preferences, and known proximity. Never fabricates
 * historical visits.
 */
export function buildStoreExplanations(params: {
  totalVisits: number;
  monthlyVisits: number;
  isMostFrequent: boolean;
  distanceMiles: number | null;
  isPrimary: boolean;
  isFavorite: boolean;
  personalizationEnabled: boolean;
}): string[] {
  const lines: string[] = [];
  const {
    totalVisits,
    monthlyVisits,
    isMostFrequent,
    distanceMiles,
    isPrimary,
    isFavorite,
    personalizationEnabled,
  } = params;

  if (personalizationEnabled && monthlyVisits > 0) {
    lines.push(
      monthlyVisits === 1
        ? 'You shopped here 1 time this month.'
        : `You shopped here ${monthlyVisits} times this month.`,
    );
  }

  if (personalizationEnabled && isMostFrequent && totalVisits >= 2) {
    lines.push('This is your most frequently visited store.');
  }

  if ((isPrimary || isFavorite) && distanceMiles !== null) {
    const dist = formatDistanceMiles(distanceMiles);
    if (dist) {
      const label = dist.replace(/ mi$/, ' miles');
      lines.push(`Your preferred grocery store is ${label} away.`);
    }
  } else if (isPrimary) {
    lines.push('Your primary grocery store.');
  } else if (isFavorite) {
    lines.push('Saved as a favorite store.');
  }

  return lines;
}

/**
 * Ranks grocery stores using:
 *   50% historical shopping frequency
 *   30% recent shopping frequency (exponential decay)
 *   20% proximity (omitted and remaining weights re-normalized if location is unknown)
 *
 * Explicit preferences (`primaryStoreId`, `favorite`) always override learned
 * rankings. When `personalizationEnabled` is false, learned visit weights are
 * zeroed so ranking relies only on explicit preferences + proximity/name.
 */
export function rankStores<T extends StoreScoreCandidate>(
  stores: T[],
  trips: ShoppingTrip[],
  options: RankStoresOptions = {},
): RankedStore<T>[] {
  const nowMs = (options.now ?? new Date()).getTime();
  const halfLifeDays = options.halfLifeDays ?? DEFAULT_DECAY_HALF_LIFE_DAYS;
  const prefs: StorePreferences = {
    ...DEFAULT_STORE_PREFS,
    ...options.prefs,
  };
  const validTrips = prefs.personalizationEnabled
    ? dedupeShoppingTrips(trips, options.userId)
    : [];

  // 1. Collect raw per-store stats.
  const rawStats = stores.map((store) => {
    let totalVisits = 0;
    let monthlyVisits = 0;
    let recentWeight = 0;

    for (const trip of validTrips) {
      if (!tripMatchesStore(trip, store)) continue;
      const tripMs = Date.parse(trip.shoppedAt);
      if (!Number.isFinite(tripMs)) continue;
      const ageDays = Math.max(0, (nowMs - tripMs) / MS_PER_DAY);
      totalVisits += 1;
      if (ageDays <= MONTH_WINDOW_DAYS) {
        monthlyVisits += 1;
      }
      recentWeight += exponentialDecayWeight(ageDays, halfLifeDays);
    }

    const distanceMiles = resolveDistanceMiles(store, options.origin);
    return { store, totalVisits, monthlyVisits, recentWeight, distanceMiles };
  });

  const maxTotalVisits = rawStats.reduce((m, s) => Math.max(m, s.totalVisits), 0);
  const maxRecentWeight = rawStats.reduce((m, s) => Math.max(m, s.recentWeight), 0);

  // 2. Normalize every component to [0, 1] and compute final score.
  const ranked: RankedStore<T>[] = rawStats.map((s) => {
    const historicalFrequency =
      maxTotalVisits > 0 ? clamp01(s.totalVisits / maxTotalVisits) : 0;
    const recentFrequency =
      maxRecentWeight > 0 ? clamp01(s.recentWeight / maxRecentWeight) : 0;

    const proximity =
      s.distanceMiles !== null
        ? clamp01(1 - s.distanceMiles / prefs.maxDistanceMiles)
        : null;

    let learnedScore = 0;
    if (prefs.personalizationEnabled) {
      if (proximity !== null) {
        learnedScore = clamp01(
          STORE_PREFERENCE_WEIGHTS.historical * historicalFrequency +
            STORE_PREFERENCE_WEIGHTS.recent * recentFrequency +
            STORE_PREFERENCE_WEIGHTS.proximity * proximity,
        );
      } else {
        // Missing location info must NOT penalize a store: re-normalize the
        // remaining historical (50%) + recent (30%) weights over their 80% sum.
        const historyWeightSum =
          STORE_PREFERENCE_WEIGHTS.historical + STORE_PREFERENCE_WEIGHTS.recent;
        learnedScore = clamp01(
          (STORE_PREFERENCE_WEIGHTS.historical / historyWeightSum) * historicalFrequency +
            (STORE_PREFERENCE_WEIGHTS.recent / historyWeightSum) * recentFrequency,
        );
      }
    } else {
      // Personalization disabled: score reflects only proximity (neutral 0 if unknown).
      learnedScore = proximity ?? 0;
    }

    const isPrimary = Boolean(prefs.primaryStoreId && prefs.primaryStoreId === s.store.id);
    const isFavorite = Boolean(s.store.favorite);
    const isMostFrequent = maxTotalVisits >= 2 && s.totalVisits === maxTotalVisits;

    const explanations = buildStoreExplanations({
      totalVisits: s.totalVisits,
      monthlyVisits: s.monthlyVisits,
      isMostFrequent,
      distanceMiles: s.distanceMiles,
      isPrimary,
      isFavorite,
      personalizationEnabled: prefs.personalizationEnabled,
    });

    return {
      store: s.store,
      breakdown: {
        historicalFrequency,
        recentFrequency,
        proximity,
        learnedScore,
        totalVisits: s.totalVisits,
        monthlyVisits: s.monthlyVisits,
        distanceMiles: s.distanceMiles,
        isPrimary,
        isFavorite,
        explanations,
      },
    };
  });

  // 3. Explicit preferences override learned rankings:
  //    Primary store -> Favorite stores -> Learned score desc -> Distance asc -> Name asc.
  return ranked.sort((a, b) => {
    if (a.breakdown.isPrimary !== b.breakdown.isPrimary) {
      return a.breakdown.isPrimary ? -1 : 1;
    }
    if (a.breakdown.isFavorite !== b.breakdown.isFavorite) {
      return a.breakdown.isFavorite ? -1 : 1;
    }
    if (Math.abs(b.breakdown.learnedScore - a.breakdown.learnedScore) > 1e-9) {
      return b.breakdown.learnedScore - a.breakdown.learnedScore;
    }
    if (a.breakdown.distanceMiles !== null && b.breakdown.distanceMiles !== null) {
      return a.breakdown.distanceMiles - b.breakdown.distanceMiles;
    }
    return a.store.name.localeCompare(b.store.name);
  });
}
