/**
 * Pure shopping-list logic: dedupe, toggle, group, and merge missing meal
 * ingredients. No React imports — unit-testable and backend-portable.
 */

import { CATEGORY_ORDER } from './categories';
import { normalizeName } from './inventory';
import { normalizeIngredient } from './personalization';
import type { Category, ShoppingListItem, ShoppingSource, Unit } from './types';

export type ListDraft = Pick<
  ShoppingListItem,
  'name' | 'category' | 'quantity' | 'unit' | 'source'
> &
  Partial<Pick<ShoppingListItem, 'reason' | 'contributions'>>;

export function createListItem(draft: ListDraft, genId: () => string): ShoppingListItem {
  return {
    ...draft,
    name: draft.name.trim(),
    id: genId(),
    checked: false,
    addedAt: new Date().toISOString(),
  };
}

export interface MergeResult {
  list: ShoppingListItem[];
  /** Items appended as new rows. */
  added: ShoppingListItem[];
  /** Existing rows whose quantity was increased. */
  merged: ShoppingListItem[];
}

/**
 * Adds one item to the list, merging into an existing unchecked row when the
 * normalized name matches. A checked row of the same name is left untouched
 * so a re-added staple still lands on the list.
 */
export function mergeIntoList(
  list: ShoppingListItem[],
  draft: ListDraft,
  genId: () => string,
): MergeResult {
  const key = normalizeName(draft.name);
  const existing = list.find(
    (it) => normalizeName(it.name) === key && !it.checked,
  );
  if (existing) {
    const merged = { ...existing, quantity: existing.quantity + draft.quantity };
    return {
      list: list.map((it) => (it.id === existing.id ? merged : it)),
      added: [],
      merged: [merged],
    };
  }
  const item = createListItem(draft, genId);
  return { list: [...list, item], added: [item], merged: [] };
}

/** Bulk merge — used when a meal contributes several missing ingredients. */
export function mergeAllIntoList(
  list: ShoppingListItem[],
  drafts: ListDraft[],
  genId: () => string,
): MergeResult {
  let current = list;
  const added: ShoppingListItem[] = [];
  const merged: ShoppingListItem[] = [];
  for (const draft of drafts) {
    const result = mergeIntoList(current, draft, genId);
    current = result.list;
    added.push(...result.added);
    merged.push(...result.merged);
  }
  return { list: current, added, merged };
}

export function toggleListItem(list: ShoppingListItem[], id: string): ShoppingListItem[] {
  return list.map((it) => (it.id === id ? { ...it, checked: !it.checked } : it));
}

/** Adjusts list quantity — clamps at 1 (use removeListItem to delete). */
export function adjustListQuantity(
  list: ShoppingListItem[],
  id: string,
  delta: number,
): ShoppingListItem[] {
  return list.map((it) =>
    it.id === id ? { ...it, quantity: Math.max(1, it.quantity + delta) } : it,
  );
}

export function removeListItem(list: ShoppingListItem[], id: string): ShoppingListItem[] {
  return list.filter((it) => it.id !== id);
}

/** Returns checked rows (for purchase history) and the remaining list. */
export function clearChecked(list: ShoppingListItem[]): {
  remaining: ShoppingListItem[];
  checked: ShoppingListItem[];
} {
  return {
    remaining: list.filter((it) => !it.checked),
    checked: list.filter((it) => it.checked),
  };
}

export interface ListSection {
  category: Category;
  label: string;
  items: ShoppingListItem[];
}

/** Unchecked items first, grouped in the store's aisle order. */
export function groupByCategory(
  list: ShoppingListItem[],
  labels: Record<Category, string>,
): ListSection[] {
  const sorted = [...list].sort((a, b) => Number(a.checked) - Number(b.checked));
  const sections: ListSection[] = [];
  for (const category of CATEGORY_ORDER) {
    const items = sorted.filter((it) => it.category === category);
    if (items.length > 0) {
      sections.push({ category, label: labels[category], items });
    }
  }
  return sections;
}

/** Names already on the unchecked list — used to avoid duplicate suggestions. */
export function namesOnList(list: ShoppingListItem[]): Set<string> {
  return new Set(
    list.filter((it) => !it.checked).map((it) => normalizeName(it.name)),
  );
}

/** Normalized ingredient keys on the unchecked list (plural-tolerant). */
export function ingredientKeysOnList(list: ShoppingListItem[]): Set<string> {
  return new Set(
    list.filter((it) => !it.checked).map((it) => normalizeIngredient(it.name)),
  );
}

export function toDraft(
  name: string,
  category: Category,
  quantity: number,
  unit: Unit,
  source: ShoppingSource,
  reason?: string,
): ListDraft {
  return { name, category, quantity, unit, source, reason };
}
