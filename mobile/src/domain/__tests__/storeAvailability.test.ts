import { describe, expect, it } from 'vitest';

import {
  DISABLED_GROCERY_PROVIDER,
  getGroceryProvider,
} from '@/services/groceryProvider';
import {
  AVAILABILITY_DISCLAIMER,
  DEFAULT_TRIP_WEIGHTS,
  estimateItemAvailabilityAtStore,
  recommendStoresForShoppingList,
} from '../storeAvailability';
import type {
  AvailabilityObservation,
  PriceHistoryEntry,
  SavedStore,
  ShoppingListItem,
} from '../types';

const NOW = new Date('2026-12-18T12:00:00.000Z');

function makeStore(id: string, name: string, favorite = false): SavedStore {
  return {
    id,
    name,
    provider: 'manual',
    favorite,
    selected: false,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };
}

function makeListItem(name: string): ShoppingListItem {
  return {
    id: `li-${name}`,
    name,
    category: 'other',
    quantity: 1,
    checked: false,
    source: 'manual',
    addedAt: '2026-12-18T00:00:00.000Z',
  };
}

function makeObs(
  storeId: string,
  storeName: string,
  itemName: string,
  status: AvailabilityObservation['status'],
  observedAt = '2026-12-15T12:00:00.000Z',
): AvailabilityObservation {
  return {
    id: `obs-${storeId}-${itemName}-${status}-${observedAt}`,
    storeId,
    storeName,
    itemName,
    normalizedName: itemName.toLowerCase(),
    status,
    observedAt,
  };
}

describe('smoothed item availability estimation', () => {
  it('returns Unknown for users with no history and never treats skipped/unpurchased as unavailable', () => {
    const store = makeStore('s1', "Trader Joe's");
    const empty = estimateItemAvailabilityAtStore('Milk', store, [], [], { now: NOW });
    expect(empty.label).toBe('Unknown');
    expect(empty.confidence).toBe('none');

    // Skipped + unknown should STILL produce Unknown (never unavailable!)
    const nonEvidence = [
      makeObs('s1', "Trader Joe's", 'Milk', 'skipped'),
      makeObs('s1', "Trader Joe's", 'Milk', 'unknown'),
    ];
    const skippedEst = estimateItemAvailabilityAtStore('Milk', store, nonEvidence, [], {
      now: NOW,
    });
    expect(skippedEst.label).toBe('Unknown');
    expect(skippedEst.negativeCount).toBe(0);

    // Available but not purchased is positive availability evidence
    const availOnly = [
      makeObs('s1', "Trader Joe's", 'Milk', 'available_not_purchased', '2026-12-15T12:00:00.000Z'),
      makeObs('s1', "Trader Joe's", 'Milk', 'available_not_purchased', '2026-12-16T12:00:00.000Z'),
    ];
    const availEst = estimateItemAvailabilityAtStore('Milk', store, availOnly, [], {
      now: NOW,
    });
    expect(availEst.label).toBe('Frequently found here');
    expect(availEst.positiveCount).toBe(2);
    expect(availEst.negativeCount).toBe(0);
  });

  it('produces Previously purchased here, Frequently found here, Limited information, and Recently reported unavailable', () => {
    const store = makeStore('s1', 'Whole Foods');

    const once = estimateItemAvailabilityAtStore(
      'Eggs',
      store,
      [makeObs('s1', 'Whole Foods', 'Eggs', 'purchased', '2026-12-16T12:00:00.000Z')],
      [],
      { now: NOW },
    );
    expect(once.label).toBe('Previously purchased here');

    const frequent = estimateItemAvailabilityAtStore(
      'Eggs',
      store,
      [
        makeObs('s1', 'Whole Foods', 'Eggs', 'purchased', '2026-12-10T12:00:00.000Z'),
        makeObs('s1', 'Whole Foods', 'Eggs', 'purchased', '2026-12-14T12:00:00.000Z'),
        makeObs('s1', 'Whole Foods', 'Eggs', 'purchased', '2026-12-17T12:00:00.000Z'),
      ],
      [],
      { now: NOW },
    );
    expect(frequent.label).toBe('Frequently found here');
    expect(frequent.confidence).toBe('high');

    // Outdated observation (> 90 days ago) reduces confidence -> Limited information
    const outdated = estimateItemAvailabilityAtStore(
      'Eggs',
      store,
      [makeObs('s1', 'Whole Foods', 'Eggs', 'purchased', '2026-05-01T12:00:00.000Z')],
      [],
      { now: NOW },
    );
    expect(outdated.isOutdated).toBe(true);
    expect(outdated.confidence).toBe('low');
    expect(outdated.label).toBe('Limited information');

    // Conflicting reports: older purchase overridden by recent out-of-stock
    const conflict = estimateItemAvailabilityAtStore(
      'Eggs',
      store,
      [
        makeObs('s1', 'Whole Foods', 'Eggs', 'purchased', '2026-08-01T12:00:00.000Z'),
        makeObs('s1', 'Whole Foods', 'Eggs', 'out_of_stock', '2026-12-17T12:00:00.000Z'),
      ],
      [],
      { now: NOW },
    );
    expect(conflict.label).toBe('Recently reported unavailable');
  });
});

