/**
 * Weekly meal planning + consolidated shopping-list math.
 *
 * Pure functions. The key invariant: requirements are aggregated across the
 * whole plan FIRST, then inventory is subtracted exactly once — so three
 * meals needing 3+2+2 eggs against 4 in stock yields a purchase of 3.
 *
 * Generated list rows are fully replaceable (idempotent regeneration);
 * manual rows are preserved by the store, which only swaps out
 * planner/restock-generated rows. Inventory is never touched by planning —
 * only by an explicit "mark as cooked" confirmation.
 */

import { displayQty, ingredientKey, matchInventory } from './matching';
import { daysUntilExpiry } from './inventory';
import { scaleMeal } from './meals';
import { normalizeIngredient } from './personalization';
import type {
  Category,
  DietaryPrefs,
  InventoryItem,
  Meal,
  MealConsumption,
  MealIngredient,
  MealPlan,
  MealPlanEntry,
  MealSlot,
  ShoppingListItem,
} from './types';
import type { ListDraft } from './shoppingList';
import type { RestockRecommendation } from './personalization';

export const MEAL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const DEFAULT_SLOT_TIME: Record<MealSlot, string> = {
  breakfast: '08:00',
  lunch: '12:30',
  snack: '15:30',
  dinner: '19:00',
};

/** Effective 24-hour "HH:MM" time for a planned meal entry. */
export function entryTime(entry: Pick<MealPlanEntry, 'slot' | 'time'>): string {
  return entry.time ?? DEFAULT_SLOT_TIME[entry.slot];
}

