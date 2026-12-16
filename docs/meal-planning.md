# Meal Planning & Intelligent Shopping Lists

Phase 6 — AI recipe generation, ingredient matching, weekly planning, a
consolidated shopping list, and cooked-meal inventory tracking.

## New endpoint: `POST /api/meals/generate`

Authenticated + rate-limited like the scan endpoints. JSON body — no images,
so no photo data leaves the device:

```json
{
  "request": "lemon herb chicken",
  "servings": 4,
  "dietary": ["gluten-free"],
  "exclude": ["peanuts"],
  "max_minutes": 30
}
```

Returns `name, description, servings, prep_minutes, cook_minutes,
ingredients[{name, quantity, unit, category, optional}], instructions`.
Structured-output validated; `optional` flags garnish ingredients that never
reach the shopping list unchecked. Dietary/exclusion/time constraints are
embedded in the model prompt (verified by tests).

## Ingredient matching (`domain/matching.ts`)

- Reuses `normalizeIngredient` — `Eggs`≡`egg`, `chicken breasts`≡`chicken
  breast`, `almond milk`≄`milk`.
- Conversions stay inside one family: mass→grams, volume→ml (incl.
  tsp/tbsp/cup), count→each (incl. dozen). Packaging units (pack, can,
  bottle, bunch) are opaque — only identical units combine, because a
  pack's contents are unknown.
- Mass never converts to volume without ingredient-specific data; nothing
  is invented.
- Unprovable coverage (incompatible units, unknown quantities) →
  `uncertain`, shown as "Confirm" — never silently treated as missing.

## Consolidated shopping list (`domain/planner.ts`)

`generatePlanList(plan, inventory, restock, manualNames)`:

1. `planRequirements` aggregates all uncooked entries scaled to servings,
   summing same-key compatible units and recording which meals contributed.
2. Inventory is subtracted **exactly once** — three meals needing 3+2+2
   eggs against 4 in stock → buy 3.
3. Personalized restocks merge in — keys already emitted or manually added
   are skipped (no double-counting).
4. The store (`list/regenerate`) keeps manual + checked rows and replaces
   the generated rows wholesale → repeated generation is idempotent, and
   removing a planned meal recomputes only the generated side.
5. Each generated row carries `contributions` (meal names + day/slot) as
   the visible "why".

## Cooked meals

`CookConfirm` previews exact per-item deductions with adjustable amounts
(nothing is deducted until confirmed). `markCooked` / `cookMealNow`
dispatch locally and call the `cook_meal` RPC — one transaction recording
the consumption, deducting inventory (`greatest(0, …)`), and marking the
plan entry cooked. `batch_id` makes retries no-ops both client- and
server-side.

## Migration `0003_meal_planning.sql`

| Table | Notes |
| --- | --- |
| `meal_plans` | One row per user per `week_start` (unique); entries embedded as JSONB — they're written atomically by replay-diff sync. |
| `meal_consumption_history` | Append-only; `unique(user_id, batch_id)` idempotency. |
| `dietary_preferences` | One row per user: `tags[]`, `max_minutes`. |
| `shopping_list_items.contributions` | New `text[]` column (no separate table needed). |

RLS on all; `cook_meal(text,text,text,integer,jsonb,jsonb)` granted to
`authenticated` only. Apply like the others: SQL Editor or
`supabase db push`. Idempotent — safe to re-run.

## Caching / cost

- `services/recipes.ts` caches generated recipes per-account
  (`fridgecheck/recipes/v1/<uid>`) keyed by normalized request + servings +
  dietary + time; session map + in-flight dedupe stop repeat taps.
- `lib/recents.ts` tracks the last 8 viewed recipes per account.
- Coverage math is fully local; the recipe catalog stays bundled as the
  offline option and catalog hits never call the API.
