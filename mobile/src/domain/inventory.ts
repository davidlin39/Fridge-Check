/**
 * Pure inventory logic — no React imports so this can be unit-tested and
 * later shared with (or ported to) the backend.
 */

import type { InventoryItem, StockStatus } from './types';

export type InventoryDraft = Omit<InventoryItem, 'id' | 'addedAt' | 'lowAt'> & {
  id?: string;
  addedAt?: string;
  lowAt?: number;
};

export function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function stockStatus(item: Pick<InventoryItem, 'quantity' | 'lowAt'>): StockStatus {
  if (item.quantity <= 0) return 'out';
  if (item.quantity <= item.lowAt) return 'low';
  return 'in-stock';
}

export function createInventoryItem(
  draft: InventoryDraft,
  genId: () => string,
): InventoryItem {
  return {
    ...draft,
    id: draft.id ?? genId(),
    name: draft.name.trim(),
    lowAt: draft.lowAt ?? 1,
    addedAt: draft.addedAt ?? new Date().toISOString(),
  };
}

/**
 * Adds an item, merging quantity into an existing entry when the normalized
 * name and storage location match.
 */
export function addInventoryItem(
  items: InventoryItem[],
  draft: InventoryDraft,
  genId: () => string,
): InventoryItem[] {
  const key = normalizeName(draft.name);
  const existing = items.find(
    (it) => normalizeName(it.name) === key && it.location === draft.location,
  );
  if (existing) {
    return items.map((it) =>
      it.id === existing.id
        ? { ...it, quantity: it.quantity + draft.quantity, category: draft.category, unit: draft.unit }
        : it,
    );
  }
  return [...items, createInventoryItem(draft, genId)];
}

export function updateInventoryItem(
  items: InventoryItem[],
  id: string,
  patch: Partial<Omit<InventoryItem, 'id'>>,
): InventoryItem[] {
  return items.map((it) => (it.id === id ? { ...it, ...patch } : it));
}

export function removeInventoryItem(items: InventoryItem[], id: string): InventoryItem[] {
  return items.filter((it) => it.id !== id);
}

/** Quantity is clamped at zero; status is always derived, never stored. */
export function adjustQuantity(
  items: InventoryItem[],
  id: string,
  delta: number,
): InventoryItem[] {
  return items.map((it) =>
    it.id === id ? { ...it, quantity: Math.max(0, it.quantity + delta) } : it,
  );
}

export function findByName(items: InventoryItem[], name: string): InventoryItem | undefined {
  const key = normalizeName(name);
  return items.find((it) => normalizeName(it.name) === key);
}

/** Days until expiry — negative means already expired; null when unknown. */
export function daysUntilExpiry(item: Pick<InventoryItem, 'expiresAt'>, now = new Date()): number | null {
  if (!item.expiresAt) return null;
  const ms = new Date(item.expiresAt).getTime() - now.getTime();
  return Math.ceil(ms / 86_400_000);
}

/**
 * Items with a known expiry date, expired first, then soonest — limited to
 * items expiring within `withinDays` (or already expired).
 */
export function expiringSoon(
  items: InventoryItem[],
  withinDays = 4,
  now = new Date(),
): { item: InventoryItem; daysLeft: number }[] {
  return items
    .map((item) => ({ item, daysLeft: daysUntilExpiry(item, now) }))
    .filter(
      (row): row is { item: InventoryItem; daysLeft: number } =>
        row.daysLeft !== null && row.daysLeft <= withinDays && row.item.quantity > 0,
    )
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

export interface RestockSuggestion {
  name: string;
  category: InventoryItem['category'];
  unit: InventoryItem['unit'];
  quantity: number;
  reason: 'low' | 'out' | 'usually-stocked';
}

/**
 * Staples that are low or out of stock — plus staples the user historically
 * keeps but that are missing from the current inventory.
 */
export function restockSuggestions(items: InventoryItem[]): RestockSuggestion[] {
  const suggestions: RestockSuggestion[] = [];
  for (const it of items) {
    if (!it.staple) continue;
    const status = stockStatus(it);
    if (status === 'out') {
      suggestions.push({
        name: it.name,
        category: it.category,
        unit: it.unit,
        quantity: Math.max(1, it.lowAt + 1),
        reason: 'out',
      });
    } else if (status === 'low') {
      suggestions.push({
        name: it.name,
        category: it.category,
        unit: it.unit,
        quantity: it.lowAt + 1 - it.quantity,
        reason: 'low',
      });
    }
  }
  return suggestions;
}
