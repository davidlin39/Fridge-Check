# Predictive Restocking — Phase 7

All prediction logic lives in `mobile/src/domain/predictions.ts` — pure,
deterministic TypeScript, fully unit-tested. **No OpenAI calls** are made
for predictions; everything derives from local history.

## Inputs

`predictIngredients()` merges two streams:

- **Stored events** (`state.events`, table `inventory_events`) — emitted by
  the store whenever inventory changes:
  `purchased` (list checkout), `consumed` (mark-as-cooked), `discarded`,
  `correction` (manual add/edit/adjust), `observed` (confirmed scan),
  `removed` (delete without waste).
- **Derived events** — synthesized on the fly from `purchase_history`,
  `meal_consumption_history`, and `scan_history`, for items that predate
  Phase 7 tracking.

Dedupe: derived events carry a `sourceId` (`batchId:key`, `scanId:key`).
A stored event with the same `(kind, sourceId, key)` suppresses its
derived twin, so cooked meals never count twice and re-syncs are
idempotent. Cooked entries are excluded from the meal forecast, and
baseline draw on a meal day uses `max(meal, baseline)` rather than
`meal + baseline` — the meal *is* the consumption.

Unobserved days are **never** treated as confirmed zero consumption, and
a scan that doesn't see an item is never treated as proof it was consumed.

## Algorithm

### Consumption rate (EWMA)

For each consumption-like event pair `(tᵢ₋₁ → tᵢ)`:
`rateᵢ = qtyᵢ_base / days(tᵢ₋₁ → tᵢ)`, then
`r ← r·(1−α) + rateᵢ·α` per interval in chronological order, with
`α = 0.3` (configurable via `PredictionConfig`). Events are converted to
base units first (g / ml / each via `domain/matching.ts`); incompatible
units never mix.

Days remaining = `currentQty_base / dailyRate_base`;
depletion date = now + days remaining. Zero quantity → 0 days. Unknown
quantity (missing or mixed incompatible units) → `null`, never a guess.

### Purchase-cadence fallback

When consumption data is insufficient, `purchaseCadence()` computes the
mean interval between distinct purchase **batches** (same `batchId` buys
count once) and predicts `nextPurchaseAt`. This is a *replenishment*
prediction — displayed as "You usually buy X every ~7 days" and kept
visually/logically separate from depletion.

### Confidence

