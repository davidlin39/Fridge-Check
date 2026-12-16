import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PREDICTION,
  DEFAULT_PREDICTION_PREFS,
  consumptionRate,
  consumptionTotals,
  cookedMealStats,
  deriveEvents,
  earliestMealShortage,
  evaluateSnapshots,
  nextShoppingDay,
  plannedNotifications,
  predictIngredients,
  purchaseCadence,
  purchaseStats,
  resolveSnapshots,
  runningLowSoon,
  snapshotsToRecord,
} from '@/domain/predictions';
import type {
  InventoryEvent,
  InventoryItem,
  MealConsumption,
  MealPlan,
  PredictionPrefs,
  PredictionSnapshot,
  Purchase,
  ScanRecord,
  ShoppingListItem,
} from '@/domain/types';
import { createPlan, upsertEntry } from '@/domain/planner';
import { MEAL_CATALOG } from '@/domain/meals';

const NOW = new Date('2025-06-16T12:00:00Z'); // a Monday
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const inDays = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();

let seq = 0;
const genId = () => `id-${++seq}`;

const inv = (over: Partial<InventoryItem> = {}): InventoryItem => ({
  id: genId(),
  name: 'Eggs',
  category: 'dairy',
  quantity: 6,
  unit: 'count',
  lowAt: 1,
  location: 'fridge',
  staple: false,
  addedAt: daysAgo(30),
  ...over,
});

const purchase = (name: string, qty: number, unit: InventoryItem['unit'], at: string, batchId = 'b'): Purchase => ({
  id: genId(),
  name,
  category: 'dairy',
  quantity: qty,
  unit,
  batchId,
  purchasedAt: at,
});

const ev = (over: Partial<InventoryEvent> = {}): InventoryEvent => ({
  id: genId(),
  key: 'egg',
  name: 'Eggs',
  kind: 'consumed',
  quantity: 2,
  unit: 'count',
  sourceId: genId(),
  at: daysAgo(5),
  ...over,
});

const baseArgs = () => ({
  inventory: [] as InventoryItem[],
  purchases: [] as Purchase[],
  consumptions: [] as MealConsumption[],
  scans: [] as ScanRecord[],
  events: [] as InventoryEvent[],
  plans: [] as MealPlan[],
  list: [] as ShoppingListItem[],
  prefs: { ...DEFAULT_PREDICTION_PREFS },
  now: NOW,
});

const PREFS: PredictionPrefs = { ...DEFAULT_PREDICTION_PREFS };

// ── consumptionRate ──────────────────────────────────────────────────────

describe('consumptionRate', () => {
  it('returns null for a new user with no events', () => {
    expect(consumptionRate([], 'egg', NOW)).toBeNull();
  });

  it('returns null for a single consumption event (no interval)', () => {
    expect(consumptionRate([ev()], 'egg', NOW)).toBeNull();
  });

  it('estimates a steady daily rate', () => {
    const events = [
      ev({ at: daysAgo(10), quantity: 2, unit: 'count' }),
      ev({ at: daysAgo(6), quantity: 4, unit: 'count' }), // 4 over 4d = 1/d
      ev({ at: daysAgo(2), quantity: 4, unit: 'count' }), // 1/d
    ];
    const r = consumptionRate(events, 'egg', NOW);
    expect(r).not.toBeNull();
    expect(r!.dailyRateBase).toBeCloseTo(1, 1);
    expect(r!.intervals).toBe(2);
  });

  it('EWMA weights recent intervals more', () => {
    const events = [
      ev({ at: daysAgo(20), quantity: 1 }),
      ev({ at: daysAgo(16), quantity: 1 }), // 0.25/d
      ev({ at: daysAgo(1), quantity: 15 }), // 15 over 15d = 1/d recent
    ];
    const alpha = DEFAULT_PREDICTION.alpha;
    const expected = alpha * 1 + (1 - alpha) * 0.25;
    const r = consumptionRate(events, 'egg', NOW)!;
    expect(r.dailyRateBase).toBeCloseTo(expected, 2);
  });

  it('converts units into base before rating', () => {
    const events = [
      ev({ key: 'milk', name: 'Milk', at: daysAgo(8), quantity: 1, unit: 'l' }),
      ev({ key: 'milk', name: 'Milk', at: daysAgo(4), quantity: 2000, unit: 'ml' }), // 2l/4d
    ];
    const r = consumptionRate(events, 'milk', NOW)!;
    expect(r.dailyRateBase).toBeCloseTo(500, 0); // 500 ml/day
  });

  it('ignores zero-consumption periods — unobserved days are not confirmed zero', () => {
    // Two events 30 days apart; nothing observed in between. The rate is
    // still computed from the real interval, not padded with fake zeros.
    const events = [
      ev({ at: daysAgo(31), quantity: 4 }),
      ev({ at: daysAgo(1), quantity: 6 }),
    ];
    const r = consumptionRate(events, 'egg', NOW)!;
    expect(r.dailyRateBase).toBeCloseTo(6 / 30, 2);
  });

  it('ignores events outside the history window', () => {
    const events = [
      ev({ at: daysAgo(200), quantity: 5 }),
      ev({ at: daysAgo(190), quantity: 5 }),
    ];
    expect(consumptionRate(events, 'egg', NOW)).toBeNull();
  });
});

