/**
 * Predictive restocking & consumption intelligence — Phase 7.
 *
 * Pure, deterministic, offline. No AI calls. Inputs are the app state plus
 * a `now` so tests are reproducible.
 *
 * Model
 * ─────
 * A single event stream (`deriveEvents`) unifies what the app already
 * records — purchases, cooked-meal consumptions, confirmed scans — with
 * explicit `inventory_events` (corrections, discards, removals). Stored
 * events win dedupe on (kind, sourceId, key), so cooking a meal is never
 * double-counted when both the consumption row and the event row exist.
 *
 * Consumption rate: EWMA over per-interval rates. For consecutive
 * 'consumed' events at t₀,t₁ with quantity q₁, the interval rate is
 * q₁/(t₁−t₀) in base units/day; the rate smooths with `alpha` (0.3).
 * Unobserved days never count as zero consumption — only intervals bounded
 * by real events feed the average.
 *
 * Two distinct forecasts are kept separate:
 *   - depletion:    daysRemaining = stock / dailyRate  (consumption-driven)
 *   - replenishment: nextPurchaseAt = lastBuy + avgPurchaseInterval
 *                    (cadence-driven fallback when consumption is sparse)
 *
 * Upcoming meals simulate chronologically; on each planned day the draw is
 * max(meal requirement, baseline use for the gap) so planned meals stand in
 * for baseline usage rather than stacking on top of it (no double-count).
 * Cooked entries are excluded.
 */

import { convertQuantity, displayQty, ingredientKey, toBase, fromBase } from './matching';
import { dayDate } from './planner';
import type {
  Category,
  InventoryEvent,
  InventoryItem,
  MealConsumption,
  MealPlan,
  PredictionPrefs,
  PredictionSnapshot,
  Purchase,
  ScanRecord,
  ShoppingListItem,
  Unit,
} from './types';

export const DAY_MS = 86_400_000;

export interface PredictionConfig {
  /** EWMA smoothing for interval consumption rates. */
  alpha: number;
  /** How far back events count toward rates. */
  historyDays: number;
  /** How far ahead shortage forecasts look. */
  horizonDays: number;
}

export const DEFAULT_PREDICTION: PredictionConfig = {
  alpha: 0.3,
  historyDays: 90,
  horizonDays: 14,
};

export const DEFAULT_PREDICTION_PREFS: PredictionPrefs = {
  shoppingDays: [6], // Saturday
  coverageDays: 7,
  reminderDays: 3,
  safetyDays: 0,
  autoSuggest: true,
  notificationsEnabled: false,
};

// ── event derivation ─────────────────────────────────────────────────────

function eventDedupeId(e: Pick<InventoryEvent, 'kind' | 'sourceId' | 'key'>): string {
  return `${e.kind}:${e.sourceId ?? ''}:${e.key}`;
}

/**
 * Unifies stored `inventory_events` with events derivable from purchases,
 * consumptions, and scans. A stored event suppresses its derived twin via
 * (kind, sourceId, key), so a cooked meal or checkout is never counted
 * twice. Absence from a scan is never recorded — only positive sightings.
 */
