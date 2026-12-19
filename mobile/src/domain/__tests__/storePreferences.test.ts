import { describe, expect, it } from 'vitest';

import {
  buildShoppingTrip,
  dedupeShoppingTrips,
  exponentialDecayWeight,
  rankStores,
  STORE_PREFERENCE_WEIGHTS,
  tripsFromPurchases,
} from '@/domain/storePreferences';
import type { Coordinates, Purchase, SavedStore, ShoppingTrip } from '@/domain/types';

const NOW = new Date('2026-12-18T12:00:00.000Z');
const ORIGIN: Coordinates = { latitude: 42.4534, longitude: -76.4735 };

function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * 86_400_000).toISOString();
}

function makeStore(overrides: Partial<SavedStore> & { id: string; name: string }): SavedStore {
  return {
    provider: 'manual',
    favorite: false,
    selected: false,
    createdAt: daysAgo(60),
    updatedAt: daysAgo(60),
    ...overrides,
  };
}

function makeTrip(
  overrides: Partial<ShoppingTrip> & { id: string; batchId: string; storeId: string; storeName: string },
): ShoppingTrip {
  return {
    shoppedAt: daysAgo(1),
    items: [{ name: 'Milk', category: 'dairy', quantity: 1 }],
    itemCount: 1,
    ...overrides,
  };
}

describe('exponentialDecayWeight', () => {
  it('returns 1.0 at age 0 and 0.5 at half-life', () => {
    expect(exponentialDecayWeight(0, 14)).toBeCloseTo(1, 6);
    expect(exponentialDecayWeight(14, 14)).toBeCloseTo(0.5, 6);
    expect(exponentialDecayWeight(28, 14)).toBeCloseTo(0.25, 6);
  });

  it('gives strictly higher weight to more recent trips', () => {
    expect(exponentialDecayWeight(2, 14)).toBeGreaterThan(exponentialDecayWeight(20, 14));
  });
});

describe('rankStores — new users', () => {
  it('never fabricates historical activity or explanations for new users with 0 trips', () => {
    const stores = [
      makeStore({ id: 's1', name: "Trader Joe's" }),
      makeStore({ id: 's2', name: 'Wegmans' }),
    ];

    const ranked = rankStores(stores, [], { now: NOW });
    expect(ranked).toHaveLength(2);
    for (const r of ranked) {
      expect(r.breakdown.totalVisits).toBe(0);
      expect(r.breakdown.monthlyVisits).toBe(0);
      expect(r.breakdown.historicalFrequency).toBe(0);
      expect(r.breakdown.recentFrequency).toBe(0);
      expect(r.breakdown.learnedScore).toBe(0);
      expect(r.breakdown.explanations).toEqual([]);
    }
  });
});

describe('rankStores — repeat users & exact 50/30/20 weights', () => {
  it('computes normalized 0..1 components and exact 50/30/20 weighted scores', () => {
    // 1 mile north (~0.01448 deg lat) vs 5 miles north (~0.0724 deg lat)
    const nearStore = makeStore({
      id: 'near',
      name: 'GreenStar',
      latitude: ORIGIN.latitude + 1 / 69.05,
      longitude: ORIGIN.longitude,
    });
    const farStore = makeStore({
      id: 'far',
      name: 'Wegmans',
      latitude: ORIGIN.latitude + 5 / 69.05,
      longitude: ORIGIN.longitude,
    });

    const trips: ShoppingTrip[] = [
      // 8 trips this month at Wegmans
      ...Array.from({ length: 8 }, (_, i) =>
        makeTrip({
          id: `w-${i}`,
          batchId: `bw-${i}`,
          storeId: 'far',
          storeName: 'Wegmans',
          shoppedAt: daysAgo(i + 1),
        }),
      ),
      // 2 trips at GreenStar
      makeTrip({ id: 'g-1', batchId: 'bg-1', storeId: 'near', storeName: 'GreenStar', shoppedAt: daysAgo(5) }),
      makeTrip({ id: 'g-2', batchId: 'bg-2', storeId: 'near', storeName: 'GreenStar', shoppedAt: daysAgo(15) }),
    ];

    const ranked = rankStores([nearStore, farStore], trips, {
      now: NOW,
      origin: ORIGIN,
      prefs: { maxDistanceMiles: 10, personalizationEnabled: true },
    });

    expect(ranked[0].store.id).toBe('far');
    const top = ranked[0].breakdown;
    expect(top.historicalFrequency).toBe(1);
    expect(top.recentFrequency).toBe(1);
    expect(top.proximity).toBeGreaterThanOrEqual(0);
    expect(top.proximity).toBeLessThanOrEqual(1);
    expect(top.learnedScore).toBeCloseTo(
      STORE_PREFERENCE_WEIGHTS.historical * top.historicalFrequency +
        STORE_PREFERENCE_WEIGHTS.recent * top.recentFrequency +
        STORE_PREFERENCE_WEIGHTS.proximity * top.proximity!,
      6,
    );
    expect(top.explanations).toContain('You shopped here 8 times this month.');
    expect(top.explanations).toContain('This is your most frequently visited store.');
  });
});

