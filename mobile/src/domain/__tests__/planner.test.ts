import { describe, expect, it } from 'vitest';

import {
  compatibleUnits,
  convertQuantity,
  displayQty,
  ingredientAvailability,
} from '@/domain/matching';
import {
  applyDeductions,
  createPlan,
  generatePlanList,
  isVegetarian,
  markEntryCooked,
  planDeductions,
  planRequirements,
  rankCookable,
  regenerateList,
  shiftWeek,
  upsertEntry,
  weekStartMonday,
} from '@/domain/planner';
import type {
  InventoryItem,
  Meal,
  MealIngredient,
  MealPlanEntry,
  ShoppingListItem,
} from '@/domain/types';
import type { RestockRecommendation } from '@/domain/personalization';

let n = 0;
const genId = () => `id-${++n}`;

const inv = (name: string, qty: number, unit: InventoryItem['unit'] = 'count', extra: Partial<InventoryItem> = {}): InventoryItem => ({
  id: `i-${name}-${unit}-${qty}`,
  name, category: 'produce', quantity: qty, unit, lowAt: 1,
  location: 'fridge', staple: false, addedAt: '2025-06-01T00:00:00Z', ...extra,
});

const ing = (name: string, qty: number, unit: MealIngredient['unit'] = 'count', optional = false): MealIngredient => ({
  name, category: 'produce', quantity: qty, unit, optional,
});

const meal = (name: string, ingredients: MealIngredient[], servings = 2): Meal => ({
  id: `m-${name}`, name, servings, prepMinutes: 20, ingredients,
});

const listItem = (over: Partial<ShoppingListItem>): ShoppingListItem => ({
  id: genId(), name: 'x', category: 'other', quantity: 1, unit: 'count',
  checked: false, source: 'manual', addedAt: '2025-06-01T00:00:00Z', ...over,
});

function entryFor(m: Meal, servings = m.servings): Omit<MealPlanEntry, 'id'> {
  return { day: 1, slot: 'dinner', meal: m, servings };
}

describe('unit conversions', () => {
  it('converts inside mass / volume / count families', () => {
    expect(convertQuantity(1, 'kg', 'g')).toBeCloseTo(1000);
    expect(convertQuantity(16, 'oz', 'lb')).toBeCloseTo(1, 1);
    expect(convertQuantity(1, 'l', 'ml')).toBeCloseTo(1000);
    expect(convertQuantity(3, 'tbsp', 'tsp')).toBeCloseTo(9, 0);
    expect(convertQuantity(1, 'cup', 'ml')).toBeCloseTo(236.6, 0);
    expect(convertQuantity(1, 'dozen', 'count')).toBe(12);
  });

  it('refuses mass↔volume and opaque packaging conversions', () => {
    expect(convertQuantity(100, 'g', 'cup')).toBeNull();
    expect(convertQuantity(2, 'pack', 'count')).toBeNull();
    expect(convertQuantity(1, 'bottle', 'ml')).toBeNull();
    expect(compatibleUnits('pack', 'pack')).toBe(true); // identical only
    expect(compatibleUnits('pack', 'can')).toBe(false);
  });
});

describe('ingredientAvailability', () => {
  it('reports have / partial / missing / uncertain', () => {
    const inventory = [inv('Eggs', 6), inv('Milk', 1, 'bottle')];
    expect(ingredientAvailability(ing('Eggs', 4), inventory).status).toBe('have');
    expect(ingredientAvailability(ing('Eggs', 8), inventory).status).toBe('partial');
    expect(ingredientAvailability(ing('Tofu', 1), inventory).status).toBe('missing');
    // 1 bottle of milk vs a 200ml requirement — can't prove coverage.
    expect(ingredientAvailability(ing('Milk', 200, 'ml'), inventory).status).toBe('uncertain');
  });

  it('sums across multiple matching rows with conversion', () => {
    const inventory = [inv('Parmesan', 100, 'g', { location: 'fridge' }), inv('Parmesan', 100, 'g', { location: 'pantry' })];
    const a = ingredientAvailability(ing('Parmesan', 0.15, 'kg'), inventory);
    expect(a.have).toBeCloseTo(0.2, 5);
    expect(a.status).toBe('have');
  });
});

