# Personalization & Intelligent Restocking

How Fridge Check learns which groceries you regularly keep stocked and turns
that into restock recommendations. Everything is computed **locally and
deterministically** from your own history — no AI calls, no hidden data.

Source: `mobile/src/domain/personalization.ts`
Tests: `mobile/src/domain/__tests__/personalization.test.ts`

## Ingredients are normalized first

`normalizeIngredient(name)` lowercases, collapses whitespace, and
singularizes only the **last word**:

- `Eggs` / `Egg` / `EGGS` → `egg`
- `Chicken Breasts` → `chicken breast`
- `tomatoes` → `tomato`

Multi-word identities are preserved, so distinct products never merge:
`almond milk` ≠ `milk`, `greek yogurt` ≠ `yogurt`,
`chicken breast` ≠ `ground chicken`.

## The staple score

Each known ingredient gets a profile (`ingredientProfile`) built from:

- **Confirmed scans** (`scan_history`, sources `camera`/`library` — recipe
  screenshots are never recorded as scans)
- **Purchases** (`purchase_history`, grouped by `batch_id`)
- **Current inventory**

```
stapleScore = 0.50 × scanFrequency
            + 0.30 × purchaseFrequency
            + 0.20 × recencyScore
```

| Signal | Definition |
| --- | --- |
| `scanFrequency` | Fraction of the last **10** relevant scans containing the ingredient. Scans that couldn't see the item's storage location (e.g. a fridge-only photo vs. a pantry item) are excluded from the divisor — items are never penalized for being out of frame. |
| `purchaseFrequency` | `min(distinct purchase batches in the last 30 days / 4, 1)`. Two cartons bought in one checkout = one batch. |
| `recencyScore` | `exp(-daysSinceLastObservation / 30)`, where an observation is a scan sighting, a purchase, or the item's `addedAt`. |

All scores are clamped to `[0, 1]`.

**Missing signals are reweighted, not zeroed.** If you have scans but no
purchase history yet, the purchase weight redistributes across scan and
recency signals. A signal that *has* source data but a zero value (e.g. no
batches this month with real purchase history) is still a genuine zero.

All weights, thresholds, and windows live in `DEFAULT_PERSONALIZATION` and
can be overridden per call.

## Classification

An ingredient is only auto-classified once it has **≥ 3 total
observations** (scan appearances + distinct purchase batches) — below that
it stays `insufficient` and never drives recommendations.

| Score | Class |
| --- | --- |
| ≥ 0.80 | `staple` (regular staple) |
| ≥ 0.60 | `frequent` |
| ≥ 0.30 | `occasional` |
| < 0.30 | `rare` |

## Recommendations

`restockRecommendations()` emits four kinds, ordered
`out → low → missing → possible-missing`:

| Type | Meaning |
| --- | --- |
| `out` | Inventory row exists with `quantity ≤ 0` and the item qualifies (manual staple or learned staple/frequent). |
| `low` | `quantity ≤ lowAt` and the item qualifies. |
| `missing` | No inventory row, but the item is a manual or learned staple. Never claimed as definitely gone — the copy says "not in your inventory". |
| `possible-missing` | `occasional` item with no inventory row — always `requiresConfirmation`. |

Hard filters, applied before scoring:

- `never` preferences and active `dismissedUntil` rows suppress the item.
- Items already on the unchecked shopping list are skipped.
- Nothing is auto-added to the list or inventory — the user confirms.

Every recommendation carries a human `explanation` built from
`habitLine()` ("Purchased 3× this month · seen in 8 of your last 10
scans") — raw scores are never shown in the UI.

## Explicit preferences override scores

Stored per-user in `ingredient_preferences` (migration `0002`), keyed by
`normalized_name`:

- `preference = 'always'` → always recommend when out/low/missing, even
  with zero history; optional `preferred_quantity`/`preferred_unit`
  override the computed restock amount.
- `preference = 'never'` → never recommend.
- `dismissed_until` (can be set alone, `preference` nullable) → hide
  recommendations until that date; restoring clears it.
- The inventory `staple` star is treated exactly like an `always`
  preference.

## New users

With fewer than 3 observations, no learned recommendations are fabricated.
The My Essentials screen offers `COMMON_STAPLES` chips (eggs, milk, bread,
…) that create `always` preferences immediately, and explains that
recommendations improve as you scan and shop.

## Applying the migration

```bash
# Dashboard → SQL Editor: paste supabase/migrations/0002_personalization.sql
# or, with the CLI linked:
supabase db push
```

The migration creates `ingredient_preferences` with
`UNIQUE (user_id, normalized_name)`, RLS policies for all four operations
(`auth.uid() = user_id`), and an `updated_at` trigger. It's written
idempotently (`DROP POLICY IF EXISTS` before each `CREATE POLICY`), so it
can be re-applied safely.
