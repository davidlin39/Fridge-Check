import { describe, expect, it } from 'vitest';

import { CATEGORY_META } from '@/domain/categories';
import {
  clearChecked,
  groupByCategory,
  ingredientKeysOnList,
  mergeAllIntoList,
  mergeIntoList,
  namesOnList,
  removeListItem,
  toggleListItem,
  toDraft,
  type ListDraft,
} from '@/domain/shoppingList';
import type { Category, ShoppingListItem } from '@/domain/types';

let n = 0;
const genId = () => `t-${n++}`;

const draft = (over: Partial<ListDraft> = {}): ListDraft => ({
  name: 'Eggs',
  category: 'dairy',
  quantity: 1,
  unit: 'dozen',
  source: 'manual',
  ...over,
});

const item = (over: Partial<ShoppingListItem> = {}): ShoppingListItem => ({
  id: 'x',
  name: 'Eggs',
  category: 'dairy',
  quantity: 1,
  unit: 'dozen',
  checked: false,
  source: 'manual',
  addedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

const labels = Object.fromEntries(
  Object.entries(CATEGORY_META).map(([k, v]) => [k, v.label]),
) as Record<Category, string>;

describe('mergeIntoList', () => {
  it('appends a new unchecked item', () => {
    const { list, added, merged } = mergeIntoList([], draft({ name: 'Eggs' }), genId);
    expect(list).toHaveLength(1);
    expect(added[0].name).toBe('Eggs');
    expect(merged).toHaveLength(0);
    expect(added[0].checked).toBe(false);
  });

  it('merges quantity into an existing unchecked row', () => {
    const start = [item({ id: 'a', name: 'Eggs', quantity: 1 })];
    const { list, merged } = mergeIntoList(start, draft({ name: 'eggs', quantity: 2 }), genId);
    expect(list).toHaveLength(1);
    expect(merged[0].quantity).toBe(3);
  });

  it('does not merge into a checked row — re-adds instead', () => {
    const start = [item({ id: 'a', name: 'Eggs', checked: true })];
    const { list, added } = mergeIntoList(start, draft({ name: 'Eggs' }), genId);
    expect(list).toHaveLength(2);
    expect(added[0].checked).toBe(false);
  });
});

describe('mergeAllIntoList', () => {
  it('dedupes within the incoming batch', () => {
    const { list } = mergeAllIntoList(
      [],
      [draft({ name: 'Eggs' }), draft({ name: 'eggs', quantity: 2 })],
      genId,
    );
    expect(list).toHaveLength(1);
    expect(list[0].quantity).toBe(3);
  });
});

describe('toggleListItem / removeListItem / clearChecked', () => {
  it('toggles checked state', () => {
    const result = toggleListItem([item({ id: 'a' })], 'a');
    expect(result[0].checked).toBe(true);
    expect(toggleListItem(result, 'a')[0].checked).toBe(false);
  });

  it('removes by id', () => {
    const result = removeListItem([item({ id: 'a' }), item({ id: 'b' })], 'a');
    expect(result.map((i) => i.id)).toEqual(['b']);
  });

  it('clearChecked splits checked from remaining', () => {
    const { remaining, checked } = clearChecked([
      item({ id: 'a', checked: true }),
      item({ id: 'b' }),
    ]);
    expect(remaining.map((i) => i.id)).toEqual(['b']);
    expect(checked.map((i) => i.id)).toEqual(['a']);
  });
});

describe('groupByCategory', () => {
  it('orders sections by aisle order and unchecked items first', () => {
    const list = [
      item({ id: 'a', name: 'Chips', category: 'snacks' }),
      item({ id: 'b', name: 'Spinach', category: 'produce', checked: true }),
      item({ id: 'c', name: 'Milk', category: 'dairy' }),
      item({ id: 'd', name: 'Apples', category: 'produce' }),
    ];
    const sections = groupByCategory(list, labels);
    expect(sections.map((s) => s.category)).toEqual(['produce', 'dairy', 'snacks']);
    expect(sections[0].items.map((i) => i.name)).toEqual(['Apples', 'Spinach']);
    expect(sections[0].label).toBe('Produce');
  });
});

describe('namesOnList', () => {
  it('excludes checked rows so bought staples can be re-suggested', () => {
    const names = namesOnList([item({ name: 'Eggs' }), item({ name: 'Milk', checked: true })]);
    expect(names.has('eggs')).toBe(true);
    expect(names.has('milk')).toBe(false);
  });
});

describe('ingredientKeysOnList', () => {
  it('normalizes plurals and excludes checked items', () => {
    const keys = ingredientKeysOnList([
      item({ name: 'Cherry Tomatoes' }),
      item({ name: 'Broccoli' }),
      item({ name: 'Garlic', checked: true }),
    ]);
    expect(keys.has('cherry tomato')).toBe(true);
    expect(keys.has('broccoli')).toBe(true);
    expect(keys.has('garlic')).toBe(false);
  });
});

describe('toDraft', () => {
  it('builds a draft with the given source', () => {
    expect(toDraft('Tortillas', 'bakery', 1, 'pack', 'meal')).toEqual({
      name: 'Tortillas',
      category: 'bakery',
      quantity: 1,
      unit: 'pack',
      source: 'meal',
    });
  });
});