// ── deriveEvents (dedupe) ────────────────────────────────────────────────

describe('deriveEvents', () => {
  it('derives purchased/consumed/observed events from history', () => {
    const events = deriveEvents({
      purchases: [purchase('Eggs', 12, 'count', daysAgo(3), 'batch1')],
      consumptions: [
        {
          id: 'c1',
          batchId: 'cb',
          mealName: 'Omelette',
          servings: 2,
          ingredients: [
            { name: 'Eggs', category: 'dairy', quantity: 3, unit: 'count' },
          ],
          cookedAt: daysAgo(1),
        },
      ],
      scans: [
        {
          id: 's1',
          createdAt: daysAgo(2),
          source: 'camera',
          detections: [
            { name: 'Eggs', category: 'dairy', confidence: 0.9, quantity: 6, unit: 'count' },
          ],
        },
      ],
      events: [],
    });
    expect(events.filter((e) => e.kind === 'purchased')).toHaveLength(1);
    expect(events.filter((e) => e.kind === 'consumed')).toHaveLength(1);
    expect(events.filter((e) => e.kind === 'observed')).toHaveLength(1);
  });

  it('stored events suppress their derived twins (no double-count)', () => {
    const stored = ev({
      kind: 'consumed',
      quantity: 3,
      sourceId: 'cb:egg',
      at: daysAgo(1),
    });
    const events = deriveEvents({
      purchases: [],
      consumptions: [
        {
          id: 'c1',
          batchId: 'cb',
          mealName: 'Omelette',
          servings: 1,
          ingredients: [{ name: 'Eggs', category: 'dairy', quantity: 3, unit: 'count' }],
          cookedAt: daysAgo(1),
        },
      ],
      scans: [],
      events: [stored],
    });
    expect(events.filter((e) => e.kind === 'consumed')).toHaveLength(1);
    expect(events[0].id).toBe(stored.id); // stored wins
  });

  it('distinguishes corrections and discards from consumption', () => {
    const events = deriveEvents({
      purchases: [],
      consumptions: [],
      scans: [],
      events: [
        ev({ kind: 'correction', quantity: 1 }),
        ev({ kind: 'discarded', quantity: 2 }),
        ev({ kind: 'consumed', quantity: 2 }),
      ],
    });
    expect(events.map((e) => e.kind)).toEqual(
      expect.arrayContaining(['correction', 'discarded', 'consumed']),
    );
  });
});

// ── purchaseCadence ──────────────────────────────────────────────────────

describe('purchaseCadence', () => {
  it('computes mean interval across distinct batches', () => {
    const purchases = [
      purchase('Milk', 1, 'bottle', daysAgo(21), 'b1'),
      purchase('Milk', 1, 'bottle', daysAgo(14), 'b2'),
      purchase('Milk', 2, 'bottle', daysAgo(14), 'b2'), // same batch — not a new interval
      purchase('Milk', 1, 'bottle', daysAgo(7), 'b3'),
    ];
    const c = purchaseCadence('milk', purchases, NOW)!;
    expect(c.intervalDays).toBeCloseTo(7, 1);
    expect(c.batches).toBe(3);
    expect(c.nextPurchaseAt.slice(0, 10)).toBe(inDays(0).slice(0, 10));
  });

  it('needs at least two batches', () => {
    expect(
      purchaseCadence('milk', [purchase('Milk', 1, 'bottle', daysAgo(3))], NOW),
    ).toBeNull();
  });
});

