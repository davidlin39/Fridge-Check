/**
 * Realistic seed data for milestone 1. Replaced by Supabase-backed API calls
 * in milestone 2 — shapes mirror the planned API payloads.
 */

import type { InventoryItem, Purchase, ScanRecord, ShoppingListItem } from '@/domain/types';

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const daysFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

export const USER_NAME = 'Alex';

export const SEED_INVENTORY: InventoryItem[] = [
  { id: 'inv-1', name: 'Whole Milk', category: 'dairy', quantity: 1, unit: 'bottle', lowAt: 1, location: 'fridge', staple: true, expiresAt: daysFromNow(2), addedAt: daysAgo(2) },
  { id: 'inv-2', name: 'Eggs', category: 'dairy', quantity: 6, unit: 'count', lowAt: 4, location: 'fridge', staple: true, expiresAt: daysFromNow(9), addedAt: daysAgo(3) },
  { id: 'inv-3', name: 'Greek Yogurt', category: 'dairy', quantity: 2, unit: 'count', lowAt: 2, location: 'fridge', staple: true, expiresAt: daysFromNow(3), addedAt: daysAgo(4) },
  { id: 'inv-4', name: 'Butter', category: 'dairy', quantity: 1, unit: 'pack', lowAt: 1, location: 'fridge', staple: false, expiresAt: daysFromNow(24), addedAt: daysAgo(9) },
  { id: 'inv-5', name: 'Spinach', category: 'produce', quantity: 1, unit: 'bunch', lowAt: 1, location: 'fridge', staple: true, expiresAt: daysFromNow(1), addedAt: daysAgo(1) },
  { id: 'inv-6', name: 'Tomatoes', category: 'produce', quantity: 3, unit: 'count', lowAt: 2, location: 'fridge', staple: false, expiresAt: daysFromNow(4), addedAt: daysAgo(2) },
  { id: 'inv-7', name: 'Avocados', category: 'produce', quantity: 0, unit: 'count', lowAt: 2, location: 'fridge', staple: true, addedAt: daysAgo(6) },
  { id: 'inv-8', name: 'Bell Peppers', category: 'produce', quantity: 2, unit: 'count', lowAt: 1, location: 'fridge', staple: false, expiresAt: daysFromNow(6), addedAt: daysAgo(3) },
  { id: 'inv-9', name: 'Chicken Breast', category: 'meat', quantity: 1, unit: 'pack', lowAt: 1, location: 'fridge', staple: true, expiresAt: daysFromNow(2), addedAt: daysAgo(1) },
  { id: 'inv-10', name: 'Salmon Fillet', category: 'meat', quantity: 0, unit: 'count', lowAt: 1, location: 'freezer', staple: false, addedAt: daysAgo(12) },
  { id: 'inv-11', name: 'Frozen Peas', category: 'frozen', quantity: 2, unit: 'pack', lowAt: 1, location: 'freezer', staple: false, addedAt: daysAgo(15) },
  { id: 'inv-12', name: 'Sourdough Bread', category: 'bakery', quantity: 1, unit: 'pack', lowAt: 1, location: 'pantry', staple: true, expiresAt: daysFromNow(3), addedAt: daysAgo(2) },
  { id: 'inv-13', name: 'Jasmine Rice', category: 'pantry', quantity: 1, unit: 'pack', lowAt: 1, location: 'pantry', staple: true, addedAt: daysAgo(20) },
  { id: 'inv-14', name: 'Penne Pasta', category: 'pantry', quantity: 3, unit: 'pack', lowAt: 1, location: 'pantry', staple: false, addedAt: daysAgo(14) },
  { id: 'inv-15', name: 'Orange Juice', category: 'beverages', quantity: 1, unit: 'bottle', lowAt: 1, location: 'fridge', staple: true, expiresAt: daysFromNow(7), addedAt: daysAgo(2) },
  { id: 'inv-16', name: 'Soy Sauce', category: 'condiments', quantity: 1, unit: 'bottle', lowAt: 1, location: 'pantry', staple: false, addedAt: daysAgo(30) },
];

export const SEED_SHOPPING_LIST: ShoppingListItem[] = [
  { id: 'list-1', name: 'Avocados', category: 'produce', quantity: 3, unit: 'count', checked: false, source: 'restock', reason: 'Out of stock — you usually keep these', addedAt: daysAgo(1) },
  { id: 'list-2', name: 'Cheddar Cheese', category: 'dairy', quantity: 1, unit: 'pack', checked: false, source: 'meal', reason: 'For Salmon Tacos', addedAt: daysAgo(1) },
  { id: 'list-3', name: 'Tortillas', category: 'bakery', quantity: 1, unit: 'pack', checked: false, source: 'meal', reason: 'For Salmon Tacos', addedAt: daysAgo(1) },
  { id: 'list-4', name: 'Paper Towels', category: 'other', quantity: 1, unit: 'pack', checked: true, source: 'manual', reason: 'Added manually', addedAt: daysAgo(2) },
  { id: 'list-5', name: 'Olive Oil', category: 'condiments', quantity: 1, unit: 'bottle', checked: false, source: 'manual', reason: 'Added manually', addedAt: daysAgo(3) },
];

export const SEED_SCANS: ScanRecord[] = [
  {
    id: 'scan-1',
    createdAt: daysAgo(2),
    source: 'camera',
    detections: [
      { name: 'Whole Milk', category: 'dairy', confidence: 0.96, quantity: 1, unit: 'bottle' },
      { name: 'Eggs', category: 'dairy', confidence: 0.9, quantity: 6, unit: 'count' },
      { name: 'Spinach', category: 'produce', confidence: 0.88, quantity: 1, unit: 'bunch' },
    ],
  },
];

export const SEED_PURCHASES: Purchase[] = [
  { id: 'pur-1', name: 'Whole Milk', category: 'dairy', quantity: 1, unit: 'bottle', purchasedAt: daysAgo(2) },
  { id: 'pur-2', name: 'Eggs', category: 'dairy', quantity: 12, unit: 'count', purchasedAt: daysAgo(3) },
  { id: 'pur-3', name: 'Sourdough Bread', category: 'bakery', quantity: 1, unit: 'pack', purchasedAt: daysAgo(2) },
  { id: 'pur-4', name: 'Chicken Breast', category: 'meat', quantity: 1, unit: 'pack', purchasedAt: daysAgo(1) },
  { id: 'pur-5', name: 'Paper Towels', category: 'other', quantity: 1, unit: 'pack', purchasedAt: daysAgo(1) },
];
