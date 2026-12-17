# Fridge Check — Development Roadmap

## Milestone 1 — Frontend foundation (current)

- [x] Monorepo structure (`mobile/`, `backend/`, `docs/`)
- [x] Five-tab navigation: Home, My Fridge, Scan, Meals, Shopping List
- [x] Complete UI on realistic mock data — no network, no secrets
- [x] Inventory CRUD (add / edit / delete / quantity stepper / status)
- [x] Shopping list interactions (check off, dedupe, group by category,
      clear purchased)
- [x] Mock image recognition with review-and-confirm flow
- [x] Meal-based shopping: compare recipe ingredients vs inventory, add
      missing items to the list
- [x] Unit tests for inventory and shopping list logic
- [x] Runs in Expo Go

## Phase 2 — Production-quality frontend (current)

- [x] New palette (#185C45 / #F8FAF7 / #DDF2E3), iOS-native styling
- [x] Floating tab bar with prominent raised center Scan button; settings modal
- [x] AsyncStorage persistence (hydrate + save), loading splash, reset data
- [x] Expiry tracking (`expiresAt`, expiring-soon surfaces, editor chips)
- [x] My Fridge: search, category chips, location sections, food photos,
      swipe-to-delete, staple stars
- [x] Scan: live expo-camera preview, multi-photo library picks, retake,
      scanning animation, editable detections, "simulated" labeling
- [x] Meals: photo recipe cards, coverage bars, servings stepper (rescaled
      ingredients), deep-link from Home
- [x] Shopping list: qty steppers, per-item reasons, progress bar,
      purchased → inventory, swipe-to-delete
- [x] Recognition extracted behind `services/recognition.ts` seam
- [x] Expanded domain tests (expiry, scaling, list quantity, suggestions)

## Milestone 2 — Backend & persistence

- FastAPI service: `/health`, `/inventory`, `/lists`, `/scans`, `/suggestions`
- Supabase project: Postgres schema, migrations, row-level security
- Supabase Auth integration in the app (email magic link to start)
- Replace mock store with API client + offline cache
- `.env` handling; secrets only on the backend

## Phase 3 — AI-powered image recognition (current)

- [x] FastAPI `POST /api/scan/fridge` + `POST /api/scan/recipe` on the OpenAI
      Responses API with strict JSON-schema structured outputs
- [x] Image validation via Pillow (format, ≤10 MB, ≤6 images); images are
      never stored or logged
- [x] Null quantities + `requires_confirmation` flags; extracted-vs-inferred
      labeling for recipes
- [x] Frontend: compression before upload, consent gate, progress feedback,
      retry + network-error states, editable results with confidence badges
- [x] `EXPO_PUBLIC_API_URL` backend config; `EXPO_PUBLIC_MOCK_AI` mock mode
- [x] Backend pytest suite with mocked model responses
- [ ] Habit learning: restock suggestions from purchase history

## Phase 4 — Supabase auth + cloud persistence (current)

- [x] Email/password auth (sign-up, verification, reset via deep link),
      persistent sessions + auto refresh, protected navigation,
      account deletion — `src/app/(auth)/`, `store/AuthContext.tsx`
- [x] Versioned schema + RLS in `supabase/migrations/`; profile trigger,
      transactional `record_purchases` RPC, `delete_account` RPC
- [x] Cloud sync: local cache + debounced replay-diff per collection,
      empty-start for new accounts, offline banner, one-time legacy import
- [x] Backend: Supabase Bearer verification + per-user rate limiting on
      `/api/scan/*` (`/health` stays open)
- [x] Saved recipes persisted (`saved_recipes`)

## Phase 5 — Personalized fridge memory + intelligent restocking (current)

- [x] Personalization engine (`domain/personalization.ts`): ingredient
      normalization, scan/purchase/recency scoring (0.5/0.3/0.2 weights,
      reweighted when a signal is missing), staple classification with a
      minimum-history gate — see `docs/personalization.md`
- [x] `ingredient_preferences` table (migration `0002`, RLS + unique
      per-user key): always-stock, never-suggest, dismiss-until
- [x] Personalized restocking: out / low / missing / possible-missing
      recommendations with explanations, list dedupe, dismiss + restore
- [x] Home "Your usual essentials" + "My Essentials" screen (learned
      habits, overrides, dismissed/disabled management, common-staples
      picker for new users)
## Phase 6 — AI meal planning + intelligent shopping lists (current)

- [x] `POST /api/meals/generate` — structured recipe generation with
      servings/dietary/exclusion/time constraints (auth + rate limited)
- [x] `domain/matching.ts` — unit conversion families (mass/volume/count;
      packaging opaque, no cross-family guessing) + ingredient availability
- [x] `domain/planner.ts` — requirement aggregation, consolidate-then-
      subtract list math, cook deductions, cookable ranking + filters
- [x] `meal_plans`, `meal_consumption_history`, `dietary_preferences`
      (migration `0003`, RLS) + transactional `cook_meal` RPC
- [x] Meals tab → Discover / My Recipes / Planner; recipe detail with
      availability states, add-to-plan, mark-as-cooked confirmation
- [x] Weekly planner screen (Mon–Sun × 4 slots, week nav, servings,
      cooked marking, dietary prefs, list generation)

## Phase 7 — Predictive restocking & consumption intelligence

- [x] `domain/predictions.ts` — EWMA (α=0.3) consumption rates in base
      units, depletion dates, purchase-cadence replenishment fallback,
      4-level confidence + explanations, chronological meal-shortage
      simulation (no baseline/meal double-count, cooked excluded)
- [x] `inventory_events` typed history (purchased/consumed/discarded/
      correction/observed/removed) emitted by every inventory action;
      stored/derived dedupe via `sourceId` (migration `0004`, RLS)
- [x] Prediction prefs: shopping days, coverage, reminder threshold,
      safety stock, auto-suggest, opt-in notifications (Settings)
- [x] Home "Running low soon" card deduped against Phase 5 essentials
- [x] Insights screen: 7/30/90-day consumption, top purchases + cadence,
      cooked-meal frequency, upcoming shortages
- [x] Opt-in local notifications (depletion / meal-shortage / shopping-day)
      — requires a development build, see `docs/predictions.md`
- [x] `prediction_history` snapshots + MAE / within-2-days evaluation
- [ ] Household sharing

## Phase 8 — Production readiness

- [x] `render.yaml` blueprint (Python 3.12, health check, `sync:false`
      secrets) + `docs/deployment.md` (env vars, verification, rollback)
- [x] `app/config.py` — ENVIRONMENT-gated settings; production refuses to
      boot without required keys or with wildcard CORS
- [x] CORS locked to explicit origins (native apps unaffected); whole-body
      size cap middleware; generic-500 handler (no stack traces)
- [x] Per-user daily AI quota persisted atomically via `ai_usage_hit` RPC
      (migration `0005`, service-role only) + per-minute limiter
- [x] OpenAI calls off the event loop, hard timeout, quota/timeout/conn
      errors → safe 503/504/502; uploads re-encoded + downscaled to 1568px
- [x] Mobile: `EXPO_PUBLIC_API_URL` must be https in production — no
      silent localhost/mock fallback; identical in-flight requests deduped
- [ ] Production hardening (EAS build, SMTP)

## Milestone 4 — Polish & release

- Push reminders for low stock / expiring items
- Purchase history insights and household sharing
- EAS build, TestFlight / Play internal track
- App icon, splash, store listing assets
