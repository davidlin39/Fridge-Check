/**
 * Personalized fridge memory: ingredient normalization, learned-staple
 * scoring, and personalized restock recommendations.
 *
 * Pure functions — deterministic, offline, no AI calls. All inputs come
 * from the app state (scans, purchases, inventory, preferences) and a
 * `now` timestamp so tests are reproducible.
 *
 * Scoring (weights configurable via PersonalizationConfig):
 *
 *   stapleScore = w_scan  * scanFrequency
 *               + w_purch * purchaseFrequency
 *               + w_rec   * recencyScore
 *
 *   scanFrequency     = fraction of the last `scanWindow` relevant scans
 *                       containing the ingredient (scans that couldn't see
 *                       the item's location are excluded from the divisor)
 *   purchaseFrequency = min(distinctBatchesLast30d / purchaseTarget, 1)
 *   recencyScore      = exp(-daysSinceLastObservation / recencyDecayDays)
 *
 * When a signal has no source data at all (e.g. zero scans), its weight is
 * redistributed across the signals that do have data — a missing signal is
 * never scored as 0. Scores are clamped to [0, 1]. An ingredient is only
 * auto-classified once it has >= minObservations total observations
 * (scan appearances + purchase batches); otherwise it stays unclassified
 * ("new user" path — no fabricated personalization).
 */

import { normalizeName } from './inventory';
import type {
  Category,
  IngredientPreference,
  InventoryItem,
  Purchase,
  ScanRecord,
  Unit,
} from './types';

export interface PersonalizationConfig {
  weights: { scan: number; purchase: number; recency: number };
  thresholds: { staple: number; frequent: number; occasional: number };
  /** How many recent scans count toward scanFrequency. */
  scanWindow: number;
  /** Rolling window for purchase-frequency counting. */
  purchaseWindowDays: number;
  /** Distinct purchase batches in the window for a full score of 1. */
  purchaseTarget: number;
  /** exp() decay constant for recency. */
  recencyDecayDays: number;
  /** Minimum total observations before auto-classification. */
  minObservations: number;
  /** How long a dismissed recommendation stays hidden. */
  dismissDays: number;
}

export const DEFAULT_PERSONALIZATION: PersonalizationConfig = {
  weights: { scan: 0.5, purchase: 0.3, recency: 0.2 },
  thresholds: { staple: 0.8, frequent: 0.6, occasional: 0.3 },
  scanWindow: 10,
  purchaseWindowDays: 30,
  purchaseTarget: 4,
  recencyDecayDays: 30,
  minObservations: 3,
  dismissDays: 14,
};

export type StapleClass = 'staple' | 'frequent' | 'occasional' | 'rare' | 'insufficient';

// ── normalization ───────────────────────────────────────────────────────

const SINGULAR_EXCEPTIONS = new Set([
  'asparagus', 'couscous', 'hummus', 'molasses', 'molasses',
]);

/**
 * Conservative ingredient key: lowercase + whitespace collapse, then a
 * naive singularization of the LAST word only. 'Eggs'→'egg',
 * 'Chicken Breasts'→'chicken breast', 'tomatoes'→'tomato'. Multi-word
 * identities are preserved, so 'almond milk' never merges with 'milk' and
 * 'greek yogurt' never merges with 'yogurt'.
 */
export function normalizeIngredient(name: string): string {
  const base = normalizeName(name);
  const words = base.split(' ');
  const last = words[words.length - 1];
  words[words.length - 1] = singularize(last);
  return words.join(' ');
}

function singularize(word: string): string {
  if (word.length <= 2 || SINGULAR_EXCEPTIONS.has(word)) return word;
  if (/(ss|us|is)$/.test(word)) return word; // hummus, couscous, anis…
  if (/ies$/.test(word)) return word.slice(0, -3) + 'y'; // berries→berry
  if (/oes$/.test(word)) return word.slice(0, -2); // tomatoes→tomato
  if (/(ses|xes|zes|ches|shes)$/.test(word)) return word.slice(0, -2); // dishes→dish
  if (/s$/.test(word)) return word.slice(0, -1); // eggs→egg
  return word;
}

// ── history extraction ──────────────────────────────────────────────────

const DAY_MS = 86_400_000;

function daysBetween(iso: string, now: Date): number {
  return Math.max(0, (now.getTime() - new Date(iso).getTime()) / DAY_MS);
}

/** Scan ids are 'camera'|'library' only — recipe scans are never recorded. */
function relevantScans(scans: ScanRecord[]): ScanRecord[] {
  return scans
    .filter((s) => s.source === 'camera' || s.source === 'library')
    .slice(0, DEFAULT_PERSONALIZATION.scanWindow);
}