`high` (≥4 intervals, fresh data), `medium` (≥2 intervals or strong
cadence), `low` (single signal or stale data), `insufficient` (no usable
signal → no estimate rendered). Confidence is qualitative, **not** a
calibrated probability, and every prediction carries a human-readable
`explanation` string ("Based on your consumption over the last 3 weeks",
"You usually buy milk every ~7 days", "Your upcoming meals require 4
additional eggs").

### Meal shortage simulation

`upcomingMealNeeds()` aggregates uncooked plan entries in chronological
order (scaled by entry servings, base units). `earliestMealShortage()`
walks the timeline, subtracting `max(meal draw, baseline draw)` per day,
and reports the first day balance goes negative with `shortBy` and the
meal name.

### Suggested quantities

`suggestedQty = dailyRate × (coverageDays + safetyDays) − onHand − onList`
(open, unchecked list rows count against need — no double-adding),
converted back to the item's display unit. Reminder eligibility:
`daysRemaining ≤ reminderDays`, `nextPurchaseAt` overdue, or an upcoming
meal shortage — subject to confidence, `autoSuggest`, dismiss/never prefs,
and dedupe against Phase 5 essentials cards and open list names.

## Preferences (`prediction_preferences` → `state.predictionPrefs`)

| Field | Default | UI |
|---|---|---|
| `shoppingDays` | `[6]` (Sat) | Settings → Predictions → weekday chips |
| `coverageDays` | 7 | stepper 1–30 |
| `reminderDays` | 3 | stepper 1–14 |
| `safetyDays` | 1 | stepper 0–14 |
| `autoSuggest` | true | "Proactive suggestions" toggle |
| `notificationsEnabled` | false | permission-gated toggle |

## Notifications

`mobile/src/lib/notifications.ts` wraps `expo-notifications` with a
**lazy import** so web export and Expo Go never load the native module.
The store effect calls `syncNotifications(plannedNotifications(...))`,
which cancels **all** scheduled notifications then re-schedules the
current plan — retracted predictions disappear automatically and there
can be no duplicates. Permission is requested only when the user enables
the toggle; denial keeps predictions fully functional.

`plannedNotifications` emits three kinds: `depletion` (fires at the
predicted depletion date), `meal-shortage` (morning before the shortage
day), `shopping-day` (morning of each configured weekday, next week out).

> **`expo-notifications` needs a development build** — remote/local push
> isn't available in Expo Go on SDK 53+ (Android) and scheduling requires
> the native module. `npx expo run:ios` / `eas build --profile development`.
> Everything else in Phase 7 works in Expo Go and on web.

## Accuracy evaluation

`prediction_history` snapshots are recorded at most once per key per day
(`snapshotsToRecord`) and resolved by `resolveSnapshots`: the first
post-prediction `purchased` event → `restocked` (excluded — can't judge
the depletion estimate), first `consumed`/`correction` drop → `depleted`,
60-day expiry → `expired`. `evaluateSnapshots()` then reports MAE on
depletion dates, MAE on rates (vs realized consumption between prediction
and resolution), % within 2 days, and `evaluated` count — **only** over
`depleted` outcomes, so restocking never fabricates accuracy. Snapshots
are append-only history; evaluation reads only events *after* each
snapshot's `predictedAt`, preventing future-data leakage.

## Database — `supabase/migrations/0004_predictions.sql`

- `inventory_events` (kind check-constraint, dedupe index on
  `user_id+kind+source_id+name`, `at` index)
- `prediction_preferences` (one row per user, upsert)
- `prediction_history` (snapshot + outcome columns)

RLS ownership policies on all three; idempotent (`IF NOT EXISTS`,
`ON CONFLICT DO NOTHING` on policies). Earlier migrations untouched.
Apply via SQL Editor or `supabase db push`.

## Limitations

- Rates are per-ingredient base-unit aggregates — package sizes are
  opaque (a "bottle" is never decomposed into ml).
- Corrections are informational, not rate inputs (they don't imply
  consumption direction).
- EWMA adapts slowly by design (α=0.3); a regime change takes a few
  observed intervals to move the estimate.
- Predictions are per-user; no household pooling.

## Testing

`src/domain/__tests__/predictions.test.ts` (43 tests): new users, steady
and irregular consumption, EWMA weighting, unit conversion, zero and
unknown quantities, corrections vs consumption, stored/derived dedupe,
meal shortages (cooked exclusion, no double-count), multiple shopping
days, disabled-notifications planning, snapshot resolution/invalidation,
MAE metrics, and UTC boundary stability.

## Development simulator

`mobile/src/dev/simulator.ts` generates a **deterministic** 90-day
synthetic history (seeded PRNG, fixed start date) covering regular egg
consumption, weekly milk purchases, irregular banana purchases, a
chicken-consumption regime change, bulk rice, occasional groceries,
corrections, discards, removals, cooked meals, scan observations,
restocks, and confirmed depletions. Because the generator tracks true
balances, it knows each item's *actual* stockout moment (`sim.truth`) —
that's the ground truth predicted depletion dates are scored against.

- `sliceSimulation(sim, now)` truncates every collection and replays
  inventory at a simulated "now" — **no future-data leakage**.
- `predictAt(sim, day)` runs the real engine at that simulated day.
- `backtest(sim)` walks time in 7-day checkpoints, records snapshots,
  resolves them against later events via the production pipeline, and
  reports both snapshot-based metrics and exact truth-based MAE /
  within-2-days %.

The `/dev-simulator` screen (Settings → Developer, `__DEV__`-gated)
provides a time-advance stepper and a predicted-vs-actual table with
error days per ingredient plus aggregate backtest metrics.

**Isolation:** the module returns plain unattached domain objects — it
never imports AppContext, storage, Supabase, or the network, so fixture
data can never reach a real account or production database.
`src/dev/__tests__/simulator.test.ts` (25 tests) covers determinism,
every scripted behavior, truncation/replay, backtest metrics, and
isolation.