export function deriveEvents(args: {
  purchases: Purchase[];
  consumptions: MealConsumption[];
  scans: ScanRecord[];
  events: InventoryEvent[];
}): InventoryEvent[] {
  const out = [...args.events];
  const seen = new Set(out.map(eventDedupeId));
  const add = (e: InventoryEvent) => {
    const id = eventDedupeId(e);
    if (seen.has(id)) return;
    seen.add(id);
    out.push(e);
  };

  for (const p of args.purchases) {
    add({
      id: `derived:purchase:${p.id}`,
      key: ingredientKey(p.name),
      name: p.name,
      kind: 'purchased',
      quantity: p.quantity,
      unit: p.unit,
      // Row-scoped so two same-ingredient rows in a batch both count.
      sourceId: `${p.batchId ?? 'single'}:${p.id}`,
      at: p.purchasedAt,
    });
  }
  for (const c of args.consumptions) {
    for (const ing of c.ingredients) {
      if (ing.optional) continue;
      add({
        id: `derived:consumed:${c.id}:${ingredientKey(ing.name)}`,
        key: ingredientKey(ing.name),
        name: ing.name,
        kind: 'consumed',
        quantity: ing.quantity,
        unit: ing.unit,
        sourceId: `${c.batchId}:${ingredientKey(ing.name)}`,
        at: c.cookedAt,
      });
    }
  }
  for (const s of args.scans) {
    if (s.source !== 'camera' && s.source !== 'library') continue;
    for (const d of s.detections) {
      add({
        id: `derived:observed:${s.id}:${ingredientKey(d.name)}`,
        key: ingredientKey(d.name),
        name: d.name,
        kind: 'observed',
        quantity: d.quantity ?? undefined,
        unit: d.unit,
        sourceId: `${s.id}:${ingredientKey(d.name)}`,
        at: s.createdAt,
      });
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

// ── consumption rate (EWMA over intervals) ───────────────────────────────

export interface RateEstimate {
  /** Smoothed consumption in base units/day (g, ml, or each). */
  dailyRateBase: number;
  weeklyRateBase: number;
  /** Consumption intervals observed (events − 1). */
  intervals: number;
  eventCount: number;
  /** Days between first and last consumption event. */
  spanDays: number;
  /** Coefficient of variation of the interval rates (0 = steady). */
  variability: number;
  firstAt: string;
  lastAt: string;
}

/**
 * EWMA consumption rate for one ingredient. Needs ≥2 'consumed' events
 * (≥1 real interval); returns null otherwise — a single cook says nothing
 * about pace. Days between events are never treated as confirmed-zero.
 */
export function consumptionRate(
  events: InventoryEvent[],
  key: string,
  now: Date,
  config: PredictionConfig = DEFAULT_PREDICTION,
): RateEstimate | null {
  const cutoff = now.getTime() - config.historyDays * DAY_MS;
  const ev = events
    .filter(
      (e) =>
        e.key === key &&
        e.kind === 'consumed' &&
        e.quantity !== undefined &&
        e.unit !== undefined &&
        e.quantity > 0 &&
        new Date(e.at).getTime() >= cutoff,
    )
    .sort((a, b) => a.at.localeCompare(b.at));

  if (ev.length < 2) return null;

  const rates: number[] = [];
  for (let i = 1; i < ev.length; i++) {
    const gapDays = Math.max(
      0.25, // same-day consumption is a burst, not an infinite rate
      (new Date(ev[i].at).getTime() - new Date(ev[i - 1].at).getTime()) / DAY_MS,
    );
    rates.push(toBase(ev[i].quantity!, ev[i].unit!) / gapDays);
  }

  let rate = rates[0];
  for (let i = 1; i < rates.length; i++) {
    rate = config.alpha * rates[i] + (1 - config.alpha) * rate;
  }

  const mean = rates.reduce((a, r) => a + r, 0) / rates.length;
  const variance = rates.reduce((a, r) => a + (r - mean) ** 2, 0) / rates.length;
  const spanDays =
    (new Date(ev[ev.length - 1].at).getTime() - new Date(ev[0].at).getTime()) / DAY_MS;

  return {
    dailyRateBase: rate,
    weeklyRateBase: rate * 7,
    intervals: rates.length,
    eventCount: ev.length,
    spanDays,
    variability: mean > 0 ? Math.sqrt(variance) / mean : 0,
    firstAt: ev[0].at,
    lastAt: ev[ev.length - 1].at,
  };
}

// ── purchase cadence (replenishment fallback) ────────────────────────────

export interface PurchaseCadence {
  /** Mean days between distinct purchase batches. */
  intervalDays: number;
  batches: number;
  lastAt: string;
  /** Predicted next purchase date (ISO). */
  nextPurchaseAt: string;
}

/**
 * Average interval between distinct purchase batches for an ingredient —
 * a replenishment signal, kept separate from depletion: buying every 7
 * days is cadence, not proof the item is gone.
 */
export function purchaseCadence(
  key: string,
  purchases: Purchase[],
  now: Date,
): PurchaseCadence | null {
  const days = [
    ...new Set(
      purchases
        .filter((p) => ingredientKey(p.name) === key)
        .map((p) => new Date(p.purchasedAt).setHours(0, 0, 0, 0)),
    ),
  ].sort((a, b) => a - b);
  if (days.length < 2) return null;

  const intervals: number[] = [];
  for (let i = 1; i < days.length; i++) intervals.push((days[i] - days[i - 1]) / DAY_MS);
  const intervalDays = intervals.reduce((a, d) => a + d, 0) / intervals.length;
  const lastAt = new Date(days[days.length - 1]).toISOString();
  return {
    intervalDays,
    batches: days.length,
    lastAt,
    nextPurchaseAt: new Date(days[days.length - 1] + intervalDays * DAY_MS).toISOString(),
  };
}

// ── per-ingredient prediction ────────────────────────────────────────────

export type PredictionConfidence = 'high' | 'medium' | 'low' | 'insufficient';

export interface MealShortage {
  /** ISO date of the earliest plan day the balance goes negative. */
  at: string;
  mealName: string;
  /** How much is short, in the prediction's display unit. */
  shortBy: number;
}

export interface IngredientPrediction {
  key: string;
  name: string;
  category: Category;
  unit: Unit;
  /** Stock on hand in `unit`; null with no inventory row. */
  currentQty: number | null;
  /** Smoothed consumption in `unit`/day; null when unmeasurable. */
  dailyRate: number | null;
  /** currentQty / dailyRate — consumption-driven depletion. */
  daysRemaining: number | null;
  /** ISO timestamp of predicted depletion. */
  depletionAt: string | null;
  /** Cadence-driven "you'll probably buy again" date — NOT depletion. */
  nextPurchaseAt: string | null;
  /** Earliest date a planned meal can't be covered. */
  shortage: MealShortage | null;
  /** Suggested purchase quantity in `unit` for the configured coverage. */
  suggestedQty: number;
  confidence: PredictionConfidence;
  /** Human-readable basis — never a probability. */
  explanation: string;
}

interface UpcomingDraw {
  /** ISO date (yyyy-mm-dd). */
  date: string;
  /** Requirement in base units. */
  base: number;
  mealName: string;
}

/** Uncooked plan entries dated today-or-later, per key, chronological. */
function upcomingDraws(
  plans: MealPlan[],
  key: string,
  invUnit: Unit,
  todayIso: string,
): UpcomingDraw[] {
  const draws = new Map<string, { base: number; meals: string[] }>();
  for (const plan of plans) {
    for (const entry of plan.entries) {
      if (entry.cookedAt) continue;
      const date = dayDate(plan.weekStart, entry.day);
      if (date < todayIso) continue; // stale uncooked entries aren't forecasts
      const factor = entry.servings / Math.max(1, entry.meal.servings);
      for (const ing of entry.meal.ingredients) {
        if (ing.optional || ingredientKey(ing.name) !== key) continue;
        const base = toBase(ing.quantity * factor, ing.unit);
        // Incompatible units can't draw against this balance — note via
        // zero-base skip; availability UI already flags 'uncertain'.
        if (!Number.isFinite(base) || base <= 0) continue;
        if (convertQuantity(1, ing.unit, invUnit) === null) continue;
        const row = draws.get(date) ?? { base: 0, meals: [] };
        row.base += base;
        if (!row.meals.includes(entry.meal.name)) row.meals.push(entry.meal.name);
        draws.set(date, row);
      }
    }
  }
  return [...draws.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({ date, base: v.base, mealName: v.meals.join(', ') }));
}

/**
 * Chronological simulation: at each planned day the ingredient loses the
 * larger of (that day's meal requirement, baseline use over the gap) —
 * planned meals stand in for everyday use instead of stacking on it.
 * Returns the first day the balance can't cover, or null.
 */
export function earliestMealShortage(
  balanceBase: number,
  dailyRateBase: number | null,
  draws: UpcomingDraw[],
  todayIso: string,
  invUnit: Unit,
): MealShortage | null {
  let balance = balanceBase;
  let prev = todayIso;
  for (const draw of draws) {
    const gap = Math.max(
      0,
      (new Date(`${draw.date}T00:00:00Z`).getTime() -
        new Date(`${prev}T00:00:00Z`).getTime()) / DAY_MS,
    );
    const baseline = (dailyRateBase ?? 0) * gap;
    balance -= Math.max(draw.base, baseline);
    if (balance < -0.001) {
      return {
        at: draw.date,
        mealName: draw.mealName,
        shortBy: displayQty(fromBase(Math.abs(balance), invUnit)),
      };
    }
    prev = draw.date;
  }
  return null;
}

function confidenceFor(args: {
  rate: RateEstimate | null;
  cadence: PurchaseCadence | null;
  hasStock: boolean;
  now: Date;
}): PredictionConfidence {
  const { rate, cadence } = args;
  if (!rate && !cadence) return 'insufficient';
  let score = 0;
  if (rate) {
    score += rate.intervals >= 3 ? 2 : 1;
    score += rate.spanDays >= 21 ? 2 : rate.spanDays >= 7 ? 1 : 0;
    score += rate.variability <= 0.4 ? 1 : rate.variability <= 0.8 ? 0.5 : 0;
    const staleDays = (args.now.getTime() - new Date(rate.lastAt).getTime()) / DAY_MS;
    score += staleDays <= 14 ? 1 : 0;
  }
  if (cadence) score += cadence.batches >= 3 ? 1 : 0.5;
  // Sources agreeing (weekly use vs. weekly purchase cadence within 2×).
  if (rate && cadence) {
    const cadenceWeekly = cadence.batches >= 2 ? 7 / cadence.intervalDays : 0;
    const agreed =
      cadenceWeekly > 0 &&
      rate.weeklyRateBase > 0 &&
      rate.weeklyRateBase / cadenceWeekly < 2 &&
      cadenceWeekly / rate.weeklyRateBase < 2;
    if (agreed) score += 1;
  }
  if (score >= 5) return 'high';
  if (score >= 3) return 'medium';
  return 'low';
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Full per-ingredient forecast. `unit` is the display unit (inventory's
 * own, else the last-seen event unit); all math happens in base units.
 */
export function predictIngredients(args: {
  inventory: InventoryItem[];
  purchases: Purchase[];
  consumptions: MealConsumption[];
  scans: ScanRecord[];
  events: InventoryEvent[];
  plans: MealPlan[];
  list: ShoppingListItem[];
  prefs: PredictionPrefs;
  now?: Date;
  config?: PredictionConfig;
}): IngredientPrediction[] {
  const cfg = args.config ?? DEFAULT_PREDICTION;
  const now = args.now ?? new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const events = deriveEvents(args);

  const keys = new Map<string, string>();
  const addKey = (name: string) => {
    const k = ingredientKey(name);
    if (k && !keys.has(k)) keys.set(k, name);
  };
  for (const it of args.inventory) addKey(it.name);
  for (const e of events) addKey(e.name);
  for (const p of args.purchases) addKey(p.name);

  const out: IngredientPrediction[] = [];
  for (const [key, rawName] of keys) {
    const invItems = args.inventory.filter((it) => ingredientKey(it.name) === key);
    const invItem = invItems[0];
    const unit: Unit = invItem?.unit ?? lastEventUnit(events, key) ?? 'count';
    const name = invItem?.name ?? rawName;
    const category: Category = invItem?.category ?? lastEventCategory(args, key) ?? 'other';

    // Stock on hand, converted into the display unit.
    let currentQty: number | null = null;
    if (invItems.length) {
      currentQty = 0;
      for (const it of invItems) {
        const q = convertQuantity(it.quantity, it.unit, unit);
        if (q === null) {
          currentQty = null; // mixed incompatible units — can't total
          break;
        }
        currentQty += q;
      }
    }

    const rate = consumptionRate(events, key, now, cfg);
    const dailyRate = rate ? fromBase(rate.dailyRateBase, unit) : null;
    const cadence = purchaseCadence(key, args.purchases, now);

    const balanceBase =
      currentQty !== null ? toBase(currentQty, unit) : 0;
    const draws = upcomingDraws(args.plans, key, unit, todayIso);
    const shortage =
      invItems.length > 0
        ? earliestMealShortage(balanceBase, rate?.dailyRateBase ?? null, draws, todayIso, unit)
        : draws.length
          ? { at: draws[0].date, mealName: draws[0].mealName, shortBy: displayQty(fromBase(draws[0].base, unit)) }
          : null;

    const daysRemaining =
      dailyRate && dailyRate > 0 && currentQty !== null ? currentQty / dailyRate : null;
    const depletionAt =
      daysRemaining !== null ? new Date(now.getTime() + daysRemaining * DAY_MS).toISOString() : null;

    // Suggested purchase: cover coverageDays + safetyDays minus stock and
    // whatever's already on the unchecked list.
    let suggestedQty = 0;
    if (dailyRate && dailyRate > 0) {
      const needed = dailyRate * (args.prefs.coverageDays + args.prefs.safetyDays);
      const onList = args.list
        .filter((it) => !it.checked && ingredientKey(it.name) === key)
        .reduce((a, it) => a + (convertQuantity(it.quantity, it.unit, unit) ?? 0), 0);
      suggestedQty = Math.max(0, needed - (currentQty ?? 0) - onList);
    } else if (cadence && (currentQty === null || currentQty <= 0)) {
      suggestedQty = 1; // cadence-only restock — minimal honest suggestion
    }

    out.push({
      key,
      name,
      category,
      unit,
      currentQty,
      dailyRate,
      daysRemaining,
      depletionAt,
      nextPurchaseAt: cadence?.nextPurchaseAt ?? null,
      shortage,
      suggestedQty: displayQty(suggestedQty),
      confidence: confidenceFor({ rate, cadence, hasStock: invItems.length > 0, now }),
      explanation: explainPrediction({ rate, cadence, shortage, daysRemaining, name, unit }),
    });
  }
  return out;
}

function lastEventUnit(events: InventoryEvent[], key: string): Unit | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].key === key && events[i].unit) return events[i].unit;
  }
  return undefined;
}