describe('5-factor store trip recommendation engine', () => {
  it('uses 40/25/15/15/5 default weights, never favors incomplete data, and surfaces substitutions + alternatives', () => {
    expect(
      DEFAULT_TRIP_WEIGHTS.availability +
        DEFAULT_TRIP_WEIGHTS.price +
        DEFAULT_TRIP_WEIGHTS.distance +
        DEFAULT_TRIP_WEIGHTS.preference +
        DEFAULT_TRIP_WEIGHTS.substitution,
    ).toBeCloseTo(1, 5);

    const storeRich = makeStore('s1', "Trader Joe's", true);
    const storeSparse = makeStore('s2', 'Corner Mart', false);

    const list = [makeListItem('Milk'), makeListItem('Penne'), makeListItem('Spinach')];
    const observations: AvailabilityObservation[] = [
      // Rich store: Milk & Penne repeatedly found; Spinach uncertain
      makeObs('s1', "Trader Joe's", 'Milk', 'purchased', '2026-12-14T12:00:00.000Z'),
      makeObs('s1', "Trader Joe's", 'Milk', 'purchased', '2026-12-17T12:00:00.000Z'),
      makeObs('s1', "Trader Joe's", 'Penne', 'purchased', '2026-12-15T12:00:00.000Z'),
      // Sparse store: only 1 item ever observed, and missing prices for everything
      makeObs('s2', 'Corner Mart', 'Milk', 'purchased', '2026-12-15T12:00:00.000Z'),
    ];
    const priceHistory: PriceHistoryEntry[] = [
      {
        id: 'ph1',
        itemName: 'Milk',
        normalizedName: 'milk',
        category: 'dairy',
        unitPrice: 3.99,
        pricePaidCents: 399,
        quantity: 1,
        unit: 'item',
        currency: 'USD',
        storeId: 's1',
        storeName: "Trader Joe's",
        recordedAt: '2026-12-17T12:00:00.000Z',
      },
    ];

    const result = recommendStoresForShoppingList(list, {
      savedStores: [storeSparse, storeRich],
      observations,
      priceHistory,
      storeDistancesMiles: { s1: 2.0, s2: 2.0 },
      now: NOW,
    });

    expect(result.disclaimer).toBe(AVAILABILITY_DISCLAIMER);
    expect(result.recommendedStore?.store.id).toBe('s1');
    expect(result.recommendedStore?.historicallyAvailableItems).toEqual(['Milk', 'Penne']);
    expect(result.recommendedStore?.uncertainAvailabilityItems).toEqual(['Spinach']);
    expect(result.recommendedStore?.suggestedSubstitutions.length).toBeGreaterThan(0);
    expect(result.alternativeStores[0].store.id).toBe('s2');
  });

  it('handles missing prices and empty history gracefully without throwing', () => {
    const store = makeStore('s1', 'Local Grocer');
    const result = recommendStoresForShoppingList([makeListItem('Milk')], {
      savedStores: [store],
      now: NOW,
    });
    expect(result.recommendedStore?.store.id).toBe('s1');
    expect(result.recommendedStore?.priceCoveragePct).toBe(0);
    expect(result.recommendedStore?.components.price).toBe(0.5);
  });
});

describe('optional GroceryProvider interface', () => {
  it('is disabled by default and requires no API keys for normal functionality', async () => {
    const provider = getGroceryProvider();
    expect(provider).toBe(DISABLED_GROCERY_PROVIDER);
    expect(provider.isEnabled()).toBe(false);
    await expect(
      provider.lookupAvailability({ storeExternalId: '123', itemNames: ['Milk'] }),
    ).resolves.toEqual([]);
  });
});