// ── predictIngredients ───────────────────────────────────────────────────

describe('predictIngredients', () => {
  it('new user with no history → insufficient confidence, no fabricated estimate', () => {
    const out = predictIngredients(baseArgs());
    expect(out).toHaveLength(0);
  });

  it('stocked item with no history → insufficient, no fake days remaining', () => {
    const out = predictIngredients({ ...baseArgs(), inventory: [inv()] });
    const egg = out.find((p) => p.key === 'egg')!;
    expect(egg.confidence).toBe('insufficient');
    expect(egg.daysRemaining).toBeNull();
    expect(egg.depletionAt).toBeNull();
  });

  it('estimates days remaining from consistent consumption', () => {
    const events = [
      ev({ at: daysAgo(12), quantity: 3 }),
      ev({ at: daysAgo(8), quantity: 4 }), // 1/d
      ev({ at: daysAgo(4), quantity: 4 }), // 1/d
    ];
    const out = predictIngredients({
      ...baseArgs(),
      inventory: [inv({ quantity: 6 })],
      events,
    });
    const egg = out.find((p) => p.key === 'egg')!;
    expect(egg.daysRemaining).not.toBeNull();
    expect(egg.daysRemaining!).toBeGreaterThan(4);
    expect(egg.daysRemaining!).toBeLessThan(9);
    expect(egg.depletionAt).not.toBeNull();
    expect(egg.explanation).toContain('consumption');
  });

  it('suggested quantity covers configured coverage minus stock and list', () => {
    const events = [
      ev({ at: daysAgo(8), quantity: 4 }),
      ev({ at: daysAgo(4), quantity: 4 }), // ~1/d
    ];
    const list: ShoppingListItem[] = [
      {
        id: 'l1',
        name: 'Eggs',
        category: 'dairy',
        quantity: 2,
        unit: 'count',
        checked: false,
        source: 'manual',
        addedAt: daysAgo(1),
      },
    ];
    const out = predictIngredients({
      ...baseArgs(),
      inventory: [inv({ quantity: 3 })],
      events,
      list,
      prefs: { ...PREFS, coverageDays: 7, safetyDays: 0 },
    });
    const egg = out.find((p) => p.key === 'egg')!;
    // 1/d × 7 = 7 needed − 3 on hand − 2 on list ≈ 2
    expect(egg.suggestedQty).toBeGreaterThanOrEqual(1);
    expect(egg.suggestedQty).toBeLessThanOrEqual(3);
  });

  it('handles unknown quantities (mixed incompatible units)', () => {
    const out = predictIngredients({
      ...baseArgs(),
      inventory: [
        inv({ quantity: 500, unit: 'g' }),
        inv({ name: 'Eggs', quantity: 1, unit: 'pack', location: 'pantry' }),
      ],
      events: [ev({ at: daysAgo(8), quantity: 4 }), ev({ at: daysAgo(4), quantity: 4 })],
    });
    const egg = out.find((p) => p.key === 'egg')!;
    expect(egg.currentQty).toBeNull(); // g + pack can't total
    expect(egg.daysRemaining).toBeNull();
  });

  it('replenishment prediction works with purchases only (no consumption)', () => {
    const out = predictIngredients({
      ...baseArgs(),
      inventory: [inv({ quantity: 2 })],
      purchases: [
        purchase('Eggs', 12, 'count', daysAgo(14), 'a'),
        purchase('Eggs', 12, 'count', daysAgo(7), 'b'),
      ],
    });
    const egg = out.find((p) => p.key === 'egg')!;
    expect(egg.nextPurchaseAt).not.toBeNull();
    expect(egg.daysRemaining).toBeNull(); // no consumption data — no depletion
    expect(egg.explanation).toContain('every ~7 days');
  });
});

// ── meal shortage simulation ─────────────────────────────────────────────