function lastEventCategory(
  args: { purchases: Purchase[]; consumptions: MealConsumption[]; inventory: InventoryItem[] },
  key: string,
): Category | undefined {
  for (let i = args.purchases.length - 1; i >= 0; i--) {
    if (ingredientKey(args.purchases[i].name) === key) return args.purchases[i].category;
  }
  for (let i = args.consumptions.length - 1; i >= 0; i--) {
    const ing = args.consumptions[i].ingredients.find((x) => ingredientKey(x.name) === key);
    if (ing) return ing.category;
  }
  return undefined;
}

function explainPrediction(args: {
  rate: RateEstimate | null;
  cadence: PurchaseCadence | null;
  shortage: MealShortage | null;
  daysRemaining: number | null;
  name: string;
  unit: Unit;
}): string {
  const bits: string[] = [];
  if (args.rate) {
    const weeks = Math.max(1, Math.round(args.rate.spanDays / 7));
    bits.push(`Based on your consumption over the last ${weeks} ${weeks === 1 ? 'week' : 'weeks'}`);
  }
  if (args.cadence) {
    bits.push(`You usually buy ${args.name} every ~${Math.round(args.cadence.intervalDays)} days`);
  }
  if (args.shortage) {
    bits.push(
      `Your upcoming ${args.shortage.mealName} needs ${args.shortage.shortBy} more ${args.unit}`,
    );
  }
  if (!bits.length && args.daysRemaining !== null) {
    bits.push('Estimated from recent activity');
  }
  return bits.join(' · ') || 'Not enough history yet';
}