/** Locations a scan plausibly observed (undefined = no location data). */
function scanCoversLocation(s: ScanRecord, location: string | undefined): boolean {
  if (!location) return true;
  const locs = new Set(
    s.detections.map((d) => d.location).filter((l): l is NonNullable<typeof l> => Boolean(l)),
  );
  // No location info in the scan → assume full coverage.
  if (locs.size === 0) return true;
  return locs.has(location as never);
}

export interface IngredientProfile {
  key: string;
  displayName: string;
  category: Category;
  /** Scan appearances inside the window, over scans covering its location. */
  scanCount: number;
  scanTotal: number;
  /** Distinct purchase batches in the rolling window, and all-time. */
  batchesWindow: number;
  batchesTotal: number;
  /** Days since the last scan sighting or purchase; null if never seen. */
  daysSinceObserved: number | null;
  /** Total observations (scan hits + distinct purchase batches). */
  observations: number;
}

/**
 * Builds the habit profile for one normalized ingredient. `scans` should
 * be pre-sorted newest-first (AppState stores them that way).
 */
export function ingredientProfile(
  name: string,
  args: {
    scans: ScanRecord[];
    purchases: Purchase[];
    inventory: InventoryItem[];
    now: Date;
    config?: PersonalizationConfig;
  },
): IngredientProfile {
  const cfg = args.config ?? DEFAULT_PERSONALIZATION;
  const key = normalizeIngredient(name);
  const windowDays = cfg.purchaseWindowDays;

  const invItem = args.inventory.find((it) => normalizeIngredient(it.name) === key);
  const location: string | undefined =
    invItem?.location ??
    args.scans
      .flatMap((s) => s.detections)
      .find((d) => normalizeIngredient(d.name) === key)?.location ??
    undefined;

  const window = relevantScans(args.scans);
  const covering = window.filter((s) => scanCoversLocation(s, location));
  const hits = covering.filter((s) =>
    s.detections.some((d) => normalizeIngredient(d.name) === key),
  );

  const batches = new Set<string>();
  const batchesInWindow = new Set<string>();
  let lastPurchaseMs = -Infinity;
  for (const p of args.purchases) {
    if (normalizeIngredient(p.name) !== key) continue;
    const batch = p.batchId ?? p.id;
    batches.add(batch);
    const ms = new Date(p.purchasedAt).getTime();
    lastPurchaseMs = Math.max(lastPurchaseMs, ms);
    if (nowMs(args.now) - ms <= windowDays * DAY_MS) batchesInWindow.add(batch);
  }

  let lastSeenMs = -Infinity;
  for (const s of window) {
    if (!s.detections.some((d) => normalizeIngredient(d.name) === key)) continue;
    lastSeenMs = Math.max(lastSeenMs, new Date(s.createdAt).getTime());
  }
  if (invItem) {
    lastSeenMs = Math.max(lastSeenMs, new Date(invItem.addedAt).getTime());
  }

  const lastMs = Math.max(lastSeenMs, lastPurchaseMs);
  const displayName =
    invItem?.name ??
    [...args.purchases].reverse().find((p) => normalizeIngredient(p.name) === key)?.name ??
    window.flatMap((s) => s.detections).find((d) => normalizeIngredient(d.name) === key)?.name ??
    name.trim();

  return {
    key,
    displayName,
    category: invItem?.category ?? lastCategory(window, key) ?? lastPurchaseCategory(args.purchases, key) ?? 'other',
    scanCount: hits.length,
    scanTotal: covering.length,
    batchesWindow: batchesInWindow.size,
    batchesTotal: batches.size,
    daysSinceObserved: lastMs === -Infinity ? null : daysBetween(new Date(lastMs).toISOString(), args.now),
    observations: hits.length + batches.size,
  };
}

const nowMs = (d: Date) => d.getTime();

function lastCategory(scans: ScanRecord[], key: string): Category | undefined {
  for (const s of scans) {
    const d = s.detections.find((x) => normalizeIngredient(x.name) === key);
    if (d) return d.category;
  }
  return undefined;
}

function lastPurchaseCategory(purchases: Purchase[], key: string): Category | undefined {
  for (const p of [...purchases].reverse()) {
    if (normalizeIngredient(p.name) === key) return p.category;
  }
  return undefined;
}

// ── scoring ─────────────────────────────────────────────────────────────

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function scanFrequency(p: IngredientProfile): number | null {
  if (p.scanTotal === 0) return null; // no covering scans — signal missing
  return clamp01(p.scanCount / p.scanTotal);
}

export function purchaseFrequency(p: IngredientProfile, config = DEFAULT_PERSONALIZATION): number {
  return clamp01(p.batchesWindow / Math.max(1, config.purchaseTarget));
}

