import { describe, expect, it } from 'vitest';

import {
  addInventoryItem,
  adjustQuantity,
  createInventoryItem,
  findByName,
  removeInventoryItem,
  restockSuggestions,
  stockStatus,
  updateInventoryItem,
  type InventoryDraft,
} from '@/domain/inventory';
import type { InventoryItem } from '@/domain/types';

let n = 0;
const genId = () => `t-${n++}`;

const draft = (over: Partial<InventoryDraft> = {}): InventoryDraft => ({
  name: 'Whole Milk',
  category: 'dairy',
  quantity: 1,
  unit: 'bottle',
  lowAt: 1,
  location: 'fridge',
  staple: false,
  ...over,
});

const item = (over: Partial<InventoryItem> = {}): InventoryItem => ({
  id: 'x',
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

describe('stockStatus', () => {
  it('is out at zero, low at or below threshold, in-stock above', () => {
    expect(stockStatus({ quantity: 0, lowAt: 1 })).toBe('out');
    expect(stockStatus({ quantity: 1, lowAt: 1 })).toBe('low');
    expect(stockStatus({ quantity: 4, lowAt: 4 })).toBe('low');
    expect(stockStatus({ quantity: 5, lowAt: 4 })).toBe('in-stock');
  });
});

describe('createInventoryItem', () => {
  it('trims the name and defaults lowAt to 1', () => {
    const created = createInventoryItem(draft({ name: '  Eggs  ', lowAt: undefined }), genId);
    expect(created.name).toBe('Eggs');
    expect(created.lowAt).toBe(1);
    expect(created.id).toBeTruthy();
    expect(created.addedAt).toBeTruthy();
  });
});

describe('addInventoryItem', () => {
  it('appends a new item', () => {
    const result = addInventoryItem([], draft({ name: 'Eggs' }), genId);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Eggs');
  });

  it('merges quantity when name and location match (case-insensitive)', () => {
    const start = [item({ id: 'a', name: 'Whole Milk', quantity: 1 })];
    const result = addInventoryItem(
      start,
      draft({ name: 'whole  milk', quantity: 2 }),
      genId,
    );
    expect(result).toHaveLength(1);
    expect(result[0].quantity).toBe(3);
  });

  it('does not merge across different locations', () => {
    const start = [item({ id: 'a', name: 'Whole Milk', location: 'fridge' })];
    const result = addInventoryItem(
      start,
      draft({ name: 'Whole Milk', location: 'pantry' }),
      genId,
    );
    expect(result).toHaveLength(2);
  });
});

describe('updateInventoryItem / removeInventoryItem', () => {
  it('patches fields on the matching item', () => {
    const result = updateInventoryItem([item({ id: 'a' })], 'a', { quantity: 5 });
    expect(result[0].quantity).toBe(5);
  });

  it('removes by id', () => {
    const result = removeInventoryItem([item({ id: 'a' }), item({ id: 'b' })], 'a');
    expect(result.map((i) => i.id)).toEqual(['b']);
  });
});

describe('adjustQuantity', () => {
  it('applies deltas and clamps at zero', () => {
    const start = [item({ id: 'a', quantity: 2 })];
    expect(adjustQuantity(start, 'a', 3)[0].quantity).toBe(5);
    expect(adjustQuantity(start, 'a', -10)[0].quantity).toBe(0);
  });
});

describe('findByName', () => {
  it('matches normalized names', () => {
    const items = [item({ name: 'Greek Yogurt' })];
    expect(findByName(items, '  greek   yogurt ')?.id).toBe('x');
    expect(findByName(items, 'butter')).toBeUndefined();
  });
});

describe('restockSuggestions', () => {
  it('suggests staples that are low or out, with sensible quantities', () => {
    const items = [
      item({ id: 'a', name: 'Eggs', quantity: 0, lowAt: 4, staple: true }),
      item({ id: 'b', name: 'Milk', quantity: 1, lowAt: 2, staple: true }),
      item({ id: 'c', name: 'Rice', quantity: 5, lowAt: 1, staple: true }),
      item({ id: 'd', name: 'Chips', quantity: 0, lowAt: 1, staple: false }),
    ];
    const suggestions = restockSuggestions(items);
    expect(suggestions.map((s) => s.name)).toEqual(['Eggs', 'Milk']);
    expect(suggestions[0].reason).toBe('out');
    expect(suggestions[0].quantity).toBe(5); // lowAt + 1
    expect(suggestions[1].reason).toBe('low');
    expect(suggestions[1].quantity).toBe(2); // lowAt + 1 - quantity
  });
});