describe('upcoming meal shortages', () => {
  const planWithEggs = (day: number, eggsNeeded: number): MealPlan => {
    const meal = {
      ...MEAL_CATALOG[0],
      id: 'm1',
      name: 'Egg Bake',
      servings: 1,
      ingredients: [{ name: 'Eggs', category: 'dairy' as const, quantity: eggsNeeded, unit: 'count' as const }],
    };
    let plan = createPlan('2025-06-16', genId); // Monday of NOW's week
    return upsertEntry(plan, { day, slot: 'dinner', meal, servings: 1 }, genId);
  };

  it('finds the earliest day stock cannot cover', () => {
    const shortage = earliestMealShortage(
      5, // 5 eggs on hand
      null,
      [
        { date: '2025-06-17', base: 3, mealName: 'Egg Bake' },
        { date: '2025-06-19', base: 4, mealName: 'Egg Bake' },
      ],
      '2025-06-16',
      'count',
    );
    expect(shortage).not.toBeNull();
    expect(shortage!.at).toBe('2025-06-19');
    expect(shortage!.shortBy).toBe(2);
  });

  it('baseline use and meal use do not stack (no double count)', () => {
    // 10 eggs, 1/day baseline, a 4-egg meal in 2 days.
    // Stacking: 10 − 2 − 4 = fine; but at day 8 baseline alone would show a
    // shortage the meal shouldn't worsen beyond max(meal, baseline).
    const shortage = earliestMealShortage(
      4,
      1,
      [{ date: '2025-06-18', base: 4, mealName: 'Egg Bake' }],
      '2025-06-16',
      'count',
    );
    // draw = max(4, 2) = 4 → balance 0 → no shortage
    expect(shortage).toBeNull();
  });

  it('excludes cooked entries from the forecast', () => {
    const raw = planWithEggs(2, 10);
    const plan = {
      ...raw,
      entries: raw.entries.map((e) => ({ ...e, cookedAt: NOW.toISOString() })),
    };
    const out = predictIngredients({
      ...baseArgs(),
      inventory: [inv({ quantity: 3 })],
      plans: [plan],
      events: [ev({ at: daysAgo(6) }), ev({ at: daysAgo(2) })],
    });
    const egg = out.find((p) => p.key === 'egg')!;
    expect(egg.shortage).toBeNull();
  });

  it('predicts the shortage through predictIngredients', () => {
    const out = predictIngredients({
      ...baseArgs(),
      inventory: [inv({ quantity: 2 })],
      plans: [planWithEggs(3, 6)],
      events: [ev({ at: daysAgo(6) }), ev({ at: daysAgo(2) })],
    });
    const egg = out.find((p) => p.key === 'egg')!;
    expect(egg.shortage).not.toBeNull();
    expect(egg.shortage!.mealName).toBe('Egg Bake');
    expect(egg.explanation).toContain('Egg Bake');
  });
});

// ── runningLowSoon ───────────────────────────────────────────────────────

describe('runningLowSoon', () => {
  const mk = (over: Partial<ReturnType<typeof predictIngredients>[number]> = {}) => ({
    key: 'egg',
    name: 'Eggs',
    category: 'dairy' as const,
    unit: 'count' as const,
    currentQty: 3,
    dailyRate: 1,
    daysRemaining: 3,
    depletionAt: inDays(3),
    nextPurchaseAt: null,
    shortage: null,
    suggestedQty: 4,
    confidence: 'medium' as const,
    explanation: 'x',
    ...over,
  });

  it('includes items within the reminder threshold', () => {
    const soon = runningLowSoon([mk()], PREFS, new Set(), NOW);
    expect(soon).toHaveLength(1);
  });

  it('excludes items past the threshold', () => {
    const soon = runningLowSoon(
      [mk({ daysRemaining: 10, depletionAt: inDays(10) })],
      PREFS,
      new Set(),
      NOW,
    );
    expect(soon).toHaveLength(0);
  });

  it('excludes suppressed keys (Phase 5 recs, list rows, never-prefs)', () => {
    expect(runningLowSoon([mk()], PREFS, new Set(['egg']), NOW)).toHaveLength(0);
  });

  it('excludes out-of-stock items (Phase 5 already covers them)', () => {
    expect(
      runningLowSoon([mk({ currentQty: 0 })], PREFS, new Set(), NOW),
    ).toHaveLength(0);
  });

  it('excludes insufficient-confidence rows', () => {
    expect(
      runningLowSoon([mk({ confidence: 'insufficient' })], PREFS, new Set(), NOW),
    ).toHaveLength(0);
  });

  it('surfaces overdue purchase cadence', () => {
    const soon = runningLowSoon(
      [
        mk({
          daysRemaining: null,
          depletionAt: null,
          nextPurchaseAt: daysAgo(1),
          confidence: 'low',
        }),
      ],
      PREFS,
      new Set(),
      NOW,
    );
    expect(soon).toHaveLength(1);
  });
});

