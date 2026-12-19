import { describe, expect, it } from 'vitest';

import {
  autocomplete,
  exactMatch,
  inferItemDefaults,
  knownItems,
} from '@/domain/autofill';
import { CATEGORY_META, CATEGORY_ORDER, defaultLocationFor } from '@/domain/categories';
import type {
  IngredientPreference,
  InventoryItem,
  Meal,
  Purchase,
  ScanRecord,
} from '@/domain/types';

const inv = (over: Partial<InventoryItem> = {}): InventoryItem => ({
  id: 'i',
  name: 'Whole Milk',
  category: 'dairy',
  quantity: 1,
  unit: 'bottle',
  lowAt: 1,
  location: 'fridge',
  staple: false,
  addedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

const purchase = (over: Partial<Purchase> = {}): Purchase => ({
  id: 'p',
  name: 'Eggs',
  category: 'dairy',
  quantity: 12,
  unit: 'count',
  purchasedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

const scan = (over: Partial<ScanRecord> = {}): ScanRecord => ({
  id: 's',
  createdAt: '2026-01-01T00:00:00.000Z',
  source: 'camera',
  detections: [
    { name: 'Spinach', category: 'produce', confidence: 0.9, quantity: 1, unit: 'bunch' },
  ],
  ...over,
});

const meal = (over: Partial<Meal> = {}): Meal => ({
  id: 'm',
  name: 'Tacos',
  servings: 2,
  prepMinutes: 15,
  ingredients: [
    { name: 'Tortillas', category: 'bakery', quantity: 1, unit: 'pack' },
  ],
  ...over,
});

const pref = (over: Partial<IngredientPreference> = {}): IngredientPreference => ({
  id: 'pr',
  normalizedName: 'egg',
  displayName: 'Eggs',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

const empty = {
  inventory: [] as InventoryItem[],
  purchases: [] as Purchase[],
  scans: [] as ScanRecord[],
  savedRecipes: [] as Meal[],
  preferences: [] as IngredientPreference[],
};

describe('knownItems', () => {
  it('includes common staples even with no user data', () => {
    const catalog = knownItems(empty);
    const eggs = catalog.find((s) => s.name === 'Eggs');
    expect(eggs?.category).toBe('dairy');
    expect(eggs?.personal).toBe(false);
  });

  it('dedupes across sources and prefers user data over staples', () => {
    const catalog = knownItems({
      ...empty,
      purchases: [purchase({ name: 'Eggs', unit: 'dozen', quantity: 1 })],
    });
    const eggs = catalog.filter((s) => s.key === 'egg');
    expect(eggs).toHaveLength(1);
    expect(eggs[0].unit).toBe('dozen');
    expect(eggs[0].quantity).toBe(1);
    expect(eggs[0].personal).toBe(true);
  });

  it('plural-tolerantly merges variants like Eggs / eggs', () => {
    const catalog = knownItems({
      ...empty,
      inventory: [inv({ name: 'Eggs', category: 'dairy' })],
      purchases: [purchase({ name: 'eggs' })],
    });
    expect(catalog.filter((s) => s.key === 'egg')).toHaveLength(1);
  });

  it('fills unset fields from lower-precedence sources', () => {
    const catalog = knownItems({
      ...empty,
      preferences: [pref({ displayName: 'Eggs', preferredUnit: 'dozen' })],
      purchases: [purchase({ name: 'Eggs', category: 'dairy', quantity: 6 })],
    });
    const eggs = catalog.find((s) => s.key === 'egg');
    expect(eggs?.unit).toBe('dozen'); // preference wins
    expect(eggs?.category).toBe('dairy'); // purchase supplies category
    expect(eggs?.quantity).toBe(6);
  });

  it('collects recipe ingredients and scan detections', () => {
    const catalog = knownItems({ ...empty, savedRecipes: [meal()], scans: [scan()] });
    expect(catalog.find((s) => s.name === 'Tortillas')?.category).toBe('bakery');
    expect(catalog.find((s) => s.name === 'Spinach')?.unit).toBe('bunch');
  });
});

describe('autocomplete', () => {
  const catalog = knownItems({
    ...empty,
    inventory: [inv({ name: 'Almond Butter', category: 'pantry' })],
    purchases: [
      purchase({ name: 'Salted Butter', category: 'dairy' }),
      purchase({ name: 'Bread Crumbs', category: 'bakery', unit: 'pack' }),
    ],
  });

  it('returns nothing for a blank query', () => {
    expect(autocomplete(catalog, '  ')).toEqual([]);
  });

  it('ranks prefix matches above substring matches', () => {
    const results = autocomplete(catalog, 'butter');
    expect(results[0].name).toBe('Butter'); // staple, prefix
    expect(results.map((r) => r.name)).toContain('Almond Butter');
  });

  it('ranks personal items above generic staples on a tie', () => {
    const results = autocomplete(catalog, 'bread');
    const idx = (n: string) => results.findIndex((r) => r.name === n);
    // Both 'Bread Crumbs' (personal) and 'Bread' (staple) prefix-match.
    expect(idx('Bread Crumbs')).toBe(0);
    expect(idx('Bread Crumbs')).toBeLessThan(idx('Bread'));
  });

  it('matches case-insensitively and within words', () => {
    expect(autocomplete(catalog, 'MILK').map((s) => s.name)).toContain('Whole Milk');
  });
});

describe('exactMatch', () => {
  it('finds a catalog entry by normalized name', () => {
    const catalog = knownItems({ ...empty, purchases: [purchase({ name: 'Eggs' })] });
    expect(exactMatch(catalog, '  egg ')?.name).toBe('Eggs');
    expect(exactMatch(catalog, 'not a food')).toBeUndefined();
  });
});

describe('inferItemDefaults', () => {
  it('prefers catalog matches over keyword heuristics', () => {
    const catalog = knownItems({
      ...empty,
      purchases: [purchase({ name: 'Oat Milk', category: 'beverages', unit: 'pack', quantity: 2 })],
    });
    expect(inferItemDefaults('Oat Milk', catalog)).toEqual({
      category: 'beverages',
      unit: 'pack',
      quantity: 2,
    });
  });

  it('infers takeout items and leftovers', () => {
    expect(inferItemDefaults('Pad Thai')).toEqual({ category: 'takeout', unit: 'pack' });
    expect(inferItemDefaults('Leftover Chicken')).toEqual({ category: 'takeout', unit: 'pack' });
    expect(inferItemDefaults('Chipotle Burrito')).toEqual({ category: 'takeout', unit: 'pack' });
    expect(inferItemDefaults('Pepperoni Pizza')).toEqual({ category: 'takeout', unit: 'count' });
    expect(CATEGORY_ORDER).toContain('takeout');
    expect(CATEGORY_META.takeout.label).toBe('Takeout');
    expect(defaultLocationFor('takeout')).toBe('fridge');
  });

  it('infers category and unit across grocery categories and unit cues', () => {
    expect(inferItemDefaults('Oat Milk')).toEqual({ category: 'dairy', unit: 'bottle' });
    expect(inferItemDefaults('Peanut Butter')).toEqual({ category: 'pantry', unit: 'pack' });
    expect(inferItemDefaults('Teriyaki Sauce')).toEqual({ category: 'condiments', unit: 'bottle' });
    expect(inferItemDefaults('Frozen Berries')).toEqual({ category: 'frozen', unit: 'pack' });
    expect(inferItemDefaults('Sparkling Water')).toEqual({ category: 'beverages', unit: 'can' });
    expect(inferItemDefaults('Canned Corn')).toEqual({ category: 'produce', unit: 'can' });
    expect(inferItemDefaults('Spinach')).toEqual({ category: 'produce', unit: 'bunch' });
    expect(inferItemDefaults('Garlic')).toEqual({ category: 'produce', unit: 'clove' });
  });

  it('returns null for blank or unrecognized names', () => {
    expect(inferItemDefaults('   ')).toBeNull();
    expect(inferItemDefaults('Mystery Widget')).toBeNull();
  });
});