/** Formats 24-hour "HH:MM" into readable 12-hour clock (e.g. "12:30 PM"). */
export function formatTime12h(hhmm: string): string {
  const [hRaw, mRaw] = hhmm.split(':');
  const h = Math.max(0, Math.min(23, Number(hRaw) || 0));
  const m = Math.max(0, Math.min(59, Number(mRaw) || 0));
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** Shifts a 24-hour "HH:MM" time by `deltaMinutes`, clamped within the same day (00:00–23:45). */
export function shiftTimeMinutes(hhmm: string, deltaMinutes: number): string {
  const [hRaw, mRaw] = hhmm.split(':');
  const total = Math.max(
    0,
    Math.min(23 * 60 + 45, (Number(hRaw) || 0) * 60 + (Number(mRaw) || 0) + deltaMinutes),
  );
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// ── week helpers ─────────────────────────────────────────────────────────

/** ISO date (yyyy-mm-dd) of the Monday of `d`'s week. */
export function weekStartMonday(d: Date): string {
  const day = d.getDay(); // 0 Sun … 6 Sat
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diff);
  return monday.toISOString().slice(0, 10);
}

export function shiftWeek(weekStart: string, weeks: number): string {
  const d = new Date(`${weekStart}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + weeks * 7);
  return d.toISOString().slice(0, 10);
}

export function dayDate(weekStart: string, day: number): string {
  const d = new Date(`${weekStart}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + day);
  return d.toISOString().slice(0, 10);
}

export function createPlan(weekStart: string, genId: () => string): MealPlan {
  const now = new Date().toISOString();
  return { id: genId(), weekStart, entries: [], createdAt: now, updatedAt: now };
}

export function planForWeek(plans: MealPlan[], weekStart: string): MealPlan | undefined {
  return plans.find((p) => p.weekStart === weekStart);
}

// ── entry ops (all return a new plan) ────────────────────────────────────

const touch = (p: MealPlan): MealPlan => ({ ...p, updatedAt: new Date().toISOString() });

export function upsertEntry(
  plan: MealPlan,
  entry: Omit<MealPlanEntry, 'id'>,
  genId: () => string,
): MealPlan {
  // Multiple snacks per day are allowed — always append a new snack entry.
  if (entry.slot !== 'snack') {
    const existing = plan.entries.find((e) => e.day === entry.day && e.slot === entry.slot);
    if (existing) {
      return touch({
        ...plan,
        entries: plan.entries.map((e) =>
          e.id === existing.id
            ? { ...entry, time: entry.time ?? e.time, id: e.id, cookedAt: undefined }
            : e,
        ),
      });
    }
  }
  return touch({ ...plan, entries: [...plan.entries, { ...entry, id: genId() }] });
}

export function setEntryTime(plan: MealPlan, entryId: string, time: string): MealPlan {
  return touch({
    ...plan,
    entries: plan.entries.map((e) => (e.id === entryId ? { ...e, time } : e)),
  });
}

export function removeEntry(plan: MealPlan, entryId: string): MealPlan {
  return touch({ ...plan, entries: plan.entries.filter((e) => e.id !== entryId) });
}

export function setEntryServings(plan: MealPlan, entryId: string, servings: number): MealPlan {
  return touch({
    ...plan,
    entries: plan.entries.map((e) =>
      e.id === entryId ? { ...e, servings: Math.max(1, servings) } : e,
    ),
  });
}

export function markEntryCooked(plan: MealPlan, entryId: string, iso: string): MealPlan {
  return touch({
    ...plan,
    entries: plan.entries.map((e) => (e.id === entryId ? { ...e, cookedAt: iso } : e)),
  });
}

// ── requirement aggregation ──────────────────────────────────────────────

export interface PlanRequirement {
  key: string;
  name: string;
  category: Category;
  /** Total needed. */
  quantity: number;
  /** true when any contribution's quantity couldn't be trusted. */
  uncertain: boolean;
  /** Meal names needing this ingredient — user-visible "why". */
  contributions: string[];
}

/**
 * Aggregates ingredient requirements across all (uncooked) plan entries.
 */
export function planRequirements(plan: MealPlan): PlanRequirement[] {
  const out = new Map<string, PlanRequirement>();
  for (const entry of plan.entries) {
    if (entry.cookedAt) continue;
    const scaled = scaleMeal(entry.meal, entry.servings);
    for (const ing of scaled.ingredients) {
      if (ing.optional) continue;
      const key = ingredientKey(ing.name);
      const label = `${entry.meal.name} (${DAY_LABELS[entry.day]} ${entry.slot})`;
      const row = out.get(key);
      if (row) {
        row.quantity += ing.quantity;
        if (!row.contributions.includes(label)) row.contributions.push(label);
      } else {
        out.set(key, {
          key,
          name: ing.name,
          category: ing.category,
          quantity: ing.quantity,
          uncertain: Boolean(ing.uncertain),
          contributions: [label],
        });
      }
    }
  }
  return [...out.values()];
}

// ── consolidated shopping list ───────────────────────────────────────────

/**
 * Plan requirements minus inventory (exactly once), merged with
 * personalized restock suggestions that aren't already covered — returns
 * the drafts for the auto-generated portion of the list. Manual and
 * checked rows are untouched by the caller.
 */
export function generatePlanList(
  plan: MealPlan,
  inventory: InventoryItem[],
  restock: RestockRecommendation[],
  manualNames: Set<string>,
): ListDraft[] {
  const drafts: ListDraft[] = [];
  const emitted = new Set<string>();

  for (const req of planRequirements(plan)) {
    const matched = matchInventory(inventory, req.name);
    let have = 0;
    for (const it of matched) {
      have += it.quantity;
    }
    const missing = Math.max(0, req.quantity - have);
    if (missing <= 0) continue;
    emitted.add(req.key);
    drafts.push({
      name: req.name,
      category: req.category,
      quantity: displayQty(missing),
      source: 'meal',
      reason: req.uncertain
        ? `Confirm amount · ${req.contributions.join(', ')}`
        : req.contributions.join(', '),
      contributions: req.contributions,
    });
  }

  // Personalized restocks that no meal requirement covers and that aren't
  // already manual entries.
  for (const rec of restock) {
    const rkey = normalizeIngredient(rec.name);
    if (emitted.has(rec.key) || emitted.has(rkey) || manualNames.has(rkey)) continue;
    emitted.add(rec.key);
    drafts.push({
      name: rec.name,
      category: rec.category,
      quantity: rec.quantity,
      source: 'restock',
      reason: rec.explanation,
    });
  }
  return drafts;
}

/**
 * Recomputes only the generated portion of the list: keeps manual rows and
 * anything checked, replaces meal/restock rows with fresh drafts — running
 * it twice produces the same list.
 */
export function regenerateList(
  existing: ShoppingListItem[],
  drafts: ListDraft[],
): { keep: ShoppingListItem[]; replace: ShoppingListItem[] } {
  const keep = existing.filter((it) => it.source === 'manual' || it.checked);
  const removed = existing.filter((it) => it.source !== 'manual' && !it.checked);
  return { keep, replace: removed };
}

// ── cook + deduct ────────────────────────────────────────────────────────

export interface Deduction {
  itemId: string;
  itemName: string;
  /** Amount to subtract, in the inventory item's own unit. */
  amount: number;
  newQuantity: number;
}

export interface CookPlan {
  /** Per-inventory-item deductions (clamped ≥ 0). */
  deductions: Deduction[];
  /** Ingredients that matched inventory and will be deducted. */
  willDeduct: { ingredient: MealIngredient; amount: number; itemName: string }[];
  /** Ingredients with no usable inventory match — nothing deducted. */
  skipped: MealIngredient[];
}

/**
 * Computes inventory deductions for a cooked entry (scaled to its planned
 * servings).
 */
export function planDeductions(entry: MealPlanEntry, inventory: InventoryItem[]): CookPlan {
  const scaled = scaleMeal(entry.meal, entry.servings);
  const deductions: Deduction[] = [];
  const willDeduct: CookPlan['willDeduct'] = [];
  const skipped: MealIngredient[] = [];

  for (const ing of scaled.ingredients) {
    if (ing.optional) continue;
    const matches = matchInventory(inventory, ing.name).filter((it) => it.quantity > 0);
    let remaining = ing.quantity;
    let used = false;
    for (const it of matches) {
      if (remaining <= 0) break;
      const amount = Math.min(remaining, it.quantity);
      if (amount <= 0) continue;
      deductions.push({
        itemId: it.id,
        itemName: it.name,
        amount,
        newQuantity: Math.max(0, it.quantity - amount),
      });
      willDeduct.push({ ingredient: ing, amount, itemName: it.name });
      remaining -= amount;
      used = true;
    }
    if (!used) skipped.push(ing);
  }
  return { deductions, willDeduct, skipped };
}

/** Applies deductions to inventory, clamping every quantity at ≥ 0. */
export function applyDeductions(
  inventory: InventoryItem[],
  deductions: Deduction[],
): InventoryItem[] {
  const byId = new Map(deductions.map((d) => [d.itemId, d]));
  return inventory.map((it) => {
    const d = byId.get(it.id);
    return d ? { ...it, quantity: Math.max(0, it.quantity - d.amount) } : it;
  });
}

export function consumptionFor(
  entry: MealPlanEntry,
  batchId: string,
  genId: () => string,
): MealConsumption {
  return {
    id: genId(),
    entryId: entry.id,
    batchId,
    mealName: entry.meal.name,
    servings: entry.servings,
    ingredients: scaleMeal(entry.meal, entry.servings).ingredients,
    cookedAt: new Date().toISOString(),
  };
}

// ── "cook with what you have" ────────────────────────────────────────────

export type CookableFilter =
  | 'ready'
  | 'few-missing'
  | 'under-30'
  | 'expiring'
  | 'protein'
  | 'vegetarian';

export const FILTER_LABELS: Record<CookableFilter, string> = {
  ready: 'Ready to cook',
  'few-missing': 'Missing 1–2',
  'under-30': 'Under 30 min',
  expiring: 'Use expiring',
  protein: 'High protein',
  vegetarian: 'Vegetarian',
};

// App Category has no 'seafood' — the backend vocabulary maps it to 'meat'.
const MEAT_CATS = new Set<Category>(['meat']);
const PROTEIN_CATS = new Set<Category>(['meat', 'dairy']);

export function mealTotalMinutes(m: Meal): number {
  return m.prepMinutes + (m.cookMinutes ?? 0);
}

export function isVegetarian(m: Meal): boolean {
  return !m.ingredients.some((i) => MEAT_CATS.has(i.category));
}

export function isHighProtein(m: Meal): boolean {
  const protein = m.ingredients.filter((i) => PROTEIN_CATS.has(i.category)).length;
  return protein >= 2 || m.ingredients.some((i) => i.category === 'meat');
}

function usesExpiring(m: Meal, inventory: InventoryItem[], withinDays = 3): boolean {
  return m.ingredients.some((ing) =>
    matchInventory(inventory, ing.name).some((it) => {
      const d = daysUntilExpiry(it);
      return d !== null && d >= 0 && d <= withinDays;
    }),
  );
}

export interface CookableSuggestion {
  meal: Meal;
  /** 0–1 share of required ingredients fully or partially in stock. */
  coverage: number;
  missingCount: number;
  usesExpiring: boolean;
}

/**
 * Ranks candidate meals against inventory: coverage first, then fewest
 * missing, then expiry rescue. Expired items (daysUntilExpiry < 0) are
 * excluded from available inventory.
 */
export function rankCookable(
  meals: Meal[],
  inventory: InventoryItem[],
  prefs?: DietaryPrefs,
  filter?: CookableFilter,
): CookableSuggestion[] {
  const usable = inventory.filter(
    (it) => it.quantity > 0 && (daysUntilExpiry(it) ?? 0) >= 0,
  );
  const vegetarian = prefs?.tags.includes('vegetarian') || prefs?.tags.includes('vegan');
  const maxMin = prefs?.maxMinutes;

  const out: CookableSuggestion[] = [];
  for (const meal of meals) {
    const required = meal.ingredients.filter((i) => !i.optional);
    if (required.length === 0) continue;
    const missing = required.filter(
      (ing) => !matchInventory(usable, ing.name).some((it) => it.quantity > 0),
    ).length;
    const coverage = (required.length - missing) / required.length;
    out.push({ meal, coverage, missingCount: missing, usesExpiring: usesExpiring(meal, usable) });
  }

  let ranked = out;
  if (vegetarian) ranked = ranked.filter((s) => isVegetarian(s.meal));
  if (maxMin) ranked = ranked.filter((s) => mealTotalMinutes(s.meal) <= maxMin + 15);

  switch (filter) {
    case 'ready':
      ranked = ranked.filter((s) => s.missingCount === 0);
      break;
    case 'few-missing':
      ranked = ranked.filter((s) => s.missingCount >= 1 && s.missingCount <= 2);
      break;
    case 'under-30':
      ranked = ranked.filter((s) => mealTotalMinutes(s.meal) <= 30);
      break;
    case 'expiring':
      ranked = ranked.filter((s) => s.usesExpiring);
      break;
    case 'protein':
      ranked = ranked.filter((s) => isHighProtein(s.meal));
      break;
    case 'vegetarian':
      ranked = ranked.filter((s) => isVegetarian(s.meal));
      break;
  }

  return ranked.sort(
    (a, b) =>
      b.coverage - a.coverage ||
      a.missingCount - b.missingCount ||
      Number(b.usesExpiring) - Number(a.usesExpiring),
  );
}