describe('planRequirements + generatePlanList', () => {
  const threeMeals = () => {
    let plan = createPlan('2025-06-09', genId);
    plan = upsertEntry(plan, { ...entryFor(meal('Omelette', [ing('Eggs', 3)])), day: 0, slot: 'breakfast' }, genId);
    plan = upsertEntry(plan, { ...entryFor(meal('Frittata', [ing('Eggs', 2)])), day: 1, slot: 'dinner' }, genId);
    plan = upsertEntry(plan, { ...entryFor(meal('Carbonara', [ing('Eggs', 2), ing('Pasta', 1, 'pack')])), day: 2, slot: 'dinner' }, genId);
    return plan;
  };

  it('aggregates shared ingredients across meals', () => {
    const reqs = planRequirements(threeMeals());
    const eggs = reqs.find((r) => r.name === 'Eggs');
    expect(eggs?.quantity).toBe(7);
    expect(eggs?.contributions).toHaveLength(3);
  });

  it('subtracts inventory exactly once (7 needed − 4 on hand = buy 3)', () => {
    const drafts = generatePlanList(threeMeals(), [inv('Eggs', 4)], [], new Set());
    const eggs = drafts.find((d) => d.name === 'Eggs');
    expect(eggs?.quantity).toBe(3);
  });

  it('preserves manual items and is idempotent on regeneration', () => {
    const existing = [
      listItem({ name: 'Coffee', source: 'manual' }),
      listItem({ name: 'Eggs', source: 'meal', quantity: 3, contributions: ['Old plan'] }),
      listItem({ name: 'Bread', source: 'manual', checked: true }),
    ];
    const { keep } = regenerateList(existing, []);
    expect(keep.map((i) => i.name).sort()).toEqual(['Bread', 'Coffee']);
    // Second run produces the same drafts — no drift.
    const a = generatePlanList(threeMeals(), [inv('Eggs', 4)], [], new Set(['coffee']));
    const b = generatePlanList(threeMeals(), [inv('Eggs', 4)], [], new Set(['coffee']));
    expect(a.map((d) => `${d.name}:${d.quantity}`)).toEqual(b.map((d) => `${d.name}:${d.quantity}`));
  });

  it('skips requirements already covered and merges restock without dupes', () => {
    const restock: RestockRecommendation[] = [
      { key: 'egg', name: 'Eggs', category: 'dairy', unit: 'count', quantity: 6, type: 'low', explanation: 'running low', learned: false, requiresConfirmation: false },
      { key: 'milk', name: 'Milk', category: 'dairy', unit: 'bottle', quantity: 1, type: 'out', explanation: 'out', learned: false, requiresConfirmation: false },
    ];
    const drafts = generatePlanList(threeMeals(), [inv('Eggs', 4)], restock, new Set());
    // Eggs already emitted by the plan — the restock row must not double it.
    expect(drafts.filter((d) => d.name === 'Eggs')).toHaveLength(1);
    expect(drafts.find((d) => d.name === 'Milk')?.source).toBe('restock');
  });

  it('skips cooked entries', () => {
    let plan = createPlan('2025-06-09', genId);
    plan = upsertEntry(plan, entryFor(meal('Omelette', [ing('Eggs', 6)])), genId);
    plan = markEntryCooked(plan, plan.entries[0].id, '2025-06-09T19:00:00Z');
    expect(planRequirements(plan)).toEqual([]);
  });
});

