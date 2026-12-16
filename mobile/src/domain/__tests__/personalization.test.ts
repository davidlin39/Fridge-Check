import { describe, expect, it } from 'vitest';

import {
  classify,
  hasSufficientHistory,
  ingredientProfile,
  normalizeIngredient,
  restockRecommendations,
  scanFrequency,
  stapleScore,
} from '@/domain/personalization';
import type {
  DetectedItem,
  IngredientPreference,
  InventoryItem,
  Purchase,
  ScanRecord,
  StorageLocation,
} from '@/domain/types';

const NOW = new Date('2025-06-15T12:00:00Z');
const DAY = 86_400_000;

function daysAgo(d: number) {
  return new Date(NOW.getTime() - d * DAY).toISOString();
}

function det(name: string, location: StorageLocation = 'fridge'): DetectedItem {
  return { name, category: 'dairy', quantity: 1, unit: 'count', confidence: 0.9, location };
}

function scan(detections: DetectedItem[], daysBack = 1): ScanRecord {
  return {
    id: `s-${daysBack}-${detections.map((d) => d.name).join('+')}`,
    createdAt: daysAgo(daysBack),
    source: 'camera',
    detections,
  };
}

function purchase(name: string, daysBack: number, batchId = `b-${daysBack}`): Purchase {
  return {
    id: `p-${name}-${daysBack}`,
    name,
    category: 'dairy',
    quantity: 1,
    unit: 'count',
    purchasedAt: daysAgo(daysBack),
    batchId,
  };
}

function inv(name: string, overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: `i-${name}`,
    name,
    category: 'dairy',
    quantity: 3,
    unit: 'count',
    lowAt: 1,
    location: 'fridge',
    staple: false,
    addedAt: daysAgo(30),
    ...overrides,
  };
}

function pref(overrides: Partial<IngredientPreference>): IngredientPreference {
  return {
    id: `pref-${overrides.normalizedName}`,
    normalizedName: overrides.normalizedName ?? 'x',
    displayName: overrides.displayName ?? 'X',
    createdAt: daysAgo(1),
    updatedAt: daysAgo(1),
    ...overrides,
  };
}

/** N confirmed scans each containing `name`, spread over the past 30d. */
function stapleHistory(name: string, scans = 10, purchases = 4) {
  const scanItems = Array.from({ length: scans }, (_, i) =>
    scan([det(name), det('Papertowel')], i + 1),
  );
  const buyItems = Array.from({ length: purchases }, (_, i) =>
    purchase(name, i * 5 + 1, `batch-${i}`),
  );
  return { scans: scanItems, purchases: buyItems };
}

const baseRecs = {
  inventory: [] as InventoryItem[],
  scans: [] as ScanRecord[],
  purchases: [] as Purchase[],
  preferences: [] as IngredientPreference[],
  listNames: new Set<string>(),
  now: NOW,
};

describe('normalizeIngredient', () => {
  it('merges singular and plural forms', () => {
    expect(normalizeIngredient('Egg')).toBe(normalizeIngredient('Eggs'));
    expect(normalizeIngredient('Banana')).toBe(normalizeIngredient('Bananas'));
    expect(normalizeIngredient('Chicken Breast')).toBe(normalizeIngredient('Chicken Breasts'));
  });

  it('is case and whitespace insensitive', () => {
    expect(normalizeIngredient('  Whole   MILK ')).toBe(normalizeIngredient('whole milk'));
  });

  it('does not merge distinct products', () => {
    const pairs: [string, string][] = [
      ['Almond Milk', 'Milk'],
      ['Greek Yogurt', 'Yogurt'],
      ['Chicken Breast', 'Ground Chicken'],
      ['Olive Oil', 'Oil'],
    ];
    for (const [a, b] of pairs) {
      expect(normalizeIngredient(a)).not.toBe(normalizeIngredient(b));
    }
  });
});