// ── "Running low soon" filtering ─────────────────────────────────────────

/**
 * Predictions worth surfacing on Home: depleting within `reminderDays`, or
 * short for an upcoming meal, or past-due on their purchase cadence.
 * Items already out of stock belong to Phase 5 'out' recommendations;
 * `suppress` keys (existing recs, list rows, disabled/dismissed prefs) are
 * excluded so the two cards never duplicate.
 */
export function runningLowSoon(
  predictions: IngredientPrediction[],
  prefs: PredictionPrefs,
  suppress: Set<string>,
  now = new Date(),
): IngredientPrediction[] {
  const horizon = now.getTime() + prefs.reminderDays * DAY_MS;
  return predictions
    .filter((p) => {
      if (p.confidence === 'insufficient') return false;
      if (suppress.has(p.key)) return false;
      if (p.currentQty === null || p.currentQty <= 0) return false;
      if (p.shortage && new Date(`${p.shortage.at}T00:00:00Z`).getTime() <= horizon) return true;
      if (p.daysRemaining !== null && p.daysRemaining <= prefs.reminderDays) return true;
      if (p.nextPurchaseAt && new Date(p.nextPurchaseAt).getTime() <= now.getTime()) return true;
      return false;
    })
    .sort((a, b) => {
      const da = a.depletionAt ?? a.nextPurchaseAt ?? '9999';
      const db = b.depletionAt ?? b.nextPurchaseAt ?? '9999';
      return da.localeCompare(db);
    });
}

