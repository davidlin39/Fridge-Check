import { describe, expect, it } from 'vitest';

import { SUBSTITUTION_RULES } from '@/data/substitutions';
import { normalizeIngredient } from '../personalization';
import {
  findSubstitutionsForItem,
  GENERIC_ALLERGEN_DISCLAIMER,
  inferCookingContextsForIngredient,
  recordSubstitutionDecision,
} from '../substitutions';
import type { Meal, MealPlan, PriceHistoryEntry, SubstitutionFeedback } from '../types';

describe('offline substitution database coverage', () => {
  it('covers at least 100 distinct common grocery ingredients with structured metadata', () => {
    const distinctOriginals = new Set(
      SUBSTITUTION_RULES.map((r) => normalizeIngredient(r.original)),
    );
    expect(distinctOriginals.size).toBeGreaterThanOrEqual(100);

    for (const rule of SUBSTITUTION_RULES) {
      expect(rule.original.trim().length).toBeGreaterThan(0);
      expect(rule.replacement.trim().length).toBeGreaterThan(0);
      expect(rule.cookingContexts.length).toBeGreaterThan(0);
      expect(rule.flavorDiff.trim().length).toBeGreaterThan(0);
      expect(rule.textureDiff.trim().length).toBeGreaterThan(0);
      expect(['high', 'medium', 'low']).toContain(rule.confidence);
    }
  });
});

describe('4-tier substitution priority & historical enrichment', () => {
  it('ranks Tier 1 (different size) > Tier 2 (another brand) > Tier 3 (similar category) > Tier 4 (recipe alternative)', () => {
    const priceHistory: PriceHistoryEntry[] = [
      {
        id: 'p1',
        itemName: 'Milk',
        normalizedName: 'milk',
        brand: 'Horizon',
        category: 'dairy',
        unitPrice: 5.49,
        pricePaidCents: 549,
        quantity: 1,
        packageSize: 1,
        unit: 'gal',
        currency: 'USD',
        recordedAt: '2026-12-16T12:00:00.000Z',
      },
      {
        id: 'p2',
        itemName: 'Oat Milk',
        normalizedName: 'oat milk',
        category: 'dairy',
        unitPrice: 4.29,
        pricePaidCents: 429,
        quantity: 1,
        unit: 'item',
        currency: 'USD',
        recordedAt: '2026-12-15T12:00:00.000Z',
      },
    ];

    const results = findSubstitutionsForItem(
      { name: 'Milk', category: 'dairy', quantity: 1 },
      { priceHistory },
    );

    const tiers = results.map((r) => r.tier);
    const t1Idx = tiers.indexOf('same-product-different-size');
    const t2Idx = tiers.indexOf('equivalent-brand');
    const t4Idx = tiers.indexOf('recipe-alternative');

    expect(t1Idx).toBe(0);
    expect(t2Idx).toBeGreaterThan(t1Idx);
    expect(t4Idx).toBeGreaterThan(t2Idx);

    const oat = results.find((r) => r.replacementName === 'Oat Milk');
    expect(oat?.purchasedBefore).toBe(true);
    expect(oat?.historicalPriceCents).toBe(429);
  });
});

describe('meal planner recipe context & compatibility', () => {
  it('recommends Rigatoni for Penne in pasta meals and Greek Yogurt for Sour Cream', () => {
    const pastaMeal: Meal = {
      id: 'm1',
      name: 'Creamy Penne Arrabbiata',
      prepMinutes: 20,
      servings: 2,
      ingredients: [
        { name: 'Penne', quantity: 1, category: 'pantry' },
        { name: 'Milk', quantity: 1, category: 'dairy' },
      ],
      instructions: ['Boil penne and simmer in a rich cream sauce.'],
    };
    const plan: MealPlan = {
      id: 'plan1',
      weekStart: '2026-12-14',
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
      entries: [
        {
          id: 'e1',
          day: 1,
          slot: 'dinner',
          meal: pastaMeal,
          servings: 2,
        },
      ],
    };

    const penneCtx = inferCookingContextsForIngredient('Penne', [plan]);
    expect(penneCtx.contexts).toContain('pasta');

    const penneAlts = findSubstitutionsForItem(
      { name: 'Penne', category: 'pantry', quantity: 2 },
      { mealPlans: [plan] },
    );
    expect(penneAlts[0].replacementName).toBe('Rigatoni');
    expect(penneAlts[0].contextWarning).toBeUndefined();

    // Almond milk should be warned/demoted when milk is used in a cream sauce recipe
    const milkAlts = findSubstitutionsForItem(
      { name: 'Milk', category: 'dairy', quantity: 1 },
      { mealPlans: [plan] },
    );
    const almond = milkAlts.find((r) => r.replacementName === 'Almond Milk');
    expect(almond?.contextWarning).toContain('sauce');

    // Sour cream -> Greek Yogurt
    const sourCreamAlts = findSubstitutionsForItem({
      name: 'Sour Cream',
      category: 'dairy',
      quantity: 1,
    });
    expect(sourCreamAlts.some((r) => r.replacementName === 'Greek Yogurt')).toBe(true);
  });
});

