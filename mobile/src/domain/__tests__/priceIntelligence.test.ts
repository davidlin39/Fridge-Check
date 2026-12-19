import { describe, expect, it } from 'vitest';

import {
  compareNormalizedUnitPrices,
  compareShoppingListAcrossStores,
  computeSpendingInsights,
  effectivePaidCents,
  estimateIngredientPrice,
  formatMinorCurrency,
  normalizeUnitPrice,
  toMinorUnits,
} from '../priceIntelligence';
import type { PriceHistoryEntry, SavedStore, ShoppingListItem } from '../types';

const NOW = new Date('2026-12-18T12:00:00.000Z');

function makeEntry(overrides: Partial<PriceHistoryEntry> = {}): PriceHistoryEntry {
  return {
    id: 'p1',
    itemName: 'Organic Eggs',
    normalizedName: 'organic eggs',
    category: 'dairy',
    unitPrice: 4.99,
    pricePaidCents: 499,
    quantity: 1,
    unit: 'item',
    currency: 'USD',
    storeId: 's1',
    storeName: "Trader Joe's",
    recordedAt: '2026-12-15T12:00:00.000Z',
    ...overrides,
  };
}

function makeListItem(name: string, quantity = 1, checked = false): ShoppingListItem {
  return {
    id: `li-${name}`,
    name,
    category: 'other',
    quantity,
    checked,
    source: 'manual',
    addedAt: '2026-12-18T00:00:00.000Z',
  };
}

describe('integer minor currency math & discounts', () => {
  it('converts and formats integer minor units without floating-point drift', () => {
    expect(toMinorUnits(19.99)).toBe(1999);
    expect(toMinorUnits(0.1 + 0.2)).toBe(30);
    expect(formatMinorCurrency(499, 'USD')).toBe('$4.99');
    expect(formatMinorCurrency(1250, 'EUR')).toBe('€12.50');
    expect(formatMinorCurrency(305, 'GBP')).toBe('£3.05');
    expect(formatMinorCurrency(-150, 'CAD')).toBe('-CA$1.50');
  });

  it('subtracts discounts in integer cents and floors at zero', () => {
    const discounted = makeEntry({ pricePaidCents: 699, discountCents: 150 });
    expect(effectivePaidCents(discounted)).toBe(549);

    const overDiscounted = makeEntry({ pricePaidCents: 200, discountCents: 500 });
    expect(effectivePaidCents(overDiscounted)).toBe(0);
  });
});

describe('unit price normalization & incompatible units / unknown package sizes', () => {
  it('normalizes mass to cents per kg and cents per lb', () => {
    const chicken = makeEntry({
      itemName: 'Chicken Breast',
      pricePaidCents: 1000, // $10.00 for 2 lb -> $5.00/lb
      quantity: 1,
      packageSize: 2,
      unit: 'lb',
    });
    const norm = normalizeUnitPrice(chicken);
    expect(norm).not.toBeNull();
    expect(norm!.family).toBe('mass');
    expect(norm!.centsPerLb).toBe(500);
    expect(norm!.centsPerKg).toBe(1102); // $10 / 0.90718474 kg ≈ $11.02/kg
  });

  it('normalizes volume to cents per liter and count to per item / per dozen', () => {
    const milk = makeEntry({
      itemName: 'Milk',
      pricePaidCents: 380,
      quantity: 1,
      packageSize: 2,
      unit: 'l',
    });
    const normMilk = normalizeUnitPrice(milk);
    expect(normMilk!.family).toBe('volume');
    expect(normMilk!.centsPerLiter).toBe(190);

    const eggs = makeEntry({
      itemName: 'Eggs',
      pricePaidCents: 600,
      quantity: 1,
      packageSize: 1,
      unit: 'dozen',
    });
    const normEggs = normalizeUnitPrice(eggs);
    expect(normEggs!.family).toBe('count');
    expect(normEggs!.centsPerItem).toBe(50);
    expect(normEggs!.centsPerDozen).toBe(600);
  });

  it('NEVER assumes unknown package sizes for mass or volume items', () => {
    const unknownWeight = makeEntry({
      itemName: 'Apples',
      pricePaidCents: 499,
      unit: 'lb',
      packageSize: undefined,
    });
    expect(normalizeUnitPrice(unknownWeight)).toBeNull();

    const unknownVol = makeEntry({
      itemName: 'Olive Oil',
      pricePaidCents: 899,
      unit: 'l',
      packageSize: undefined,
    });
    expect(normalizeUnitPrice(unknownVol)).toBeNull();
  });

  it('NEVER compares incompatible measurement units (mass vs volume vs count)', () => {
    const byWeight = makeEntry({ packageSize: 1, unit: 'kg', pricePaidCents: 500 });
    const byVolume = makeEntry({ packageSize: 1, unit: 'l', pricePaidCents: 400 });
    const byCount = makeEntry({ quantity: 1, unit: 'item', pricePaidCents: 300 });

    const cmp1 = compareNormalizedUnitPrices(byWeight, byVolume);
    expect(cmp1.compatible).toBe(false);
    expect(cmp1.reason).toContain('Incompatible units');

    const cmp2 = compareNormalizedUnitPrices(byWeight, byCount);
    expect(cmp2.compatible).toBe(false);
  });

  it('NEVER compares prices across different currencies', () => {
    const usd = makeEntry({ currency: 'USD', pricePaidCents: 500, unit: 'item' });
    const eur = makeEntry({ currency: 'EUR', pricePaidCents: 450, unit: 'item' });
    const cmp = compareNormalizedUnitPrices(usd, eur);
    expect(cmp.compatible).toBe(false);
    expect(cmp.reason).toContain('USD');
    expect(cmp.reason).toContain('EUR');
  });
});