// ── notification planning (pure — scheduling lives in lib/notifications) ──

export type NotificationKind = 'depletion' | 'shopping-day' | 'meal-shortage';

export interface PlannedNotification {
  /** Stable id — scheduling cancels everything and replans, so stale
   * predictions disappear and nothing duplicates. */
  id: string;
  kind: NotificationKind;
  fireAt: string; // ISO
  title: string;
  body: string;
}

const NOTIFY_HOUR = 9;

function atNine(date: Date): Date {
  const d = new Date(date);
  d.setHours(NOTIFY_HOUR, 0, 0, 0);
  return d;
}

/** Next occurrence of a weekday (0=Sun) strictly after `from`, at 9am. */
export function nextShoppingDay(shoppingDays: number[], from: Date): Date | null {
  if (!shoppingDays.length) return null;
  let best: Date | null = null;
  for (const wd of shoppingDays) {
    const d = new Date(from);
    let delta = (wd - d.getDay() + 7) % 7;
    if (delta === 0) delta = 7; // same weekday → next week, not "today" retroactively
    const candidate = atNine(new Date(d.getTime() + delta * DAY_MS));
    if (candidate.getTime() <= from.getTime()) {
      candidate.setTime(candidate.getTime() + 7 * DAY_MS);
    }
    if (!best || candidate < best) best = candidate;
  }
  return best;
}