export function recencyScore(p: IngredientProfile, config = DEFAULT_PERSONALIZATION): number | null {
  if (p.daysSinceObserved === null) return null;
  return clamp01(Math.exp(-p.daysSinceObserved / config.recencyDecayDays));
}

/**
 * Weighted staple score, reweighting over the signals that actually have
 * data (`null` signals drop out). `hasPurchaseData` is false only when the
 * user has literally no purchases at all — a zero batch count with a real
 * history is a real zero, not missing data.
 */
export function stapleScore(
  p: IngredientProfile,
  history: { hasScans: boolean; hasPurchases: boolean },
  config = DEFAULT_PERSONALIZATION,
): number | null {
  const parts: { w: number; v: number }[] = [];
  const sf = history.hasScans ? scanFrequency(p) : null;
  if (sf !== null) parts.push({ w: config.weights.scan, v: sf });
  const pf = history.hasPurchases ? purchaseFrequency(p, config) : null;
  if (pf !== null) parts.push({ w: config.weights.purchase, v: pf });
  const rs = recencyScore(p, config);
  if (rs !== null) parts.push({ w: config.weights.recency, v: rs });
  const wsum = parts.reduce((a, x) => a + x.w, 0);
  if (wsum === 0) return null;
  return clamp01(parts.reduce((a, x) => a + x.w * x.v, 0) / wsum);
}

export function classify(
  score: number | null,
  observations: number,
  config = DEFAULT_PERSONALIZATION,
): StapleClass {
  if (score === null || observations < config.minObservations) return 'insufficient';
  if (score >= config.thresholds.staple) return 'staple';
  if (score >= config.thresholds.frequent) return 'frequent';
  if (score >= config.thresholds.occasional) return 'occasional';
  return 'rare';
}

// ── recommendations ─────────────────────────────────────────────────────

export type RecommendationType = 'out' | 'low' | 'missing' | 'possible-missing';

export interface RestockRecommendation {
  key: string;
  name: string;
  category: Category;
  unit: Unit;
  quantity: number;
  type: RecommendationType;
  /** Human-readable "why" — never a raw score. */
  explanation: string;
  /** Learned staple/frequent vs manual 'always-keep' preference. */
  learned: boolean;
  /** true for 'possible-missing' — requires user confirmation. */
  requiresConfirmation: boolean;
}

function preferenceFor(
  prefs: IngredientPreference[],
  key: string,
): IngredientPreference | undefined {
  return prefs.find((p) => p.normalizedName === key);
}

function isDismissed(pref: IngredientPreference | undefined, now: Date): boolean {
  return Boolean(pref?.dismissedUntil && new Date(pref.dismissedUntil).getTime() > now.getTime());
}

/** All normalized names the app knows about (inventory + scans + purchases + prefs). */
function knownKeys(args: {
  inventory: InventoryItem[];
  scans: ScanRecord[];
  purchases: Purchase[];
  preferences: IngredientPreference[];
}): { key: string; name: string }[] {
  const seen = new Map<string, string>();
  const add = (n: string) => {
    const k = normalizeIngredient(n);
    if (k && !seen.has(k)) seen.set(k, n);
  };
  for (const it of args.inventory) add(it.name);
  for (const p of args.purchases) add(p.name);
  for (const s of args.scans) for (const d of s.detections) add(d.name);
  for (const p of args.preferences) add(p.displayName);
  return [...seen.entries()].map(([key, name]) => ({ key, name }));
}

/**
 * Personalized restock recommendations.
 *
 * Sources: manual 'always' preferences, inventory `staple` flags, and
 * learned staple/frequent profiles. Filters: 'never' preferences,
 * dismissed-until rows, items already on the unchecked list. Nothing is
 * auto-added — 'possible-missing' rows always require confirmation, and
 * absence from a single photograph is never, by itself, evidence.
 */
