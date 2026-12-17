/**
 * Development-only historical data simulator for the prediction engine.
 *
 * ⚠️ DEV/TEST FIXTURE ONLY. This module produces plain in-memory objects —
 * it never touches AppContext, AsyncStorage, Supabase, or the network.
 * Nothing here can be inserted into a real user account or production
 * database because it returns unattached domain objects; the only consumer
 * is the `__DEV__`-gated /dev-simulator screen and the unit tests.
 *
 * Determinism: a seeded PRNG (mulberry32) plus a fixed start date makes
 * `generateSimulation(seed)` reproducible — same seed, byte-identical
 * fixture.
 *
 * Ground truth: the generator tracks real balances as it emits events, so
 * it knows *exactly* when each ingredient ran out (`truth`) — that's what
 * predicted depletion dates get compared against.
 */

import { convertQuantity, displayQty, ingredientKey } from '@/domain/matching';
import {
  DAY_MS,
  DEFAULT_PREDICTION_PREFS,
  evaluateSnapshots,
  predictIngredients,
  resolveSnapshots,
  snapshotsToRecord,
  type IngredientPrediction,
  type PredictionEvaluation,
} from '@/domain/predictions';
import type {
  Category,
  InventoryEvent,
  InventoryItem,
  MealConsumption,
  MealIngredient,
  PredictionSnapshot,
  Purchase,
  ScanRecord,
  StorageLocation,
  Unit,
} from '@/domain/types';

export const SIM_DAYS = 90;
/** Fixed start so fixtures are byte-stable (a Monday). */
export const SIM_START_ISO = '2025-03-03T00:00:00Z';
export const SIM_START_MS = Date.parse(SIM_START_ISO);

// ── deterministic PRNG ───────────────────────────────────────────────────

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── public types ─────────────────────────────────────────────────────────

/** A confirmed depletion — the moment the true balance hit zero. */
export interface TruthDepletion {
  key: string;
  name: string;
  at: string;
}

/** Absolute stock level after a balance-changing step (for replay). */
export interface BalancePoint {
  key: string;
  at: string;
  quantity: number;
  unit: Unit;
  /** Item left the inventory entirely (removed, not just empty). */
  gone?: boolean;
}

export interface Simulation {
  seed: number;
  days: number;
  startAt: string;
  endAt: string;
  startingInventory: InventoryItem[];
  events: InventoryEvent[];
  purchases: Purchase[];
  consumptions: MealConsumption[];
  scans: ScanRecord[];
  /** Confirmed depletions in chronological order. */
  truth: TruthDepletion[];
  /** Absolute stock after every balance change — replays inventory at t. */
  balanceLog: BalancePoint[];
  /** Display metadata per ingredient key (for inventory reconstruction). */
  products: Record<string, { name: string; category: Category; unit: Unit; location: StorageLocation }>;
}

/** All prediction inputs as they stood at a simulated moment. */
export interface SimulationSlice {
  inventory: InventoryItem[];
  events: InventoryEvent[];
  purchases: Purchase[];
  consumptions: MealConsumption[];
  scans: ScanRecord[];
}

/** One predicted-vs-actual depletion comparison. */
export interface DepletionComparison {
  key: string;
  name: string;
  predictedAt: string;
  predictedDepletionAt: string;
  /** Nearest confirmed depletion after the prediction was made. */
  actualDepletionAt: string;
  /** |predicted − actual| in days. */
  errorDays: number;
  confidence: IngredientPrediction['confidence'];
}

export interface BacktestResult {
  checkpoints: number[];
  predictions: IngredientPrediction[];
  snapshots: PredictionSnapshot[];
  /** Metrics via the production snapshot-resolution pipeline. */
  evaluation: PredictionEvaluation;
  /** Truth-based comparisons (exact depletion times from the generator). */
  comparisons: DepletionComparison[];
  truthMaeDays: number | null;
  truthWithinTwoDaysPct: number | null;
}

// ── generator ────────────────────────────────────────────────────────────

interface Stock {
  name: string;
  category: Category;
  unit: Unit; // canonical balance unit
  location: StorageLocation;
  qty: number;
  gone: boolean;
}

const HOUR = 3_600_000;
const at = (day: number, hour = 12) =>
  new Date(SIM_START_MS + day * DAY_MS + hour * HOUR).toISOString();

/**
 * 90 days of synthetic grocery activity. Same seed → identical fixture.
 * Behaviors covered: regular egg consumption, weekly milk purchases,
 * irregular fruit purchases, a chicken-consumption regime change, bulk
 * rice, occasional groceries, corrections, cooked meals, restocks,
 * discards, removals, scan observations, and confirmed depletions.
 */