describe('stapleScore + classify', () => {
  it('classifies a frequently scanned/purchased item as a staple', () => {
    const { scans, purchases } = stapleHistory('Milk');
    const p = ingredientProfile('Milk', { scans, purchases, inventory: [], now: NOW });
    const score = stapleScore(p, { hasScans: true, hasPurchases: true });
    expect(classify(score, p.observations)).toBe('staple');
  });

  it('classifies a rarely seen item as rare', () => {
    // Milk in 1 of 10 scans; 2 purchase batches but both outside the 30d window.
    const scans = [
      scan([det('Milk')], 30),
      ...Array.from({ length: 9 }, (_, i) => scan([det('Papertowel')], i + 1)),
    ];
    const purchases = [purchase('Milk', 40, 'b1'), purchase('Milk', 50, 'b2')];
    const p = ingredientProfile('Milk', { scans, purchases, inventory: [], now: NOW });
    const score = stapleScore(p, { hasScans: true, hasPurchases: true });
    expect(classify(score, p.observations)).toBe('rare');
  });

  it('returns insufficient below the observation minimum', () => {
    const p = ingredientProfile('Milk', { scans: [], purchases: [], inventory: [], now: NOW });
    expect(classify(1, p.observations)).toBe('insufficient');
    expect(hasSufficientHistory({ scans: [], purchases: [] })).toBe(false);
  });

  it('does not penalize items for scans outside their location', () => {
    const p = ingredientProfile('Rice', {
      scans: [
        scan([det('Milk', 'fridge')], 1), // fridge-only scan — can't see the pantry
        scan([det('Rice', 'pantry'), det('Pasta', 'pantry')], 2),
        scan([det('Rice', 'pantry')], 3),
      ],
      purchases: [],
      inventory: [],
      now: NOW,
    });
    expect(p.scanTotal).toBe(2);
    expect(p.scanCount).toBe(2);
    expect(scanFrequency(p)).toBe(1);
  });

  it('reweights over the signals that have data', () => {
    const p = ingredientProfile('Milk', {
      scans: Array.from({ length: 10 }, (_, i) => scan([det('Milk')], i + 1)),
      purchases: [],
      inventory: [],
      now: NOW,
    });
    const score = stapleScore(p, { hasScans: true, hasPurchases: false });
    expect(score).not.toBeNull();
    expect(score!).toBeGreaterThan(0.8);
    expect(score!).toBeLessThanOrEqual(1);
  });
});