/**
 * Which local notifications to schedule. Pure: the caller cancels all
 * pending notifications then schedules these, so retracted predictions
 * never fire and duplicates can't accumulate.
 */
export function plannedNotifications(
  predictions: IngredientPrediction[],
  prefs: PredictionPrefs,
  now = new Date(),
  config: PredictionConfig = DEFAULT_PREDICTION,
): PlannedNotification[] {
  if (!prefs.notificationsEnabled) return [];
  const out: PlannedNotification[] = [];
  const horizon = now.getTime() + config.horizonDays * DAY_MS;

  for (const p of predictions) {
    if (p.confidence === 'insufficient') continue;
    if (p.depletionAt) {
      const dep = new Date(p.depletionAt);
      const fire = atNine(new Date(dep.getTime() - DAY_MS));
      if (dep.getTime() <= horizon && fire.getTime() > now.getTime()) {
        out.push({
          id: `depletion:${p.key}:${dep.toISOString().slice(0, 10)}`,
          kind: 'depletion',
          fireAt: fire.toISOString(),
          title: `${p.name} runs out soon`,
          body: `${p.explanation}. Add it to your list?`,
        });
      }
    }
    if (p.shortage) {
      const day = new Date(`${p.shortage.at}T12:00:00Z`);
      const fire = atNine(new Date(day.getTime() - DAY_MS));
      if (day.getTime() > now.getTime() && fire.getTime() > now.getTime()) {
        out.push({
          id: `meal-shortage:${p.key}:${p.shortage.at}`,
          kind: 'meal-shortage',
          fireAt: fire.toISOString(),
          title: `${p.shortage.mealName} needs ${p.name}`,
          body: `Planned for ${p.shortage.at} — you're short ~${p.shortage.shortBy} ${p.unit}.`,
        });
      }
    }
  }

  const shopDay = nextShoppingDay(prefs.shoppingDays, now);
  if (shopDay) {
    const low = predictions.filter(
      (p) =>
        p.confidence !== 'insufficient' &&
        p.currentQty !== null &&
        p.currentQty > 0 &&
        p.depletionAt &&
        new Date(p.depletionAt).getTime() <= shopDay.getTime() + prefs.coverageDays * DAY_MS,
    );
    if (low.length) {
      out.push({
        id: `shopping-day:${shopDay.toISOString().slice(0, 10)}`,
        kind: 'shopping-day',
        fireAt: shopDay.toISOString(),
        title: `Shopping day — ${DAY_NAMES[shopDay.getDay()]}`,
        body: `${low.length} item${low.length === 1 ? '' : 's'} predicted to run low: ${low
          .slice(0, 3)
          .map((p) => p.name)
          .join(', ')}${low.length > 3 ? '…' : ''}`,
      });
    }
  }

  return out.sort((a, b) => a.fireAt.localeCompare(b.fireAt)).slice(0, 12);
}

// ── insights ─────────────────────────────────────────────────────────────

