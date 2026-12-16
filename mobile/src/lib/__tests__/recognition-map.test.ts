import { describe, expect, it } from 'vitest';

import {
  mapBackendDetection,
  mapBackendDetections,
  mapBackendRecipe,
  mapCategory,
  mapUnit,
} from '@/lib/recognition-map';

const det = (over: Record<string, unknown>) => ({
  name: 'Milk',
  category: 'dairy',
  quantity: 1,
  unit: 'bottle',
  confidence: 0.9,
  location: 'fridge',
  requires_confirmation: false,
  ...over,
});

describe('category mapping', () => {
  it('maps the backend vocabulary onto app categories', () => {
    expect(mapCategory('dairy')).toBe('dairy');
    expect(mapCategory('vegetables')).toBe('produce');
    expect(mapCategory('fruits')).toBe('produce');
    expect(mapCategory('grains')).toBe('pantry');
    expect(mapCategory('frozen_foods')).toBe('frozen');
    expect(mapCategory('seafood')).toBe('meat');
    expect(mapCategory('nonsense')).toBe('other');
  });
});

describe('unit mapping', () => {
  it('passes through known units and falls back to count', () => {
    expect(mapUnit('bottle')).toBe('bottle');
    expect(mapUnit('cup')).toBe('cup');
    expect(mapUnit('handful')).toBe('count');
    expect(mapUnit(null)).toBe('count');
  });
});

describe('detection mapping', () => {
  it('passes through a clean detection', () => {
    const d = mapBackendDetection(det({}));
    expect(d).toMatchObject({
      name: 'Milk',
      category: 'dairy',
      quantity: 1,
      unit: 'bottle',
      location: 'fridge',
      requiresConfirmation: false,
    });
  });

  it('keeps null quantities and flags them for confirmation', () => {
    const d = mapBackendDetection(det({ quantity: null, unit: null }));
    expect(d?.quantity).toBeNull();
    expect(d?.requiresConfirmation).toBe(true);
  });

  it('clamps confidence and drops nameless items', () => {
    expect(mapBackendDetection(det({ confidence: 7 }))?.confidence).toBe(1);
    expect(mapBackendDetection(det({ name: ' ' }))).toBeNull();
  });

  it('drops unknown storage locations', () => {
    expect(mapBackendDetection(det({ location: 'unknown' }))?.location).toBeUndefined();
  });

  it('dedupes by normalized name', () => {
    const list = mapBackendDetections([
      det({}),
      det({ name: 'milk', quantity: 2 }),
      det({ name: 'Eggs', category: 'dairy' }),
    ]);
    expect(list).toHaveLength(2);
    expect(list[0].name).toBe('Milk');
  });
});

describe('recipe mapping', () => {
  it('builds a Meal and reports inferred fields', () => {
    const result = mapBackendRecipe({
      name: 'Soup',
      name_inferred: true,
      servings: null,
      servings_inferred: true,
      ingredients: [
        { name: 'Tomatoes', quantity: 6, unit: 'count', inferred: false },
        { name: 'Salt', quantity: null, unit: null, inferred: true },
      ],
      instructions: ['Boil.', 'Serve.'],
    });
    expect(result.meal.name).toBe('Soup');
    expect(result.meal.servings).toBe(4);
    expect(result.meal.ingredients).toHaveLength(2);
    expect(result.meal.ingredients[1].quantity).toBe(1);
    expect(result.inferredFields).toEqual(
      expect.arrayContaining(['recipe name', 'servings', 'some ingredient amounts']),
    );
    expect(result.instructions).toHaveLength(2);
  });
});