describe('rankStores — recent shopping patterns', () => {
  it('ranks a recently visited store above a store with equal total visits from months ago', () => {
    const oldStore = makeStore({ id: 'old', name: 'Old Mart' });
    const recentStore = makeStore({ id: 'recent', name: 'Fresh Market' });

    const trips: ShoppingTrip[] = [
      makeTrip({ id: 'o1', batchId: 'bo1', storeId: 'old', storeName: 'Old Mart', shoppedAt: daysAgo(90) }),
      makeTrip({ id: 'o2', batchId: 'bo2', storeId: 'old', storeName: 'Old Mart', shoppedAt: daysAgo(120) }),
      makeTrip({ id: 'r1', batchId: 'br1', storeId: 'recent', storeName: 'Fresh Market', shoppedAt: daysAgo(1) }),
      makeTrip({ id: 'r2', batchId: 'br2', storeId: 'recent', storeName: 'Fresh Market', shoppedAt: daysAgo(3) }),
    ];

    const ranked = rankStores([oldStore, recentStore], trips, {
      now: NOW,
      halfLifeDays: 14,
    });

    expect(ranked[0].store.id).toBe('recent');
    expect(ranked[0].breakdown.recentFrequency).toBe(1);
    expect(ranked[1].breakdown.recentFrequency).toBeLessThan(0.05);
    expect(ranked[0].breakdown.learnedScore).toBeGreaterThan(ranked[1].breakdown.learnedScore);
  });
});

describe('rankStores — changed & explicit preferences', () => {
  it('explicit primary store and favorite stores override learned rankings', () => {
    const frequent = makeStore({ id: 'freq', name: 'Wegmans' });
    const fav = makeStore({ id: 'fav', name: "Trader Joe's", favorite: true });
    const primary = makeStore({
      id: 'prim',
      name: 'Aldi',
      latitude: ORIGIN.latitude + 1.2 / 69.05,
      longitude: ORIGIN.longitude,
    });

    const trips = Array.from({ length: 10 }, (_, i) =>
      makeTrip({
        id: `t-${i}`,
        batchId: `bt-${i}`,
        storeId: 'freq',
        storeName: 'Wegmans',
        shoppedAt: daysAgo(i + 1),
      }),
    );

    const ranked = rankStores([frequent, fav, primary], trips, {
      now: NOW,
      origin: ORIGIN,
      prefs: { primaryStoreId: 'prim', personalizationEnabled: true, maxDistanceMiles: 10 },
    });

    expect(ranked.map((r) => r.store.id)).toEqual(['prim', 'fav', 'freq']);
    expect(ranked[0].breakdown.explanations[0]).toMatch(
      /Your preferred grocery store is 1\.2 miles away\./,
    );
  });

  it('respects disabling personalization by suppressing learned trip weights and history explanations', () => {
    const a = makeStore({ id: 'a', name: 'Alpha Mart' });
    const b = makeStore({ id: 'b', name: 'Beta Mart' });
    const trips = Array.from({ length: 5 }, (_, i) =>
      makeTrip({ id: `b-${i}`, batchId: `bb-${i}`, storeId: 'b', storeName: 'Beta Mart', shoppedAt: daysAgo(1 + i) }),
    );

    const ranked = rankStores([a, b], trips, {
      now: NOW,
      prefs: { personalizationEnabled: false },
    });

    expect(ranked[0].store.id).toBe('a'); // alphabetical tie-break when personalization is off
    expect(ranked.every((r) => r.breakdown.explanations.length === 0)).toBe(true);
  });
});