describe('dietary exclusions & allergen confirmation safeguards', () => {
  it('excludes items violating dietary restrictions and requires allergen confirmation', () => {
    const dairyFreeAlts = findSubstitutionsForItem(
      { name: 'Sour Cream', category: 'dairy', quantity: 1 },
      { dietary: { tags: ['dairy-free'] } },
    );
    // Both Greek Yogurt and Crème Fraîche contain dairy and must be excluded
    expect(dairyFreeAlts).toHaveLength(0);

    const nutFreeMilk = findSubstitutionsForItem(
      { name: 'Milk', category: 'dairy', quantity: 1 },
      { dietary: { tags: ['nut-free'] } },
    );
    expect(nutFreeMilk.some((r) => r.replacementName === 'Almond Milk')).toBe(false);

    // Unknown allergens (e.g. Oat Milk cross-contact) MUST require confirmation and never guarantee safety
    const oat = nutFreeMilk.find((r) => r.replacementName === 'Oat Milk');
    expect(oat).toBeDefined();
    expect(oat!.requiresAllergenConfirmation).toBe(true);
    expect(oat!.allergenNotice).toContain(GENERIC_ALLERGEN_DISCLAIMER);
  });
});

describe('quantity conversion, missing data & repeated accept/reject personalization', () => {
  it('scales known ratios and never fabricates quantities when ratio is unknown', () => {
    const butterAlts = findSubstitutionsForItem({
      name: 'Butter',
      category: 'dairy',
      quantity: 4,
    });
    const oil = butterAlts.find((r) => r.replacementName === 'Olive Oil');
    expect(oil?.suggestedQuantity).toBe(3); // 4 * 0.75 = 3

    const garlicAlts = findSubstitutionsForItem({
      name: 'Garlic',
      category: 'produce',
      quantity: 2,
    });
    const powder = garlicAlts.find((r) => r.replacementName === 'Garlic Powder');
    expect(powder?.suggestedQuantity).toBeNull(); // unknown package-to-clove ratio -> null
  });

  it('handles unknown/missing ingredients gracefully without throwing', () => {
    expect(
      findSubstitutionsForItem({ name: 'Dragonfruit Moon Dust', category: 'other', quantity: 1 }),
    ).toEqual([]);
    expect(findSubstitutionsForItem({ name: '', category: 'other', quantity: 1 })).toEqual([]);
  });

  it('boosts accepted substitutions and hides repeatedly rejected ones', () => {
    let feedback: SubstitutionFeedback[] = [];
    // Accept Ziti twice for Penne so it rises above Rigatoni
    feedback = recordSubstitutionDecision(feedback, {
      id: 'fb1',
      originalName: 'Penne',
      replacementName: 'Ziti',
      decision: 'accepted',
    });
    feedback = recordSubstitutionDecision(feedback, {
      id: 'fb2',
      originalName: 'Penne',
      replacementName: 'Ziti',
      decision: 'accepted',
    });
    // Reject Rigatoni 3 times so it is hidden
    for (let i = 0; i < 3; i++) {
      feedback = recordSubstitutionDecision(feedback, {
        id: `rej-${i}`,
        originalName: 'Penne',
        replacementName: 'Rigatoni',
        decision: 'rejected',
      });
    }

    const results = findSubstitutionsForItem(
      { name: 'Penne', category: 'pantry', quantity: 1 },
      { feedback },
    );
    expect(results[0].replacementName).toBe('Ziti');
    expect(results[0].acceptedCount).toBe(2);
    expect(results.some((r) => r.replacementName === 'Rigatoni')).toBe(false);
  });
});