export function generateSimulation(seed = 42): Simulation {
  const rand = mulberry32(seed);
  let idSeq = 0;
  const id = (p: string) => `sim-${p}-${++idSeq}`;

  const events: InventoryEvent[] = [];
  const purchases: Purchase[] = [];
  const consumptions: MealConsumption[] = [];
  const scans: ScanRecord[] = [];
  const truth: TruthDepletion[] = [];
  const balanceLog: BalancePoint[] = [];
  const stock = new Map<string, Stock>();
  const depleted = new Set<string>(); // keys currently at zero

  const stockOf = (key: string) => stock.get(key);
  const logBalance = (key: string, iso: string) => {
    const s = stockOf(key)!;
    balanceLog.push({ key, at: iso, quantity: Math.max(0, s.qty), unit: s.unit, gone: s.gone });
  };
  const noteDepletion = (key: string, iso: string) => {
    const s = stockOf(key)!;
    if (s.qty <= 0 && !depleted.has(key)) {
      depleted.add(key);
      truth.push({ key, name: s.name, at: iso });
    }
    if (s.qty > 0) depleted.delete(key);
  };

  const ensure = (
    name: string,
    category: Category,
    unit: Unit,
    location: StorageLocation,
    qty = 0,
  ) => {
    const key = ingredientKey(name);
    if (!stock.has(key)) stock.set(key, { name, category, unit, location, qty: 0, gone: false });
    stock.get(key)!.qty += qty;
    return stock.get(key)!;
  };

  const ev = (
    name: string,
    kind: InventoryEvent['kind'],
    day: number,
    hour: number,
    quantity?: number,
    unit?: Unit,
    sourceId?: string,
  ): InventoryEvent => {
    const eid = id('ev');
    const e: InventoryEvent = {
      id: eid,
      key: ingredientKey(name),
      name,
      kind,
      quantity,
      unit,
      sourceId: sourceId ?? eid,
      at: at(day, hour),
    };
    events.push(e);
    return e;
  };

  /** Purchase row + stored 'purchased' event (mirrors list/clearChecked). */
  const buy = (name: string, qty: number, unit: Unit, day: number, batchId: string, hour = 18) => {
    const s = stockOf(ingredientKey(name))!;
    const p: Purchase = {
      id: id('p'),
      name,
      category: s.category,
      quantity: qty,
      unit,
      batchId,
      purchasedAt: at(day, hour),
    };
    purchases.push(p);
    ev(name, 'purchased', day, hour, qty, unit, `${batchId}:${p.id}`);
    const key = ingredientKey(name);
    s.qty += convertQuantity(qty, unit, s.unit) ?? qty;
    s.gone = false;
    logBalance(key, at(day, hour));
    noteDepletion(key, at(day, hour));
  };

  /** Standalone consumption (not tied to a cooked meal). */
  const consume = (name: string, qty: number, unit: Unit, day: number, hour = 9) => {
    const key = ingredientKey(name);
    const s = stockOf(key)!;
    const base = convertQuantity(qty, unit, s.unit) ?? 0;
    const actual = Math.min(base, s.qty);
    if (actual <= 0) return; // can't consume what's gone
    s.qty -= actual;
    ev(name, 'consumed', day, hour, displayQty(convertQuantity(actual, s.unit, unit) ?? actual), unit);
    logBalance(key, at(day, hour));
    noteDepletion(key, at(day, hour));
  };

  /** Cooked meal → MealConsumption row + stored consumed events per ingredient. */
  const cookMeal = (mealName: string, ings: MealIngredient[], day: number, hour = 19) => {
    const batchId = id('cook');
    const used: MealIngredient[] = [];
    for (const ing of ings) {
      const key = ingredientKey(ing.name);
      const s = stockOf(key);
      if (!s) continue;
      const base = convertQuantity(ing.quantity, ing.unit, s.unit) ?? 0;
      const actual = Math.min(base, s.qty);
      if (actual <= 0) continue;
      s.qty -= actual;
      const displayUnitQty = displayQty(convertQuantity(actual, s.unit, ing.unit) ?? actual);
      used.push({ ...ing, quantity: displayUnitQty });
      ev(ing.name, 'consumed', day, hour, displayUnitQty, ing.unit, `${batchId}:${key}`);
      logBalance(key, at(day, hour));
      noteDepletion(key, at(day, hour));
    }
    if (!used.length) return;
    consumptions.push({
      id: id('mc'),
      batchId,
      mealName,
      servings: 2,
      ingredients: used,
      cookedAt: at(day, hour),
    });
  };

  /** Manual recount — correction events carry |delta|, like the real app. */
  const correct = (name: string, delta: number, unit: Unit, day: number, hour = 15) => {
    const key = ingredientKey(name);
    const s = stockOf(key)!;
    s.qty = Math.max(0, s.qty + (convertQuantity(delta, unit, s.unit) ?? delta));
    ev(name, 'correction', day, hour, Math.abs(delta), unit);
    logBalance(key, at(day, hour));
    noteDepletion(key, at(day, hour));
  };

  const discard = (name: string, day: number, hour = 10) => {
    const key = ingredientKey(name);
    const s = stockOf(key)!;
    ev(name, 'discarded', day, hour, Math.max(0, s.qty), s.unit);
    s.qty = 0;
    s.gone = false;
    logBalance(key, at(day, hour));
  };

  const remove = (name: string, day: number, hour = 10) => {
    const key = ingredientKey(name);
    const s = stockOf(key)!;
    ev(name, 'removed', day, hour, Math.max(0, s.qty), s.unit);
    s.qty = 0;
    s.gone = true;
    logBalance(key, at(day, hour));
  };

  // ── starting stock ─────────────────────────────────────────────────────
  ensure('Eggs', 'dairy', 'count', 'fridge', 12);
  ensure('Milk', 'dairy', 'bottle', 'fridge', 1);
  ensure('Chicken Breast', 'meat', 'g', 'fridge', 800);
  ensure('Rice', 'pantry', 'g', 'pantry');
  ensure('Bananas', 'produce', 'bunch', 'pantry');
  ensure('Olive Oil', 'condiments', 'bottle', 'pantry');
  ensure('Pasta', 'pantry', 'pack', 'pantry');
  ensure('Greek Yogurt', 'dairy', 'count', 'fridge');
  ensure('Butter', 'dairy', 'count', 'fridge');
  ensure('Old Takeout', 'other', 'count', 'fridge');

  const startingInventory: InventoryItem[] = [...stock.entries()]
    .filter(([, s]) => s.qty > 0)
    .map(([key, s]) => ({
      id: `sim-inv-${key}`,
      name: s.name,
      category: s.category,
      quantity: s.qty,
      unit: s.unit,
      lowAt: 1,
      location: s.location,
      staple: false,
      addedAt: SIM_START_ISO,
    }));
  for (const [key] of stock) logBalance(key, SIM_START_ISO);

  const EGG_PATTERN = [2, 1, 2, 1, 2, 1, 2]; // ≈11/week — regular consumption
  const SKIPPED_SHOP_DAYS = new Set([33]); // one missed trip forces a stockout
  let nextBananaDay = 2 + Math.floor(rand() * 4);
  let pastaMealDay = 12;

  for (let day = 0; day < SIM_DAYS; day++) {
    const dow = day % 7; // 0 = Monday … 5 = Saturday, 6 = Sunday
    const shopId = `shop-w${Math.floor(day / 7)}`;

    // ── morning consumption ────────────────────────────────────────────
    consume('Eggs', EGG_PATTERN[dow], 'count', day);

    if ([6, 0, 2, 4].includes(dow)) consume('Milk', 0.25, 'bottle', day);

    // Bananas: eaten over the two days after each irregular purchase.
    if (day === nextBananaDay + 1 || day === nextBananaDay + 2) {
      consume('Bananas', 0.5, 'bunch', day);
    }

    consume('Rice', 55, 'g', day);

    // Chicken regime: ~500g every 4 days until day 45, then ~400g / 9 days.
    if (day < 45 ? day % 4 === 1 : (day - 45) % 9 === 2) {
      cookMeal('Chicken Dinner', [
        { name: 'Chicken Breast', category: 'meat', quantity: day < 45 ? 500 : 400, unit: 'g' },
        { name: 'Olive Oil', category: 'condiments', quantity: 0.03, unit: 'bottle' },
      ], day);
    }

    // Occasional fried-rice night.
    if (day % 9 === 3) {
      cookMeal('Fried Rice', [
        { name: 'Rice', category: 'pantry', quantity: 150, unit: 'g' },
        { name: 'Eggs', category: 'dairy', quantity: 2, unit: 'count' },
      ], day);
    }
    // Saturday omelette.
    if (dow === 5) {
      cookMeal('Omelette', [
        { name: 'Eggs', category: 'dairy', quantity: 3, unit: 'count' },
        { name: 'Butter', category: 'dairy', quantity: 0.5, unit: 'count' },
      ], day);
    }
    // Pasta night while stocked.
    if (day >= pastaMealDay && (stockOf('pasta')?.qty ?? 0) >= 1) {
      cookMeal('Pasta Night', [
        { name: 'Pasta', category: 'pantry', quantity: 1, unit: 'pack' },
      ], day);
      pastaMealDay += 7;
    }
    if (day >= 16 && day <= 18) consume('Greek Yogurt', 1, 'count', day);
    if (day % 5 === 0 && day > 10) consume('Olive Oil', 0.05, 'bottle', day);

    // ── scans (observations, midday) ─────────────────────────────────────
    if (day % 10 === 5) {
      const scanId = id('scan');
      const picks = ['Eggs', 'Milk', 'Chicken Breast'].filter((n) => (stockOf(ingredientKey(n))?.qty ?? 0) > 0);
      scans.push({
        id: scanId,
        createdAt: at(day, 12),
        source: 'camera',
        detections: picks.map((n) => {
          const s = stockOf(ingredientKey(n))!;
          return {
            name: n,
            category: s.category,
            confidence: 0.9,
            quantity: displayQty(s.qty),
            unit: s.unit,
          };
        }),
      });
      // Stored 'observed' events mirror 'scan/record' (sourceId scanId:key)
      // so derived scan events dedupe instead of doubling.
      for (const n of picks) {
        const s = stockOf(ingredientKey(n))!;
        ev(n, 'observed', day, 12, displayQty(s.qty), s.unit, `${scanId}:${ingredientKey(n)}`);
      }
    }

    // ── corrections / waste / removals (afternoon) ───────────────────────
    if (day === 30) correct('Eggs', -2, 'count', day); // recount finds two fewer
    if (day === 22) correct('Butter', 1, 'count', day); // found an extra stick
    if (day === 55) correct('Rice', 300, 'g', day); // half-bag behind the shelf
    if (day === 24) discard('Greek Yogurt', day); // expired — wasted, not eaten
    if (day === 9) remove('Old Takeout', day); // tossed, no waste tracking

    // ── evening shopping (restocking) ────────────────────────────────────
    const shopDay = dow === 5 && !SKIPPED_SHOP_DAYS.has(day);
    if (shopDay) {
      const eggs = stockOf('egg')!;
      if (eggs.qty <= 4) buy('Eggs', 12, 'count', day, shopId);
      buy('Milk', 1, 'bottle', day, shopId); // weekly milk
      const chicken = stockOf('chicken breast')!;
      if (chicken.qty < 400) buy('Chicken Breast', 1, 'kg', day, shopId);
      const rice = stockOf('rice')!;
      if (rice.qty < 500) buy('Rice', 2, 'kg', day, shopId); // bulk again
    }
    if (day === nextBananaDay) {
      // Irregular fruit purchases — 4–11 days apart, sometimes while stocked.
      buy('Bananas', 1, 'bunch', day, id('fruit'), 17);
      nextBananaDay = day + 4 + Math.floor(rand() * 8);
    }
    if (day === 1) buy('Rice', 5, 'kg', day, id('bulk'), 18); // bulk rice
    if (day === 10) buy('Olive Oil', 1, 'bottle', day, shopId);
    if (day === 8 || day === 40) buy('Pasta', 2, 'pack', day, shopId);
    if (day === 15) buy('Greek Yogurt', 4, 'count', day, shopId);
    if (day === 20) buy('Butter', 2, 'count', day, shopId);
    if (day === 4) buy('Old Takeout', 1, 'count', day, id('takeout'));
  }

  events.sort((a, b) => a.at.localeCompare(b.at));

  return {
    seed,
    days: SIM_DAYS,
    startAt: SIM_START_ISO,
    endAt: at(SIM_DAYS - 1, 23),
    startingInventory,
    events,
    purchases,
    consumptions,
    scans,
    truth,
    balanceLog,
    products: Object.fromEntries(
      [...stock.entries()].map(([k, s]) => [
        k,
        { name: s.name, category: s.category, unit: s.unit, location: s.location },
      ]),
    ),
  };
}

