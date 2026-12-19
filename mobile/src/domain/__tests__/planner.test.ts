import { describe, expect, it } from 'vitest';

import { displayQty, ingredientAvailability } from '@/domain/matching';
import {
  applyDeductions,
  createPlan,
  entryTime,
  formatTime12h,
  generatePlanList,
  isVegetarian,
  markEntryCooked,
  planDeductions,
  planRequirements,
  rankCookable,
  regenerateList,
  removeEntry,
  setEntryTime,
  shiftTimeMinutes,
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

const inv = (name: string, qty: number, extra: Partial<InventoryItem> = {}): InventoryItem => ({
  id: `i-${name}-${qty}`,
  name,
  category: 'produce',
  quantity: qty,
  lowAt: 1,
  location: 'fridge',
  staple: false,
  addedAt: '2025-06-01T00:00:00Z',
  ...extra,
});

const ing = (name: string, qty: number, optional = false): MealIngredient => ({
  name,
  category: 'produce',
  quantity: qty,
  optional,
});

const meal = (name: string, ingredients: MealIngredient[], servings = 2): Meal => ({
  id: `m-${name}`,
  name,
  servings,
  prepMinutes: 20,
  ingredients,
});

const listItem = (over: Partial<ShoppingListItem>): ShoppingListItem => ({
  id: genId(),
  name: 'x',
  category: 'other',
  quantity: 1,
  checked: false,
  source: 'manual',
  addedAt: '2025-06-01T00:00:00Z',
  ...over,
});

function entryFor(m: Meal, servings = m.servings): Omit<MealPlanEntry, 'id'> {
  return { day: 1, slot: 'dinner', meal: m, servings };
}

describe('ingredientAvailability', () => {
  it('reports have / partial / missing / uncertain', () => {
    const inventory = [inv('Eggs', 6)];
    expect(ingredientAvailability(ing('Eggs', 4), inventory).status).toBe('have');
    expect(ingredientAvailability(ing('Eggs', 8), inventory).status).toBe('partial');
    expect(ingredientAvailability(ing('Tofu', 1), inventory).status).toBe('missing');
    expect(ingredientAvailability(ing('Salt', 0), inventory).status).toBe('uncertain');
  });

  it('sums across multiple matching inventory rows', () => {
    const inventory = [
      inv('Parmesan', 2, { id: 'p1', location: 'fridge' }),
      inv('Parmesan', 3, { id: 'p2', location: 'pantry' }),
    ];
    const a = ingredientAvailability(ing('Parmesan', 4), inventory);
    expect(a.have).toBe(5);
    expect(a.status).toBe('have');
  });
});

describe('planner times + multiple snacks + delete', () => {
  it('allows multiple snack entries on the same day while replacing non-snack slots', () => {
    let plan = createPlan('2025-06-09', genId);
    plan = upsertEntry(
      plan,
      { day: 0, slot: 'snack', time: '10:30', meal: meal('Apple', []), servings: 1 },
      genId,
    );
    plan = upsertEntry(
      plan,
      { day: 0, slot: 'snack', time: '15:30', meal: meal('Yogurt', []), servings: 1 },
      genId,
    );
    plan = upsertEntry(
      plan,
      { day: 0, slot: 'dinner', meal: meal('Pasta', []), servings: 2 },
      genId,
    );
    plan = upsertEntry(
      plan,
      { day: 0, slot: 'dinner', meal: meal('Tacos', []), servings: 2 },
      genId,
    );

    const snacks = plan.entries.filter((e) => e.slot === 'snack');
    const dinners = plan.entries.filter((e) => e.slot === 'dinner');
    expect(snacks).toHaveLength(2);
    expect(snacks.map((s) => s.meal.name)).toEqual(['Apple', 'Yogurt']);
    expect(dinners).toHaveLength(1);
    expect(dinners[0].meal.name).toBe('Tacos');

    plan = removeEntry(plan, snacks[0].id);
    expect(plan.entries.filter((e) => e.slot === 'snack')).toHaveLength(1);
  });

  it('edits entry times and formats/shifts 24-hour times cleanly', () => {
    let plan = createPlan('2025-06-09', genId);
    plan = upsertEntry(
      plan,
      { day: 1, slot: 'dinner', meal: meal('Curry', []), servings: 2 },
      genId,
    );
    expect(entryTime(plan.entries[0])).toBe('19:00');
    plan = setEntryTime(plan, plan.entries[0].id, '18:15');
    expect(entryTime(plan.entries[0])).toBe('18:15');
    expect(formatTime12h('18:15')).toBe('6:15 PM');
    expect(formatTime12h('08:00')).toBe('8:00 AM');
    expect(formatTime12h('00:30')).toBe('12:30 AM');
    expect(shiftTimeMinutes('08:00', -15)).toBe('07:45');
    expect(shiftTimeMinutes('23:45', 30)).toBe('23:45');
  });
});

describe('planRequirements + generatePlanList', () => {
  const threeMeals = () => {
    let plan = createPlan('2025-06-09', genId);
    plan = upsertEntry(plan, { ...entryFor(meal('Omelette', [ing('Eggs', 3)])), day: 0, slot: 'breakfast' }, genId);
    plan = upsertEntry(plan, { ...entryFor(meal('Frittata', [ing('Eggs', 2)])), day: 1, slot: 'dinner' }, genId);
    plan = upsertEntry(plan, { ...entryFor(meal('Carbonara', [ing('Eggs', 2), ing('Pasta', 1)])), day: 2, slot: 'dinner' }, genId);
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
    const a = generatePlanList(threeMeals(), [inv('Eggs', 4)], [], new Set(['coffee']));
    const b = generatePlanList(threeMeals(), [inv('Eggs', 4)], [], new Set(['coffee']));
    expect(a.map((d) => `${d.name}:${d.quantity}`)).toEqual(b.map((d) => `${d.name}:${d.quantity}`));
  });

  it('skips requirements already covered and merges restock without dupes', () => {
    const restock: RestockRecommendation[] = [
      { key: 'egg', name: 'Eggs', category: 'dairy', quantity: 6, type: 'low', explanation: 'running low', learned: false, requiresConfirmation: false },
      { key: 'milk', name: 'Milk', category: 'dairy', quantity: 1, type: 'out', explanation: 'out', learned: false, requiresConfirmation: false },
    ];
    const drafts = generatePlanList(threeMeals(), [inv('Eggs', 4)], restock, new Set());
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
    const entry = { ...entryFor(m, 4), id: 'e1' };
    const inventory = [inv('Eggs', 10)];
    const { deductions, skipped } = planDeductions(entry, inventory);
    expect(skipped).toEqual([]);
    expect(deductions).toHaveLength(1);
    expect(deductions[0].amount).toBe(10);
    expect(deductions[0].newQuantity).toBe(0);
    const after = applyDeductions(inventory, deductions);
    expect(after[0].quantity).toBe(0);
  });

  it('skips ingredients with no matching inventory', () => {
    const m = meal('Soup', [ing('Stock', 2)], 2);
    const entry = { ...entryFor(m), id: 'e1' };
    const { deductions, skipped } = planDeductions(entry, []);
    expect(deductions).toEqual([]);
    expect(skipped).toHaveLength(1);
  });
});