describe('recency weighting & outdated prices', () => {
  it('weights recent observations higher and flags outdated prices (>90d)', () => {
    const recent = makeEntry({
      id: 'r1',
      pricePaidCents: 600,
      recordedAt: '2026-12-17T12:00:00.000Z',
    });
    const old = makeEntry({
      id: 'r2',
      pricePaidCents: 300,
      recordedAt: '2026-06-01T12:00:00.000Z',
    });
    const est = estimateIngredientPrice([old, recent], { now: NOW });
    expect(est).not.toBeNull();
    expect(est!.latestUnitCents).toBe(600);
    expect(est!.weightedUnitCents).toBeGreaterThan(500);
    expect(est!.isOutdated).toBe(false);
    expect(est!.confidence).toBe('high');

    const staleOnly = estimateIngredientPrice([old], { now: NOW });
    expect(staleOnly!.isOutdated).toBe(true);
    expect(staleOnly!.confidence).toBe('low');
  });
});

describe('shopping list basket comparison, partial baskets & personalization strategies', () => {
  it('handles missing data gracefully and never treats missing prices as zero', () => {
    const empty = compareShoppingListAcrossStores([makeListItem('Milk')], [], { now: NOW });
    expect(empty.stores).toHaveLength(0);
    expect(empty.cheapestStore).toBeNull();
    expect(empty.disclaimer).toContain('not live store prices');

    // Store A has prices for 1 of 2 items; Store B has prices for both.
    const history: PriceHistoryEntry[] = [
      makeEntry({
        id: 'a1',
        itemName: 'Milk',
        normalizedName: 'milk',
        pricePaidCents: 400,
        storeId: 's1',
        storeName: 'Store A',
      }),
      makeEntry({
        id: 'b1',
        itemName: 'Milk',
        normalizedName: 'milk',
        pricePaidCents: 450,
        storeId: 's2',
        storeName: 'Store B',
      }),
      makeEntry({
        id: 'b2',
        itemName: 'Eggs',
        normalizedName: 'eggs',
        pricePaidCents: 500,
        storeId: 's2',
        storeName: 'Store B',
      }),
    ];
    const cmp = compareShoppingListAcrossStores(
      [makeListItem('Milk'), makeListItem('Eggs')],
      history,
      { now: NOW },
    );
    expect(cmp.isPartialComparison).toBe(true);
    // Overlap is ONLY Milk (1 item), so savings = 450 - 400 = 50 cents (NOT distorted by missing Eggs!)
    expect(cmp.comparedOverlapItemCount).toBe(1);
    expect(cmp.estimatedSavingsCents).toBe(50);

    const storeA = cmp.stores.find((s) => s.storeName === 'Store A')!;
    expect(storeA.coveragePct).toBe(50);
    expect(storeA.isCompleteBasket).toBe(false);
  });

  it('isolates multiple currencies during basket comparison', () => {
    const history: PriceHistoryEntry[] = [
      makeEntry({ id: 'u1', itemName: 'Milk', normalizedName: 'milk', pricePaidCents: 400, currency: 'USD', storeName: 'US Market' }),
      makeEntry({ id: 'e1', itemName: 'Milk', normalizedName: 'milk', pricePaidCents: 300, currency: 'EUR', storeName: 'Euro Mart' }),
    ];
    const usdCmp = compareShoppingListAcrossStores([makeListItem('Milk')], history, {
      currency: 'USD',
      now: NOW,
    });
    expect(usdCmp.stores).toHaveLength(1);
    expect(usdCmp.stores[0].storeName).toBe('US Market');
  });

  it('respects user optimization strategies (lowest-price, preferred-store, closest-store, balanced)', () => {
    const history: PriceHistoryEntry[] = [
      makeEntry({ id: '1', itemName: 'Milk', normalizedName: 'milk', pricePaidCents: 300, storeId: 'cheap', storeName: 'Far Cheap' }),
      makeEntry({ id: '2', itemName: 'Milk', normalizedName: 'milk', pricePaidCents: 500, storeId: 'close', storeName: 'Close Pricy' }),
    ];
    const savedStores: SavedStore[] = [
      { id: 'cheap', name: 'Far Cheap', provider: 'manual', favorite: false, selected: false, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() },
      { id: 'close', name: 'Close Pricy', provider: 'manual', favorite: true, selected: false, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() },
    ];
    const distances = { cheap: 12, close: 0.8 };
    const list = [makeListItem('Milk')];

    const lowest = compareShoppingListAcrossStores(list, history, {
      savedStores,
      storeDistancesMiles: distances,
      strategy: 'lowest-price',
      now: NOW,
    });
    expect(lowest.recommendedStore?.storeId).toBe('cheap');

    const preferred = compareShoppingListAcrossStores(list, history, {
      savedStores,
      primaryStoreId: 'close',
      storeDistancesMiles: distances,
      strategy: 'preferred-store',
      now: NOW,
    });
    expect(preferred.recommendedStore?.storeId).toBe('close');

    const closest = compareShoppingListAcrossStores(list, history, {
      savedStores,
      storeDistancesMiles: distances,
      strategy: 'closest-store',
      now: NOW,
    });
    expect(closest.recommendedStore?.storeId).toBe('close');
  });
});

