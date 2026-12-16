/**
 * Mock image-recognition data + draft conversion. The UI calls
 * `src/services/recognition.ts`, which wraps this — swap that service for a
 * real backend implementation without touching screens.
 */

import { defaultLocationFor } from './categories';
import type { DetectedItem } from './types';

export const SCAN_SETS: DetectedItem[][] = [
  [
    { name: 'Whole Milk', category: 'dairy', confidence: 0.97, quantity: 1, unit: 'bottle' },
    { name: 'Cheddar Cheese', category: 'dairy', confidence: 0.93, quantity: 1, unit: 'pack' },
    { name: 'Spinach', category: 'produce', confidence: 0.91, quantity: 1, unit: 'bunch' },
    { name: 'Eggs', category: 'dairy', confidence: 0.89, quantity: 6, unit: 'count' },
    { name: 'Greek Yogurt', category: 'dairy', confidence: 0.84, quantity: 2, unit: 'count' },
    { name: 'Tomatoes', category: 'produce', confidence: 0.78, quantity: 3, unit: 'count' },
  ],
  [
    { name: 'Chicken Breast', category: 'meat', confidence: 0.95, quantity: 1, unit: 'pack' },
    { name: 'Broccoli', category: 'produce', confidence: 0.92, quantity: 1, unit: 'bunch' },
    { name: 'Orange Juice', category: 'beverages', confidence: 0.9, quantity: 1, unit: 'bottle' },
    { name: 'Butter', category: 'dairy', confidence: 0.86, quantity: 1, unit: 'pack' },
    { name: 'Bell Peppers', category: 'produce', confidence: 0.8, quantity: 2, unit: 'count' },
  ],
  [
    { name: 'Salmon Fillet', category: 'meat', confidence: 0.94, quantity: 2, unit: 'count' },
    { name: 'Avocados', category: 'produce', confidence: 0.9, quantity: 3, unit: 'count' },
    { name: 'Sourdough Bread', category: 'bakery', confidence: 0.87, quantity: 1, unit: 'pack' },
    { name: 'Frozen Peas', category: 'frozen', confidence: 0.83, quantity: 1, unit: 'pack' },
    { name: 'Hummus', category: 'snacks', confidence: 0.72, quantity: 1, unit: 'pack' },
  ],
];

/** Cycles through canned result sets so consecutive scans differ. */
export function mockScan(scanIndex: number): DetectedItem[] {
  return SCAN_SETS[Math.abs(scanIndex) % SCAN_SETS.length].map((d) => ({ ...d }));
}

/** Converts confirmed detections into inventory drafts. */
export function detectionsToDrafts(detections: DetectedItem[]) {
  return detections.map((d) => ({
    name: d.name,
    category: d.category,
    quantity: d.quantity ?? 1,
    unit: d.unit,
    lowAt: 1,
    location: d.location ?? defaultLocationFor(d.category),
    staple: false,
  }));
}