// ── time travel ──────────────────────────────────────────────────────────

/**
 * Truncate a simulation to a simulated "now": every record strictly at or
 * before `now`, plus inventory reconstructed by replaying the balance log.
 * Nothing after `now` leaks in — this is what makes backtests honest.
 */
export function sliceSimulation(sim: Simulation, now: Date): SimulationSlice {
  const ms = now.getTime();
  const before = (iso: string) => Date.parse(iso) <= ms;

  const inv = new Map<string, { qty: number; gone: boolean; firstAt: string }>();
  for (const p of sim.balanceLog) {
    if (!before(p.at)) continue;
    const prev = inv.get(p.key);
    inv.set(p.key, { qty: p.quantity, gone: !!p.gone, firstAt: prev?.firstAt ?? p.at });
  }

  const inventory: InventoryItem[] = [];
  for (const [key, b] of inv) {
    if (b.gone) continue;
    const m = sim.products[key];
    if (!m) continue;
    inventory.push({
      id: `sim-inv-${key}`,
      name: m.name,
      category: m.category,
      quantity: displayQty(b.qty),
      unit: m.unit,
      lowAt: 1,
      location: m.location,
      staple: false,
      addedAt: b.firstAt,
    });
  }

  return {
    inventory,
    events: sim.events.filter((e) => before(e.at)),
    purchases: sim.purchases.filter((p) => before(p.purchasedAt)),
    consumptions: sim.consumptions.filter((c) => before(c.cookedAt)),
    scans: sim.scans.filter((s) => before(s.createdAt)),
  };
}