describe('rankStores — missing location data', () => {
  it('does not penalize a store when location/coordinates are missing', () => {
    const noCoords = makeStore({ id: 'nc', name: 'Local Co-op' });
    const withCoords = makeStore({
      id: 'wc',
      name: 'Chain Market',
      latitude: ORIGIN.latitude + 2 / 69.05,
      longitude: ORIGIN.longitude,
    });

    // Both visited identically: 4 trips each on the exact same days.
    const trips: ShoppingTrip[] = [
      ...[1, 5, 10, 15].map((d) =>
        makeTrip({ id: `nc-${d}`, batchId: `bnc-${d}`, storeId: 'nc', storeName: 'Local Co-op', shoppedAt: daysAgo(d) }),
      ),
      ...[1, 5, 10, 15].map((d) =>
        makeTrip({ id: `wc-${d}`, batchId: `bwc-${d}`, storeId: 'wc', storeName: 'Chain Market', shoppedAt: daysAgo(d) }),
      ),
    ];

    const ranked = rankStores([withCoords, noCoords], trips, {
      now: NOW,
      origin: ORIGIN,
      prefs: { maxDistanceMiles: 10 },
    });

    const nc = ranked.find((r) => r.store.id === 'nc')!;
    const wc = ranked.find((r) => r.store.id === 'wc')!;

    // Missing location re-normalizes historical (50/80) + recent (30/80) = 1.0,
    // NOT 0.8 + 0.2*0 — so missing location is never treated as undesirable!
    expect(nc.breakdown.proximity).toBeNull();
    expect(nc.breakdown.learnedScore).toBeCloseTo(1.0, 6);
    expect(nc.breakdown.learnedScore).toBeGreaterThanOrEqual(wc.breakdown.learnedScore);
  });
});

describe('duplicate transactions & user isolation', () => {
  it('deduplicates duplicate transactions sharing the same batchId', () => {
    const store = makeStore({ id: 's1', name: 'Wegmans' });
    const duplicateTrips: ShoppingTrip[] = [
      makeTrip({ id: 't1', batchId: 'same-batch', storeId: 's1', storeName: 'Wegmans', shoppedAt: daysAgo(2) }),
      makeTrip({ id: 't2', batchId: 'same-batch', storeId: 's1', storeName: 'Wegmans', shoppedAt: daysAgo(2) }),
      makeTrip({ id: 't3', batchId: 'other-batch', storeId: 's1', storeName: 'Wegmans', shoppedAt: daysAgo(4) }),
    ];

    expect(dedupeShoppingTrips(duplicateTrips)).toHaveLength(2);
    const ranked = rankStores([store], duplicateTrips, { now: NOW });
    expect(ranked[0].breakdown.totalVisits).toBe(2);
    expect(ranked[0].breakdown.monthlyVisits).toBe(2);
  });

  it('isolates shopping trips strictly by userId', () => {
    const store = makeStore({ id: 's1', name: 'Aldi' });
    const trips: ShoppingTrip[] = [
      makeTrip({
        id: 'u1-1',
        userId: 'user-A',
        batchId: 'b-u1',
        storeId: 's1',
        storeName: 'Aldi',
        shoppedAt: daysAgo(1),
      }),
      makeTrip({
        id: 'u2-1',
        userId: 'user-B',
        batchId: 'b-u2',
        storeId: 's1',
        storeName: 'Aldi',
        shoppedAt: daysAgo(1),
      }),
      makeTrip({
        id: 'u2-2',
        userId: 'user-B',
        batchId: 'b-u3',
        storeId: 's1',
        storeName: 'Aldi',
        shoppedAt: daysAgo(2),
      }),
    ];

    const forUserA = rankStores([store], trips, { now: NOW, userId: 'user-A' });
    const forUserB = rankStores([store], trips, { now: NOW, userId: 'user-B' });

    expect(forUserA[0].breakdown.totalVisits).toBe(1);
    expect(forUserB[0].breakdown.totalVisits).toBe(2);
  });

  it('builds trips cleanly and derives trips from purchase_history rows', () => {
    const trip = buildShoppingTrip({
      id: 'tr-1',
      userId: 'user-A',
      batchId: 'batch-1',
      storeId: 's1',
      storeName: 'Aldi',
      items: [
        { name: 'Eggs', category: 'dairy', quantity: 2 },
        { name: 'Bread', category: 'bakery', quantity: 1 },
      ],
      totalSpend: 14.256,
      shoppedAt: daysAgo(1),
    });
    expect(trip.itemCount).toBe(3);
    expect(trip.totalSpend).toBe(14.26);

    const store = makeStore({ id: 's1', name: 'Aldi' });
    const purchases: Purchase[] = [
      { id: 'p1', name: 'Milk', category: 'dairy', quantity: 2, batchId: 'b-legacy', storeId: 's1', purchasedAt: daysAgo(3) },
      { id: 'p2', name: 'Apples', category: 'produce', quantity: 4, batchId: 'b-legacy', storeId: 's1', purchasedAt: daysAgo(3) },
    ];
    const derived = tripsFromPurchases(purchases, [store], [trip]);
    expect(derived).toHaveLength(1);
    expect(derived[0].storeName).toBe('Aldi');
    expect(derived[0].itemCount).toBe(6);
  });
});
