import { describe, expect, it } from 'vitest';

import {
  daysUntilExpiry,
  expiringSoon,
  restockSuggestions,
} from '@/domain/inventory';
import {
  compareMealToInventory,
  MEAL_CATALOG,
  scaleMeal,
  suggestMeals,
} from '@/domain/meals';
import { adjustListQuantity, mergeIntoList, toDraft } from '@/domain/shoppingList';
import type { InventoryItem, ShoppingListItem } from '@/domain/types';

const genId = (() => {
  let n = 0;
  return () => `t-${n++}`;
})();

const item = (over: Partial<InventoryItem>): InventoryItem => ({
  id: 'x',
  name: 'X',
  category: 'produce',
  quantity: 1,
  unit: 'count',
  lowAt: 1,
  location: 'fridge',
  staple: false,
  addedAt: '2024-01-01T00:00:00Z',
  ...over,
});

const listItem = (over: Partial<ShoppingListItem>): ShoppingListItem => ({
  id: 'l',
  name: 'Eggs',
  category: 'dairy',
  quantity: 1,
  unit: 'count',
  checked: false,
  source: 'manual',
  addedAt: '2024-01-01T00:00:00Z',
  ...over,
});

describe('expiry helpers', () => {
  const now = new Date('2024-06-10T12:00:00Z');

  it('returns null when no expiry is set', () => {
    expect(daysUntilExpiry(item({ expiresAt: undefined }), now)).toBeNull();
  });

  it('computes whole days until expiry', () => {
    expect(daysUntilExpiry(item({ expiresAt: '2024-06-13T12:00:00Z' }), now)).toBe(3);
    expect(daysUntilExpiry(item({ expiresAt: '2024-06-09T12:00:00Z' }), now)).toBe(-1);
  });

  it('expiringSoon sorts soonest first and skips far-future items', () => {
    const items = [
      item({ id: 'a', name: 'Far', expiresAt: '2024-06-30T00:00:00Z' }),
      item({ id: 'b', name: 'Soon', expiresAt: '2024-06-12T00:00:00Z' }),
      item({ id: 'c', name: 'Sooner', expiresAt: '2024-06-11T00:00:00Z' }),
      item({ id: 'd', name: 'No date' }),
    ];
    const rows = expiringSoon(items, 4, now);
    expect(rows.map((r) => r.item.name)).toEqual(['Sooner', 'Soon']);
    expect(rows[0].daysLeft).toBe(1);
  });
});

describe('restockSuggestions', () => {
  it('only suggests staples that are low or out', () => {
    const items = [
      item({ id: '1', name: 'Milk', staple: true, quantity: 0, lowAt: 1 }),
      item({ id: '2', name: 'Eggs', staple: true, quantity: 5, lowAt: 1 }),
      item({ id: '3', name: 'Kale', staple: false, quantity: 0, lowAt: 1 }),
    ];
    const suggestions = restockSuggestions(items);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].name).toBe('Milk');
    expect(suggestions[0].reason).toBe('out');
  });
});

describe('scaleMeal', () => {
  const meal = MEAL_CATALOG[0];

  it('scales quantities to the requested servings, rounding to halves', () => {
    const scaled = scaleMeal(meal, meal.servings * 2);
    scaled.ingredients.forEach((ing, i) => {
      expect(ing.quantity).toBe(meal.ingredients[i].quantity * 2);
    });
    expect(scaled.servings).toBe(meal.servings * 2);
  });

  it('rounds to nearest 0.5 and never below it', () => {
    const scaled = scaleMeal(meal, 1);
    scaled.ingredients.forEach((ing) => {
      expect(ing.quantity * 2).toBe(Math.round(ing.quantity * 2));
      expect(ing.quantity).toBeGreaterThanOrEqual(0.5);
    });
  });
});

describe('meal inventory comparison', () => {
  it('marks ingredients covered only when inventory meets the requirement', () => {
    const meal = MEAL_CATALOG[0];
    const inventory = meal.ingredients.map((ing, i) =>
      item({ id: `i${i}`, name: ing.name, quantity: i === 0 ? ing.quantity : 0 }),
    );
    const rows = compareMealToInventory(meal, inventory);
    expect(rows[0].covered).toBe(true);
    expect(rows.slice(1).every((r) => !r.covered)).toBe(true);
    expect(rows[1].missing).toBe(rows[1].ingredient.quantity);
  });

  it('suggestMeals ranks by inventory coverage', () => {
    const first = MEAL_CATALOG[0];
    const inventory = first.ingredients.map((ing, i) =>
      item({ id: `i${i}`, name: ing.name, quantity: ing.quantity }),
    );
    const suggestions = suggestMeals(inventory, MEAL_CATALOG.length);
    expect(suggestions[0].meal.id).toBe(first.id);
    expect(suggestions[0].coverage).toBe(1);
  });
});

describe('list quantity + reasons', () => {
  it('adjustListQuantity clamps at 1', () => {
    const list = [listItem({ id: 'a', quantity: 2 })];
    expect(adjustListQuantity(list, 'a', -1)[0].quantity).toBe(1);
    expect(adjustListQuantity(list, 'a', -5)[0].quantity).toBe(1);
    expect(adjustListQuantity(list, 'a', 3)[0].quantity).toBe(5);
  });

  it('keeps the reason when merging drafts', () => {
    const result = mergeIntoList(
      [],
      toDraft('Eggs', 'dairy', 1, 'count', 'meal', 'For omelette'),
      genId,
    );
    expect(result.added[0].reason).toBe('For omelette');
  });
});