/** Predictions as the engine would produce them on simulated `day`. */
export function predictAt(sim: Simulation, day: number): {
  now: Date;
  predictions: IngredientPrediction[];
} {
  const now = new Date(SIM_START_MS + day * DAY_MS + 18 * HOUR);
  const slice = sliceSimulation(sim, now);
  return {
    now,
    predictions: predictIngredients({
      ...slice,
      plans: [],
      list: [],
      prefs: DEFAULT_PREDICTION_PREFS,
      now,
    }),
  };
}

/** Nearest confirmed depletion for `key` strictly after `iso`. */
export function nextTruthDepletion(
  sim: Simulation,
  key: string,
  iso: string,
): TruthDepletion | null {
  return sim.truth.find((t) => t.key === key && t.at > iso) ?? null;
}

// ── backtest ─────────────────────────────────────────────────────────────

/**
 * Walk simulated time in `stepDays` increments. At each checkpoint the
 * engine sees only past data; predictions are recorded as snapshots, then
 * resolved/evaluated against the full event stream — the same pipeline the
 * app uses — plus an exact comparison against generator ground truth.
 */
export function backtest(
  sim: Simulation,
  opts: { fromDay?: number; toDay?: number; stepDays?: number } = {},
): BacktestResult {
  const fromDay = opts.fromDay ?? 21; // needs some history before predicting
  const toDay = opts.toDay ?? sim.days - 1;
  const stepDays = opts.stepDays ?? 7;

  let seq = 0;
  const genId = () => `bt-${++seq}`;
  const checkpoints: number[] = [];
  const predictions: IngredientPrediction[] = [];
  const confAt = new Map<string, IngredientPrediction['confidence']>();
  let snapshots: PredictionSnapshot[] = [];

  for (let d = fromDay; d <= toDay; d += stepDays) {
    checkpoints.push(d);
    const { now, predictions: preds } = predictAt(sim, d);
    predictions.push(...preds);
    for (const p of preds) confAt.set(`${p.key}@${now.toISOString()}`, p.confidence);
    snapshots = snapshots.concat(snapshotsToRecord(preds, snapshots, genId, now));
  }

  const simEnd = new Date(SIM_START_MS + toDay * DAY_MS + 23 * HOUR);
  const resolved = resolveSnapshots(
    snapshots,
    sim.events,
    sliceSimulation(sim, simEnd).inventory,
    simEnd, // simulated clock — never the real wall clock
  );
  const evaluation = evaluateSnapshots(resolved, sim.events);

  // Truth-based comparison: each snapshot's predicted depletion vs the
  // next *confirmed* depletion after it was recorded.
  const comparisons: DepletionComparison[] = [];
  for (const s of resolved) {
    if (!s.predictedDepletionAt) continue;
    const truthHit = nextTruthDepletion(sim, s.key, s.predictedAt);
    if (!truthHit) continue;
    comparisons.push({
      key: s.key,
      name: s.name,
      predictedAt: s.predictedAt,
      predictedDepletionAt: s.predictedDepletionAt,
      actualDepletionAt: truthHit.at,
      errorDays: Math.abs(Date.parse(s.predictedDepletionAt) - Date.parse(truthHit.at)) / DAY_MS,
      confidence: confAt.get(`${s.key}@${s.predictedAt}`) ?? 'low',
    });
  }
  const truthMaeDays = comparisons.length
    ? comparisons.reduce((a, c) => a + c.errorDays, 0) / comparisons.length
    : null;
  const truthWithinTwoDaysPct = comparisons.length
    ? (comparisons.filter((c) => c.errorDays <= 2).length / comparisons.length) * 100
    : null;

  return {
    checkpoints,
    predictions,
    snapshots: resolved,
    evaluation,
    comparisons,
    truthMaeDays,
    truthWithinTwoDaysPct,
  };
}