/** Total consumed per ingredient within a window (display unit = last event's). */
export function consumptionTotals(
  events: InventoryEvent[],
  windowDays: number,
  now: Date,
): { key: string; name: string; qty: number; unit: Unit }[] {
  const cutoff = now.getTime() - windowDays * DAY_MS;
  const totals = new Map<string, { name: string; base: number; unit: Unit }>();
  for (const e of events) {
    if (e.kind !== 'consumed' || !e.quantity || !e.unit) continue;
    if (new Date(e.at).getTime() < cutoff) continue;
    const row = totals.get(e.key) ?? { name: e.name, base: 0, unit: e.unit };
    row.base += toBase(e.quantity, e.unit);
    row.unit = e.unit;
    totals.set(e.key, row);
  }
  return [...totals.entries()]
    .map(([key, v]) => ({ key, name: v.name, qty: displayQty(fromBase(v.base, v.unit)), unit: v.unit }))
    .sort((a, b) => b.qty - a.qty);
}

export interface PurchaseInsight {
  key: string;
  name: string;
  batches: number;
  avgIntervalDays: number | null;
  lastAt: string;
}

/** Purchase frequency + mean interval per ingredient within a window. */
export function purchaseStats(
  purchases: Purchase[],
  windowDays: number,
  now: Date,
): PurchaseInsight[] {
  const cutoff = now.getTime() - windowDays * DAY_MS;
  const byKey = new Map<string, { name: string; days: Set<number> }>();
  for (const p of purchases) {
    const ms = new Date(p.purchasedAt).getTime();
    if (ms < cutoff) continue;
    const key = ingredientKey(p.name);
    const row = byKey.get(key) ?? { name: p.name, days: new Set() };
    row.days.add(new Date(p.purchasedAt).setHours(0, 0, 0, 0));
    byKey.set(key, row);
  }
  return [...byKey.entries()]
    .map(([key, v]) => {
      const days = [...v.days].sort((a, b) => a - b);
      const intervals = days.slice(1).map((d, i) => (d - days[i]) / DAY_MS);
      return {
        key,
        name: v.name,
        batches: days.length,
        avgIntervalDays: intervals.length
          ? intervals.reduce((a, d) => a + d, 0) / intervals.length
          : null,
        lastAt: new Date(days[days.length - 1]).toISOString(),
      };
    })
    .sort((a, b) => b.batches - a.batches);
}

/** Most-cooked meals within a window. */
export function cookedMealStats(
  consumptions: MealConsumption[],
  windowDays: number,
  now: Date,
): { name: string; count: number; lastAt: string }[] {
  const cutoff = now.getTime() - windowDays * DAY_MS;
  const counts = new Map<string, { count: number; lastAt: string }>();
  for (const c of consumptions) {
    if (new Date(c.cookedAt).getTime() < cutoff) continue;
    const row = counts.get(c.mealName) ?? { count: 0, lastAt: c.cookedAt };
    row.count += 1;
    if (c.cookedAt > row.lastAt) row.lastAt = c.cookedAt;
    counts.set(c.mealName, row);
  }
  return [...counts.entries()]
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.count - a.count);
}

// ── prediction snapshots + accuracy evaluation ───────────────────────────

const SNAPSHOT_CAP = 500;

/**
 * New snapshots worth recording — at most one per key per calendar day,
 * and only when the forecast carries real signal (rate or depletion).
 */
export function snapshotsToRecord(
  predictions: IngredientPrediction[],
  existing: PredictionSnapshot[],
  genId: () => string,
  now = new Date(),
): PredictionSnapshot[] {
  const today = now.toISOString().slice(0, 10);
  const recorded = new Set(
    existing.filter((s) => s.predictedAt.slice(0, 10) === today).map((s) => s.key),
  );
  return predictions
    .filter(
      (p) =>
        !recorded.has(p.key) &&
        p.confidence !== 'insufficient' &&
        (p.depletionAt !== null || p.dailyRate !== null),
    )
    .map((p) => ({
      id: genId(),
      key: p.key,
      name: p.name,
      predictedAt: now.toISOString(),
      predictedDepletionAt: p.depletionAt,
      dailyRate: p.dailyRate,
      unit: p.unit,
    }));
}

export function capSnapshots(snaps: PredictionSnapshot[]): PredictionSnapshot[] {
  return snaps.length > SNAPSHOT_CAP ? snaps.slice(snaps.length - SNAPSHOT_CAP) : snaps;
}