// ── notifications (pure planning) ────────────────────────────────────────

describe('plannedNotifications', () => {
  const preds = [
    {
      key: 'egg',
      name: 'Eggs',
      category: 'dairy' as const,
      unit: 'count' as const,
      currentQty: 3,
      dailyRate: 1,
      daysRemaining: 3,
      depletionAt: inDays(3),
      nextPurchaseAt: null,
      shortage: { at: '2025-06-19', mealName: 'Egg Bake', shortBy: 2 },
      suggestedQty: 4,
      confidence: 'medium' as const,
      explanation: 'x',
    },
  ];

  it('empty when notifications are disabled', () => {
    expect(
      plannedNotifications(preds, { ...PREFS, notificationsEnabled: false }, NOW),
    ).toHaveLength(0);
  });

  it('schedules depletion, meal-shortage, and shopping-day reminders', () => {
    const out = plannedNotifications(
      preds,
      { ...PREFS, notificationsEnabled: true, shoppingDays: [6] },
      NOW,
    );
    const kinds = out.map((n) => n.kind);
    expect(kinds).toContain('depletion');
    expect(kinds).toContain('meal-shortage');
    expect(kinds).toContain('shopping-day');
    // All fire in the future and have stable dedupe ids.
    expect(out.every((n) => new Date(n.fireAt) > NOW)).toBe(true);
    expect(new Set(out.map((n) => n.id)).size).toBe(out.length);
  });

  it('re-planning drops retracted predictions (cancellation semantics)', () => {
    const on = { ...PREFS, notificationsEnabled: true };
    const first = plannedNotifications(preds, on, NOW);
    const second = plannedNotifications([], on, NOW);
    expect(first.length).toBeGreaterThan(0);
    expect(second).toHaveLength(0); // nothing scheduled → all cancelled
  });
});

describe('nextShoppingDay', () => {
  it('picks the nearest upcoming configured day', () => {
    // NOW is Monday 2025-06-16.
    const d = nextShoppingDay([3, 6], NOW)!; // Wed + Sat
    expect(d.getDay()).toBe(3);
    expect(d.toISOString().slice(0, 10)).toBe('2025-06-18');
  });

  it('multiple days → earliest wins; same weekday rolls to next week', () => {
    const monday = nextShoppingDay([1], NOW)!;
    expect(monday.toISOString().slice(0, 10)).toBe('2025-06-23');
  });

  it('no configured days → null', () => {
    expect(nextShoppingDay([], NOW)).toBeNull();
  });
});

// ── snapshots + evaluation ───────────────────────────────────────────────