describe('cook deductions', () => {
  it('deducts scaled amounts and clamps at zero', () => {
    const m = meal('Omelette', [ing('Eggs', 6)], 2);
    const entry = { ...entryFor(m, 4), id: 'e1' }; // 4 servings → 12 eggs needed
    const inventory = [inv('Eggs', 10)];
    const { deductions, skipped } = planDeductions(entry, inventory);
    expect(skipped).toEqual([]);
    expect(deductions).toHaveLength(1);
    // Takes at most what's on hand.
    expect(deductions[0].amount).toBe(10);
    expect(deductions[0].newQuantity).toBe(0);
    const after = applyDeductions(inventory, deductions);
    expect(after[0].quantity).toBe(0);
  });

  it('deducts in the inventory item\'s own unit with conversion', () => {
    const m = meal('Pasta Bake', [ing('Cheese', 200, 'g')], 2);
    const entry = { ...entryFor(m), id: 'e1' };
    const inventory = [inv('Cheese', 0.5, 'kg')];
    const { deductions } = planDeductions(entry, inventory);
    expect(deductions[0].amount).toBeCloseTo(0.2, 5);
    expect(deductions[0].newQuantity).toBeCloseTo(0.3, 5);
  });

  it('skips ingredients with incompatible units', () => {
    const m = meal('Soup', [ing('Stock', 500, 'ml')], 2);
    const entry = { ...entryFor(m), id: 'e1' };
    const { deductions, skipped } = planDeductions(entry, [inv('Stock', 1, 'carton' as never)]);
    expect(deductions).toEqual([]);
    expect(skipped).toHaveLength(1);
  });
});

describe('rankCookable + helpers', () => {
  const inventory = [inv('Eggs', 6), inv('Butter', 1, 'pack')];
  const omelette = meal('Omelette', [ing('Eggs', 3), ing('Butter', 1, 'pack')]);
  const steak = meal('Steak', [{ ...ing('Steak', 2), category: 'meat' }, ing('Butter', 1, 'pack')]);

  it('ranks fully-covered meals first and honors filters', () => {
    const ranked = rankCookable([omelette, steak], inventory);
    expect(ranked[0].meal.name).toBe('Omelette');
    expect(rankCookable([omelette, steak], inventory, undefined, 'ready')).toHaveLength(1);
    expect(rankCookable([omelette, steak], inventory, undefined, 'vegetarian').map((s) => s.meal.name)).toEqual(['Omelette']);
    expect(isVegetarian(steak)).toBe(false);
  });

  it('excludes expired inventory from coverage', () => {
    const expired = inv('Eggs', 6, 'count', { expiresAt: '2020-01-01' });
    const ranked = rankCookable([omelette], [expired, inv('Butter', 1, 'pack')]);
    expect(ranked[0].coverage).toBe(0.5);
  });

  it('respects dietary tags and time prefs', () => {
    const ranked = rankCookable([omelette, steak], inventory, { tags: ['vegetarian'] });
    expect(ranked.map((s) => s.meal.name)).toEqual(['Omelette']);
    const short = rankCookable([{ ...omelette, prepMinutes: 90 }], inventory, { tags: [], maxMinutes: 30 });
    expect(short).toEqual([]);
  });
});

describe('week helpers', () => {
  it('computes Mondays and week shifts', () => {
    expect(weekStartMonday(new Date('2025-06-11T12:00:00Z'))).toBe('2025-06-09'); // Wed → Mon
    expect(weekStartMonday(new Date('2025-06-15T12:00:00Z'))).toBe('2025-06-09'); // Sun → same Mon
    expect(shiftWeek('2025-06-09', 1)).toBe('2025-06-16');
    expect(shiftWeek('2025-06-09', -1)).toBe('2025-06-02');
  });

  it('displayQty rounds for display without losing sanity', () => {
    expect(displayQty(0.33)).toBe(0.3);
    expect(displayQty(2.5)).toBe(2.5);
    expect(displayQty(4)).toBe(4);
  });
});
