import { describe, expect, it } from 'vitest';

import { ingredientKey } from '@/domain/matching';
import { deriveEvents } from '@/domain/predictions';
import {
  backtest,
  generateSimulation,
  nextTruthDepletion,
  predictAt,
  SIM_START_MS,
  sliceSimulation,
} from '@/dev/simulator';

const DAY = 86_400_000;
const sim = generateSimulation(42);
const onDay = (d: number) => new Date(SIM_START_MS + d * DAY + 18 * 3_600_000);
const dayOf = (iso: string) => Math.floor((Date.parse(iso) - SIM_START_MS) / DAY);

describe('generateSimulation', () => {
  it('is deterministic — same seed, identical fixture', () => {
    const a = generateSimulation(42);
    const b = generateSimulation(42);
    expect(a).toEqual(b);
  });

  it('different seeds differ (irregular purchases move)', () => {
    const a = generateSimulation(42);
    const b = generateSimulation(7);
    expect(JSON.stringify(a.events)).not.toBe(JSON.stringify(b.events));
  });

  it('covers 90 days', () => {
    expect(sim.days).toBe(90);
    const last = sim.events[sim.events.length - 1];
    expect(dayOf(last.at)).toBeLessThan(90);
    expect(dayOf(last.at)).toBeGreaterThanOrEqual(80);
  });

  it('has regular egg consumption', () => {
    const eggs = sim.events.filter((e) => e.key === 'egg' && e.kind === 'consumed');
    expect(eggs.length).toBeGreaterThan(60); // near-daily use
    const gaps = eggs.slice(1).map((e, i) => Date.parse(e.at) - Date.parse(eggs[i].at));
    const meanGap = gaps.reduce((a, g) => a + g, 0) / gaps.length;
    expect(meanGap / DAY).toBeLessThan(1.5); // steady cadence
  });

  it('buys milk weekly', () => {
    const milk = sim.purchases.filter((p) => ingredientKey(p.name) === 'milk');
    expect(milk.length).toBeGreaterThanOrEqual(12); // ~13 Saturdays in 90 days
    const days = milk.map((p) => dayOf(p.purchasedAt));
    const intervals = days.slice(1).map((d, i) => d - days[i]);
    expect(Math.min(...intervals)).toBe(7);
    expect(Math.max(...intervals)).toBeLessThanOrEqual(14); // one skipped trip
  });

  it('buys bananas at irregular intervals', () => {
    const bananas = sim.purchases.filter((p) => ingredientKey(p.name) === 'banana');
    expect(bananas.length).toBeGreaterThanOrEqual(8);
    const days = bananas.map((p) => dayOf(p.purchasedAt));
    const intervals = days.slice(1).map((d, i) => d - days[i]);
    expect(new Set(intervals).size).toBeGreaterThan(2); // irregular
    expect(Math.min(...intervals)).toBeGreaterThanOrEqual(4);
    expect(Math.max(...intervals)).toBeLessThanOrEqual(11);
  });

  it('changes chicken consumption habits mid-simulation', () => {
    const cooked = sim.events.filter(
      (e) => e.key === 'chicken breast' && e.kind === 'consumed',
    );
    const early = cooked.filter((e) => dayOf(e.at) < 45);
    const late = cooked.filter((e) => dayOf(e.at) >= 45);
    const earlyRate = early.reduce((a, e) => a + (e.quantity ?? 0), 0) / 45;
    const lateRate = late.reduce((a, e) => a + (e.quantity ?? 0), 0) / 45;
    expect(earlyRate / lateRate).toBeGreaterThan(2); // clear regime change
  });

  it('buys rice in bulk', () => {
    const rice = sim.purchases.filter((p) => ingredientKey(p.name) === 'rice');
    expect(rice.length).toBeGreaterThanOrEqual(1);
    expect(rice.some((p) => p.unit === 'kg' && p.quantity >= 2)).toBe(true);
  });

  it('includes occasional groceries with sparse history', () => {
    const olives = sim.purchases.filter((p) => ingredientKey(p.name) === 'olive oil');
    expect(olives.length).toBe(1);
  });

  it('records corrections, discards, removals, cooked meals, restocks, scans', () => {
    const kinds = new Set(sim.events.map((e) => e.kind));
    for (const k of ['purchased', 'consumed', 'correction', 'discarded', 'observed', 'removed']) {
      expect(kinds.has(k as never), `missing event kind ${k}`).toBe(true);
    }
    expect(sim.consumptions.length).toBeGreaterThan(10); // cooked meals
    expect(sim.scans.length).toBeGreaterThan(3);
    expect(
      sim.events.filter((e) => e.kind === 'correction').length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('records confirmed depletions with real timestamps', () => {
    expect(sim.truth.length).toBeGreaterThanOrEqual(3);
    const keys = new Set(sim.truth.map((t) => t.key));
    expect(keys.has('egg')).toBe(true);
    for (const t of sim.truth) expect(Date.parse(t.at)).toBeGreaterThan(SIM_START_MS);
  });

  it('stored events suppress derived twins — cooked meals never double-count', () => {
    const merged = deriveEvents({
      purchases: sim.purchases,
      consumptions: sim.consumptions,
      scans: sim.scans,
      events: sim.events,
    });
    const storedCount = sim.events.length;
    // Derived rows only add: scan observations are already stored? No —
    // scans derive 'observed' events (app stores them too), so every
    // purchase/consumption/scan twin must dedupe against the stored one.
    const derivedOnly = merged.filter((e) => e.id.startsWith('derived:'));
    expect(derivedOnly).toHaveLength(0);
    expect(merged.length).toBe(storedCount);
  });
});

describe('sliceSimulation — advancing simulated time', () => {
  it('truncates every collection at the simulated now', () => {
    const slice = sliceSimulation(sim, onDay(30));
    expect(slice.events.every((e) => Date.parse(e.at) <= Date.parse(onDay(30).toISOString()))).toBe(true);
    expect(slice.events.length).toBeLessThan(sim.events.length);
    expect(slice.purchases.length).toBeLessThan(sim.purchases.length);
  });

  it('replays inventory balances at the checkpoint', () => {
    const early = sliceSimulation(sim, onDay(5));
    const late = sliceSimulation(sim, onDay(80));
    const riceEarly = early.inventory.find((i) => i.name === 'Rice')!;
    const riceLate = late.inventory.find((i) => i.name === 'Rice')!;
    // 5000g − 4 days × 55g − one 150g fried-rice meal = 4630g
    expect(riceEarly.quantity).toBeCloseTo(4630, 0);
    expect(riceLate.quantity).toBeLessThan(5000);
  });

  it('removed items disappear; discarded items stay at zero', () => {
    const slice = sliceSimulation(sim, onDay(30));
    expect(slice.inventory.find((i) => i.name === 'Old Takeout')).toBeUndefined();
    const yogurt = slice.inventory.find((i) => i.name === 'Greek Yogurt')!;
    expect(yogurt.quantity).toBe(0);
  });

  it('prevents future leakage — predictions at day X see nothing later', () => {
    const { now, predictions } = predictAt(sim, 40);
    const slice = sliceSimulation(sim, now);
    const maxEvent = Math.max(...slice.events.map((e) => Date.parse(e.at)));
    expect(maxEvent).toBeLessThanOrEqual(now.getTime());
    expect(predictions.length).toBeGreaterThan(0);
  });
});

describe('predictAt — engine on synthetic data', () => {
  it('produces an egg depletion forecast from regular consumption', () => {
    const { predictions } = predictAt(sim, 40);
    const egg = predictions.find((p) => p.key === 'egg')!;
    expect(egg.confidence).not.toBe('insufficient');
    expect(egg.dailyRate).toBeGreaterThan(0.5);
    expect(egg.dailyRate).toBeLessThan(3);
    expect(egg.depletionAt).not.toBeNull();
  });

  it('learns milk cadence from weekly purchases', () => {
    const { predictions } = predictAt(sim, 60);
    const milk = predictions.find((p) => p.key === 'milk')!;
    expect(milk.nextPurchaseAt).not.toBeNull();
    expect(milk.explanation).toMatch(/every ~[78] days/);
  });

  it('flags insufficient confidence for sparse occasional items', () => {
    const { predictions } = predictAt(sim, 15);
    const olive = predictions.find((p) => p.key === 'olive oil');
    // One purchase, one consumption — cannot fabricate an estimate.
    if (olive) {
      expect(['insufficient', 'low']).toContain(olive.confidence);
      expect(olive.depletionAt).toBeNull();
    }
  });
});

describe('backtest — predicted vs actual depletion', () => {
  const result = backtest(sim);

  it('evaluates real checkpoints with resolved outcomes', () => {
    expect(result.checkpoints.length).toBeGreaterThanOrEqual(9);
    expect(result.snapshots.length).toBeGreaterThan(0);
    expect(result.evaluation.evaluated).toBeGreaterThan(0);
  });

  it('produces predicted-vs-actual comparisons with finite error', () => {
    expect(result.comparisons.length).toBeGreaterThan(0);
    for (const c of result.comparisons) {
      expect(Date.parse(c.actualDepletionAt)).toBeGreaterThan(Date.parse(c.predictedAt));
      expect(c.errorDays).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(c.errorDays)).toBe(true);
    }
    expect(result.truthMaeDays).not.toBeNull();
    expect(result.truthMaeDays!).toBeLessThan(14); // engine is meaningfully close
    expect(result.truthWithinTwoDaysPct).not.toBeNull();
  });

  it('restocked predictions are invalidated, not counted as hits', () => {
    const invalidated = result.snapshots.filter((s) => s.outcome === 'invalidated');
    expect(invalidated.length).toBeGreaterThan(0); // weekly milk restocks
    // …and invalidated snapshots never enter the metric denominators.
    expect(result.evaluation.evaluated).toBe(
      result.snapshots.filter((s) => s.outcome === 'depleted').length,
    );
  });

  it('finds no truth depletion for keys that never stocked out', () => {
    const neverDepleted = sim.products['olive oil'] ? 'olive oil' : 'rice';
    expect(
      nextTruthDepletion(sim, neverDepleted, sim.events[sim.events.length - 1].at),
    ).toBeNull();
  });

  it('is deterministic end to end', () => {
    expect(backtest(sim).comparisons).toEqual(result.comparisons);
    expect(backtest(generateSimulation(42)).evaluation).toEqual(result.evaluation);
  });
});

describe('isolation', () => {
  it('fixture contains only plain data — no user ids, no remote ids, no secrets', () => {
    const json = JSON.stringify(sim);
    expect(json).not.toMatch(/user_id|userId|access_token|refresh_token/);
    expect(Object.keys(sim).sort()).toEqual([
      'balanceLog',
      'consumptions',
      'days',
      'endAt',
      'events',
      'products',
      'purchases',
      'scans',
      'seed',
      'startAt',
      'startingInventory',
      'truth',
    ]);
  });
});
