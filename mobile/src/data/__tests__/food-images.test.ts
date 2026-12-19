import { describe, expect, it } from 'vitest';

import { foodImage, mealImage } from '@/data/food-images';
import { SEED_INVENTORY } from '@/data/mock';
import { MEAL_CATALOG } from '@/domain/meals';
import { COMMON_STAPLES } from '@/domain/personalization';

describe('foodImage', () => {
  it('resolves an image for every seed inventory item and common staple', () => {
    for (const item of SEED_INVENTORY) {
      expect(foodImage(item.name), `missing image for ${item.name}`).toBeTruthy();
    }
    for (const staple of COMMON_STAPLES) {
      expect(foodImage(staple.name), `missing image for ${staple.name}`).toBeTruthy();
    }
  });

  it('uses exact matching images for previously mismatched or broken items', () => {
    expect(foodImage('Salmon Fillet')).toContain('Salmon');
    expect(foodImage('Frozen Peas')).toContain('Peas');
    expect(foodImage('Soy Sauce')).toContain('Soy%20Sauce');
    expect(foodImage('Hummus')).toContain('Hummus');
  });

  it('handles singular/plural variants and qualified names without mismatches', () => {
    expect(foodImage('Apple')).toContain('Apples');
    expect(foodImage('Peanut Butter')).toContain('Peanut%20Butter');
    expect(foodImage('Organic Baby Spinach')).toBe(foodImage('Spinach'));
    expect(foodImage('Smoked Salmon')).toContain('Salmon');
    expect(foodImage('Mystery Widget')).toBeUndefined();
  });

  it('resolves an image for every catalog meal', () => {
    for (const m of MEAL_CATALOG) {
      expect(mealImage(m.id), `missing image for ${m.id}`).toBeTruthy();
    }
  });
});