describe('grocery spending insights', () => {
  it('computes weekly/monthly spend, store/category breakdowns, trends, and savings opportunities', () => {
    const history: PriceHistoryEntry[] = [
      makeEntry({
        id: '1',
        itemName: 'Greek Yogurt',
        normalizedName: 'greek yogurt',
        category: 'dairy',
        pricePaidCents: 450,
        storeName: "Trader Joe's",
        unit: 'item',
        recordedAt: '2026-12-16T12:00:00.000Z',
      }),
      makeEntry({
        id: '2',
        itemName: 'Greek Yogurt',
        normalizedName: 'greek yogurt',
        category: 'dairy',
        pricePaidCents: 600,
        storeName: 'Whole Foods',
        unit: 'item',
        recordedAt: '2026-12-01T12:00:00.000Z',
      }),
      makeEntry({
        id: '3',
        itemName: 'Salmon Fillet',
        normalizedName: 'salmon fillet',
        category: 'meat',
        pricePaidCents: 1499,
        storeName: 'Whole Foods',
        unit: 'item',
        recordedAt: '2026-12-17T12:00:00.000Z',
      }),
    ];

    const insights = computeSpendingInsights(history, [], { now: NOW });
    expect(insights.weeklySpendCents).toBe(450 + 1499);
    expect(insights.monthlySpendCents).toBe(450 + 600 + 1499);
    expect(insights.byStore[0].label).toBe('Whole Foods');
    expect(insights.byCategory[0].label).toBe('meat');
    expect(insights.mostExpensive[0].itemName).toBe('Salmon Fillet');
    expect(insights.savingsOpportunities).toHaveLength(1);
    expect(insights.savingsOpportunities[0].cheaperStore).toBe("Trader Joe's");
    expect(insights.savingsOpportunities[0].savingsCents).toBe(150);
  });
});