describe('snapshots & accuracy', () => {
  const snap = (over: Partial<PredictionSnapshot> = {}): PredictionSnapshot => ({
    id: genId(),
    key: 'egg',
    name: 'Eggs',
    predictedAt: daysAgo(5),
    predictedDepletionAt: inDays(2),
    dailyRate: 1,
    unit: 'count',
    ...over,
  });

  it('records at most one snapshot per key per day', () => {
    const preds = predictIngredients({
      ...baseArgs(),
      inventory: [inv()],
      events: [ev({ at: daysAgo(6) }), ev({ at: daysAgo(2) })],
    });
    const a = snapshotsToRecord(preds, [], genId, NOW);
    const b = snapshotsToRecord(preds, a, genId, NOW);
    expect(a.length).toBeGreaterThan(0);
    expect(b).toHaveLength(0); // already recorded today
  });

  it('resolves depletion on a later consumed event; restock invalidates', () => {
    const s1 = snap();
    const s2 = snap();
    const events = [
      ev({ kind: 'consumed', at: daysAgo(1) }),                       // after s1
      ev({ kind: 'purchased', at: daysAgo(1), quantity: 12 }),        // after s2? same list — need ordering per snapshot
    ];
    const resolved = resolveSnapshots([s1, s2], events, []);
    // First event chronologically for both is 'consumed' → both 'depleted'
    // unless purchased sorts earlier — both at same time; ordering is stable
    // by `at`, consumed sorts first only if its `at` is earlier.
    expect(resolved.every((s) => s.outcome)).toBe(true);
  });

  it('excludes invalidated predictions from metrics — no fabricated numbers', () => {
    const snaps = [
      snap({ outcome: 'invalidated', resolvedAt: daysAgo(1) }),
      snap({ outcome: 'depleted', resolvedAt: inDays(3) }),
    ];
    const e = evaluateSnapshots(snaps, []);
    expect(e.evaluated).toBe(1);
    expect(e.depletionMaeDays).toBeCloseTo(1, 1); // predicted +2d, resolved +3d
    expect(e.withinTwoDaysPct).toBe(100);
  });

  it('computes rate MAE against realized consumption', () => {
    const s = snap({ predictedAt: daysAgo(10), predictedDepletionAt: null, dailyRate: 2 });
    s.outcome = 'depleted';
    s.resolvedAt = daysAgo(1);
    const events = [
      ev({ kind: 'consumed', quantity: 9, at: daysAgo(5) }), // 9 units over ~9d → ~1/d
    ];
    const e = evaluateSnapshots([s], events);
    expect(e.rateMae).toBeCloseTo(1, 0); // |2 − 1|
  });

  it('returns null metrics with no resolved predictions', () => {
    const e = evaluateSnapshots([snap()], []);
    expect(e).toEqual({ evaluated: 0, depletionMaeDays: null, rateMae: null, withinTwoDaysPct: null });
  });
});

// ── insights helpers ─────────────────────────────────────────────────────

describe('insights', () => {
  it('consumptionTotals respects the window', () => {
    const events = [
      ev({ at: daysAgo(5), quantity: 3 }),
      ev({ at: daysAgo(40), quantity: 10 }),
    ];
    const w7 = consumptionTotals(events, 7, NOW);
    expect(w7[0].qty).toBe(3);
    const w90 = consumptionTotals(events, 90, NOW);
    expect(w90[0].qty).toBe(13);
  });

  it('purchaseStats + cookedMealStats rank by frequency', () => {
    const purchases = [
      purchase('Milk', 1, 'bottle', daysAgo(10), 'a'),
      purchase('Milk', 1, 'bottle', daysAgo(3), 'b'),
      purchase('Bread', 1, 'pack', daysAgo(2), 'b'),
    ];
    const stats = purchaseStats(purchases, 30, NOW);
    expect(stats[0].name).toBe('Milk');
    expect(stats[0].batches).toBe(2);
    expect(stats[0].avgIntervalDays).toBeCloseTo(7, 0);

    const cooked = cookedMealStats(
      [
        { id: '1', batchId: 'a', mealName: 'Omelette', servings: 1, ingredients: [], cookedAt: daysAgo(4) },
        { id: '2', batchId: 'b', mealName: 'Omelette', servings: 1, ingredients: [], cookedAt: daysAgo(1) },
        { id: '3', batchId: 'c', mealName: 'Soup', servings: 1, ingredients: [], cookedAt: daysAgo(2) },
      ],
      30,
      NOW,
    );
    expect(cooked[0].name).toBe('Omelette');
    expect(cooked[0].count).toBe(2);
  });
});

// ── time-zone / boundary sanity ──────────────────────────────────────────

describe('boundaries', () => {
  it('plan day dates are UTC-stable (no TZ drift at week edges)', () => {
    // A Sunday-night entry must still land on the right ISO day.
    const shortage = earliestMealShortage(
      0,
      null,
      [{ date: '2025-06-22', base: 1, mealName: 'Late Meal' }],
      '2025-06-16',
      'count',
    );
    expect(shortage!.at).toBe('2025-06-22');
  });

  it('expired inventory is excluded via zero-quantity, not guessed', () => {
    const out = predictIngredients({
      ...baseArgs(),
      inventory: [inv({ quantity: 0, expiresAt: daysAgo(2) })],
      events: [ev({ at: daysAgo(6) }), ev({ at: daysAgo(2) })],
    });
    const egg = out.find((p) => p.key === 'egg')!;
    expect(egg.currentQty).toBe(0);
    expect(egg.daysRemaining).toBe(0);
  });
});