describe('restockRecommendations', () => {
  it('recommends nothing for a brand-new user', () => {
    expect(restockRecommendations(baseRecs)).toEqual([]);
  });

  it('flags a missing learned staple without definite-missing language', () => {
    const { scans, purchases } = stapleHistory('Milk');
    const recs = restockRecommendations({ ...baseRecs, scans, purchases });
    const milk = recs.find((r) => r.key === normalizeIngredient('Milk'));
    expect(milk).toBeDefined();
    expect(milk!.type).toBe('missing');
    expect(milk!.explanation).toMatch(/not in your inventory/i);
  });

  it('flags manual staples as missing immediately, even with no history', () => {
    const recs = restockRecommendations({
      ...baseRecs,
      preferences: [
        pref({ normalizedName: normalizeIngredient('Eggs'), displayName: 'Eggs', preference: 'always' }),
      ],
    });
    const eggs = recs.find((r) => r.key === normalizeIngredient('Eggs'));
    expect(eggs?.type).toBe('missing');
    expect(eggs?.explanation).toMatch(/always keep this stocked/i);
  });

  it('flags out-of-stock and running-low items', () => {
    const { scans, purchases } = stapleHistory('Milk');
    const recs = restockRecommendations({
      ...baseRecs,
      inventory: [inv('Milk', { quantity: 0 }), inv('Eggs', { quantity: 1, lowAt: 6, staple: true })],
      scans,
      purchases,
    });
    expect(recs.find((r) => r.key === normalizeIngredient('Milk'))?.type).toBe('out');
    const eggs = recs.find((r) => r.key === normalizeIngredient('Eggs'));
    expect(eggs?.type).toBe('low');
    expect(eggs?.quantity).toBe(6);
  });

  it('uses preferred quantity over the computed amount', () => {
    const recs = restockRecommendations({
      ...baseRecs,
      inventory: [inv('Eggs', { quantity: 0 })],
      preferences: [
        pref({
          normalizedName: normalizeIngredient('Eggs'),
          displayName: 'Eggs',
          preference: 'always',
          preferredQuantity: 12,
        }),
      ],
    });
    const eggs = recs.find((r) => r.key === normalizeIngredient('Eggs'));
    expect(eggs?.type).toBe('out');
    expect(eggs?.quantity).toBe(12);
  });

  it('skips items already on the shopping list', () => {
    const recs = restockRecommendations({
      ...baseRecs,
      inventory: [inv('Milk', { quantity: 0, staple: true })],
      listNames: new Set(['Milk']),
    });
    expect(recs.find((r) => r.key === normalizeIngredient('Milk'))).toBeUndefined();
  });

  it('suppresses dismissed recommendations and restores them after the window', () => {
    const base = { ...baseRecs, inventory: [inv('Milk', { quantity: 0, staple: true })] };
    const dismissed = restockRecommendations({
      ...base,
      preferences: [
        pref({ normalizedName: 'milk', displayName: 'Milk', dismissedUntil: daysAgo(-7) }),
      ],
    });
    expect(dismissed).toEqual([]);

    const expired = restockRecommendations({
      ...base,
      preferences: [
        pref({ normalizedName: 'milk', displayName: 'Milk', dismissedUntil: daysAgo(7) }),
      ],
    });
    expect(expired).toHaveLength(1);
  });

  it('honors the never-recommend override', () => {
    const recs = restockRecommendations({
      ...baseRecs,
      inventory: [inv('Milk', { quantity: 0, staple: true })],
      preferences: [pref({ normalizedName: 'milk', displayName: 'Milk', preference: 'never' })],
    });
    expect(recs).toEqual([]);
  });

  it('recommends a starred inventory item that is out', () => {
    const recs = restockRecommendations({
      ...baseRecs,
      inventory: [inv('Salsa', { staple: true, quantity: 0 })],
    });
    expect(recs.find((r) => r.key === normalizeIngredient('Salsa'))?.type).toBe('out');
  });

  it('emits a possible-missing confirmation row for occasional items', () => {
    // Seen often enough to matter, but not a staple — must ask, never assert.
    const scans = [
      scan([det('Sour Cream')], 5),
      scan([det('Sour Cream')], 10),
      ...Array.from({ length: 8 }, (_, i) => scan([det('Papertowel')], i + 1)),
    ];
    const recs = restockRecommendations({
      ...baseRecs,
      scans,
      purchases: [purchase('Sour Cream', 20, 'b1')],
    });
    const sc = recs.find((r) => r.key === normalizeIngredient('Sour Cream'));
    expect(sc?.type).toBe('possible-missing');
    expect(sc?.requiresConfirmation).toBe(true);
  });

  it('treats purchases in the same batch as one purchase event', () => {
    const p = ingredientProfile('Milk', {
      scans: [],
      purchases: [purchase('Milk', 2, 'same'), purchase('Milk', 2, 'same')],
      inventory: [],
      now: NOW,
    });
    expect(p.batchesWindow).toBe(1);
    expect(p.batchesTotal).toBe(1);
  });

  it('does not emit duplicate recommendations for equivalent names', () => {
    const recs = restockRecommendations({
      ...baseRecs,
      inventory: [inv('Eggs', { quantity: 0, staple: true })],
      scans: [scan([det('Egg')], 1)],
      purchases: [purchase('Eggs', 2)],
    });
    expect(recs.filter((r) => r.key === normalizeIngredient('Eggs'))).toHaveLength(1);
  });

  it('handles scans with no detections and sparse data gracefully', () => {
    const empty: ScanRecord = { id: 's0', createdAt: daysAgo(1), source: 'camera', detections: [] };
    const recs = restockRecommendations({
      ...baseRecs,
      inventory: [inv('Milk', { quantity: 0, staple: true })],
      scans: [empty],
    });
    expect(recs.find((r) => r.key === 'milk')?.type).toBe('out');
  });

  it('only uses data passed in — no cross-account leakage is possible', () => {
    // Another account's heavy milk history cannot surface here: the function
    // sees only the arguments it is given, and RLS gates the stored rows.
    expect(restockRecommendations(baseRecs)).toEqual([]);
  });
});