/**
 * Resolves open snapshots against later events — only events strictly
 * after `predictedAt` count (no future-data leakage).
 *
 * Outcome replay per snapshot: start at the stock level implied by the
 * prediction (we don't store balance — replay events in order; the first
 * 'purchased'/'observed-with-qty'/positive-correction before depletion
 * invalidates it as "unexpected restocking"; a consumed/discarded/removed
 * event or a zero-quantity correction confirms 'depleted').
 */
export function resolveSnapshots(
  snapshots: PredictionSnapshot[],
  events: InventoryEvent[],
  inventory: InventoryItem[],
  now = new Date(),
): PredictionSnapshot[] {
  return snapshots.map((s) => {
    if (s.outcome) return s;
    const later = events
      .filter((e) => e.key === s.key && e.at > s.predictedAt)
      .sort((a, b) => a.at.localeCompare(b.at));
    for (const e of later) {
      if (e.kind === 'purchased') {
        return { ...s, outcome: 'invalidated', resolvedAt: e.at };
      }
      if (e.kind === 'consumed' || e.kind === 'discarded' || e.kind === 'removed') {
        return { ...s, outcome: 'depleted', resolvedAt: e.at };
      }
      if (e.kind === 'correction' && e.quantity === 0) {
        return { ...s, outcome: 'depleted', resolvedAt: e.at };
      }
    }
    // Current stock at zero confirms depletion even without an event.
    const items = inventory.filter((it) => ingredientKey(it.name) === s.key);
    if (items.length && items.every((it) => it.quantity <= 0)) {
      return { ...s, outcome: 'depleted', resolvedAt: now.toISOString() };
    }
    return s;
  });
}

export interface PredictionEvaluation {
  evaluated: number;
  /** Mean |predicted − actual| depletion date error, in days. */
  depletionMaeDays: number | null;
  /** Mean absolute error of daily-rate forecasts, in the snapshot's unit. */
  rateMae: number | null;
  /** % of depletion predictions within 2 days of the confirmed outcome. */
  withinTwoDaysPct: number | null;
}

/**
 * Accuracy over resolved-depleted snapshots only — invalidated ones are
 * excluded, and no metrics are fabricated when nothing resolved.
 *
 * Rate MAE compares the predicted daily rate against the realized pace:
 * total 'consumed' quantity (in the snapshot's unit) between
 * `predictedAt` and `resolvedAt`, divided by elapsed days.
 */
export function evaluateSnapshots(
  snapshots: PredictionSnapshot[],
  events: InventoryEvent[],
): PredictionEvaluation {
  const resolved = snapshots.filter((s) => s.outcome === 'depleted' && s.resolvedAt);
  const withDate = resolved.filter((s) => s.predictedDepletionAt);

  const depletionMaeDays = withDate.length
    ? withDate.reduce(
        (a, s) =>
          a +
          Math.abs(
            new Date(s.resolvedAt!).getTime() - new Date(s.predictedDepletionAt!).getTime(),
          ) /
            DAY_MS,
        0,
      ) / withDate.length
    : null;

  const rateErrors: number[] = [];
  for (const s of resolved) {
    if (s.dailyRate === null || s.dailyRate <= 0) continue;
    const elapsedDays =
      (new Date(s.resolvedAt!).getTime() - new Date(s.predictedAt).getTime()) / DAY_MS;
    if (elapsedDays < 0.5) continue; // too short to measure a rate
    const consumed = events
      .filter(
        (e) =>
          e.key === s.key &&
          e.kind === 'consumed' &&
          e.at > s.predictedAt &&
          e.at <= s.resolvedAt! &&
          e.quantity !== undefined &&
          e.unit !== undefined,
      )
      .reduce((a, e) => a + (convertQuantity(e.quantity!, e.unit!, s.unit) ?? 0), 0);
    rateErrors.push(Math.abs(s.dailyRate - consumed / elapsedDays));
  }
  const rateMae = rateErrors.length
    ? rateErrors.reduce((a, e) => a + e, 0) / rateErrors.length
    : null;

  const withinTwoDaysPct = withDate.length
    ? (withDate.filter(
        (s) =>
          Math.abs(
            new Date(s.resolvedAt!).getTime() - new Date(s.predictedDepletionAt!).getTime(),
          ) <=
          2 * DAY_MS,
      ).length /
        withDate.length) *
      100
    : null;

  return {
    evaluated: resolved.length,
    depletionMaeDays,
    rateMae,
    withinTwoDaysPct,
  };
}