export function restockRecommendations(
  args: {
    inventory: InventoryItem[];
    scans: ScanRecord[];
    purchases: Purchase[];
    preferences: IngredientPreference[];
    listNames: Set<string>; // normalized keys already on the unchecked list
    now?: Date;
    config?: PersonalizationConfig;
  },
): RestockRecommendation[] {
  const cfg = args.config ?? DEFAULT_PERSONALIZATION;
  const now = args.now ?? new Date();
  const onList = new Set([...args.listNames].map(normalizeIngredient));
  const hasScans = args.scans.length > 0;
  const hasPurchases = args.purchases.length > 0;

  const out: RestockRecommendation[] = [];
  for (const { key, name } of knownKeys(args)) {
    const pref = preferenceFor(args.preferences, key);
    if (pref?.preference === 'never' || isDismissed(pref, now)) continue;
    if (onList.has(key)) continue;

    const inv = args.inventory.find((it) => normalizeIngredient(it.name) === key);
    const profile = ingredientProfile(name, { ...args, now, config: cfg });
    const score = stapleScore(profile, { hasScans, hasPurchases }, cfg);
    const cls = classify(score, profile.observations, cfg);
    const learned = cls === 'staple' || cls === 'frequent';
    const alwaysPref = pref?.preference === 'always';
    const manualStaple = Boolean(inv?.staple) || alwaysPref;

    const displayName = pref?.displayName ?? inv?.name ?? profile.displayName;
    const unit = pref?.preferredUnit ?? inv?.unit ?? 'count';
    const baseQty = pref?.preferredQuantity ?? Math.max(1, (inv?.lowAt ?? 1) + 1);

    if (inv) {
      if (!(manualStaple || learned)) continue;
      if (inv.quantity <= 0) {
        out.push({
          key, name: displayName, category: inv.category, unit,
          quantity: baseQty, type: 'out',
          explanation: alwaysPref
            ? 'You always keep this stocked'
            : learned
              ? habitLine(profile)
              : 'A staple you marked — now out of stock',
          learned, requiresConfirmation: false,
        });
      } else if (inv.quantity <= inv.lowAt) {
        out.push({
          key, name: displayName, category: inv.category, unit,
          quantity: Math.max(1, inv.lowAt + 1 - inv.quantity), type: 'low',
          explanation: alwaysPref
            ? 'You always keep this stocked — running low'
            : learned
              ? `${habitLine(profile)} — running low`
              : 'Running low',
          learned, requiresConfirmation: false,
        });
      }
      continue;
    }

    // No inventory row at all.
    if (manualStaple || learned) {
      out.push({
        key, name: displayName, category: profile.category, unit,
        quantity: baseQty, type: 'missing',
        explanation: alwaysPref
          ? 'You always keep this stocked — no inventory entry'
          : `${habitLine(profile)} — not in your inventory`,
        learned, requiresConfirmation: false,
      });
    } else if (cls === 'occasional' && profile.observations >= cfg.minObservations) {
      out.push({
        key, name: displayName, category: profile.category, unit,
        quantity: baseQty, type: 'possible-missing',
        explanation: `${habitLine(profile)} — possibly out, needs confirmation`,
        learned: false, requiresConfirmation: true,
      });
    }
  }
  const order: Record<RecommendationType, number> = {
    out: 0, low: 1, missing: 2, 'possible-missing': 3,
  };
  return out.sort((a, b) => order[a.type] - order[b.type] || a.name.localeCompare(b.name));
}

/** Short habit sentence for explanations — no raw scores. */
export function habitLine(p: IngredientProfile): string {
  const bits: string[] = [];
  if (p.batchesWindow > 0) {
    bits.push(`Purchased ${p.batchesWindow}× this month`);
  } else if (p.batchesTotal > 0 && p.daysSinceObserved !== null) {
    bits.push(`Last purchased ${Math.floor(p.daysSinceObserved)}d ago`);
  }
  if (p.scanCount > 0 && p.scanTotal > 0) {
    bits.push(`seen in ${p.scanCount} of your last ${p.scanTotal} scans`);
  }
  return bits.join(' · ') || 'Regularly kept';
}

/** True once the user has enough signal for learned recommendations. */
export function hasSufficientHistory(
  args: { scans: ScanRecord[]; purchases: Purchase[] },
  config = DEFAULT_PERSONALIZATION,
): boolean {
  const observations =
    relevantScans(args.scans).length +
    new Set(args.purchases.map((p) => p.batchId ?? p.id)).size;
  return observations >= config.minObservations;
}

/** Common staples offered to new users for manual selection. */
export const COMMON_STAPLES: { name: string; category: Category; unit: Unit }[] = [
  { name: 'Eggs', category: 'dairy', unit: 'count' },
  { name: 'Whole Milk', category: 'dairy', unit: 'bottle' },
  { name: 'Bread', category: 'bakery', unit: 'pack' },
  { name: 'Butter', category: 'dairy', unit: 'pack' },
  { name: 'Chicken Breast', category: 'meat', unit: 'pack' },
  { name: 'Rice', category: 'pantry', unit: 'pack' },
  { name: 'Pasta', category: 'pantry', unit: 'pack' },
  { name: 'Olive Oil', category: 'condiments', unit: 'bottle' },
  { name: 'Bananas', category: 'produce', unit: 'count' },
  { name: 'Apples', category: 'produce', unit: 'count' },
  { name: 'Onions', category: 'produce', unit: 'count' },
  { name: 'Tomatoes', category: 'produce', unit: 'count' },
];