describe('rankCookable + helpers', () => {
  const inventory = [inv('Eggs', 6), inv('Butter', 1)];
  const omelette = meal('Omelette', [ing('Eggs', 3), ing('Butter', 1)]);
  const steak = meal('Steak', [{ ...ing('Steak', 2), category: 'meat' }, ing('Butter', 1)]);

  it('ranks fully-covered meals first and honors filters', () => {
    const ranked = rankCookable([omelette, steak], inventory);
    expect(ranked[0].meal.name).toBe('Omelette');
    expect(rankCookable([omelette, steak], inventory, undefined, 'ready')).toHaveLength(1);
    expect(rankCookable([omelette, steak], inventory, undefined, 'vegetarian').map((s) => s.meal.name)).toEqual(['Omelette']);
    expect(isVegetarian(steak)).toBe(false);
  });

  it('excludes expired inventory from coverage', () => {
    const expired = inv('Eggs', 6, { expiresAt: '2020-01-01' });
    const ranked = rankCookable([omelette], [expired, inv('Butter', 1)]);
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
    expect(weekStartMonday(new Date('2025-06-11T12:00:00Z'))).toBe('2025-06-09');
    expect(weekStartMonday(new Date('2025-06-15T12:00:00Z'))).toBe('2025-06-09');
    expect(shiftWeek('2025-06-09', 1)).toBe('2025-06-16');
    expect(shiftWeek('2025-06-09', -1)).toBe('2025-06-02');
  });

  it('displayQty rounds for display without losing sanity', () => {
    expect(displayQty(0.33)).toBe(0.3);
    expect(displayQty(2.5)).toBe(2.5);
    expect(displayQty(4)).toBe(4);
  });
});
