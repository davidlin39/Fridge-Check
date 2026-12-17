# Supabase setup — Fridge Check Phase 4

Auth + Postgres persistence + the security layer behind the scan API.
Everything here is dev-scope; nothing is deployed to production.

## 1. Create the project

1. <https://supabase.com/dashboard> → **New project** (free tier is fine).
2. Pick an org, name (`fridge-check`), a strong DB password, a region.
3. Wait ~2 min for provisioning, then open **Settings → API**:
   - **Project URL** — e.g. `https://YOUR_PROJECT.supabase.co`
   - **Publishable key** (`sb_publishable_…`) — safe for the app; RLS enforces access.
   - **Service role key** — **never** copy this into the repo or the app.

## 2. Apply the schema

`supabase/migrations/0001_init.sql` creates `profiles`, `inventory_items`,
`shopping_list_items`, `scan_history`, `purchase_history`, `saved_recipes`,
RLS policies on all of them, a sign-up profile trigger, the transactional
`record_purchases` RPC, and `delete_account`.

`supabase/migrations/0002_personalization.sql` adds `ingredient_preferences`
(always-stock / never-suggest / dismiss-until, unique per user + normalized
name, RLS, `updated_at` trigger).

`supabase/migrations/0003_meal_planning.sql` adds `meal_plans`,
`meal_consumption_history`, `dietary_preferences`, the
`shopping_list_items.contributions` column, and the transactional
`cook_meal` RPC.

`supabase/migrations/0004_predictions.sql` adds `inventory_events`
(typed consumption tracking with a dedupe index on
`user_id + kind + source_id + name`), `prediction_preferences` (one row
per user), and `prediction_history` (prediction snapshots for accuracy
evaluation).

`supabase/migrations/0005_ai_usage.sql` adds `ai_usage_daily` and the
atomic `ai_usage_hit` RPC the backend uses for per-user daily AI quotas.
It deliberately has no client policies — only the service role can
execute it. Apply all five — each is idempotent and can be re-run
safely.

**Option A — SQL editor** (no CLI needed): Dashboard → **SQL Editor** →
paste the file → **Run**.

**Option B — CLI**:

```bash
npm install -g supabase          # or: brew install supabase/tap/supabase
supabase login
supabase link --project-ref YOUR_PROJECT_REF   # the id in the project URL
supabase db push                 # applies supabase/migrations/*
```

Verify: Dashboard → **Table Editor** shows the six tables;
**Authentication → Policies** shows 4 policies per table.

## 3. Configure email auth

Dashboard → **Authentication → Sign In / Providers**: enable **Email**
(disable all social providers for now). Confirmations:

- **Authentication → Sign In / Up → Email**: keep **Confirm email** ON
  (recommended). New sign-ups get a verification link; the app shows
  "check your inbox" until confirmed.
- **Authentication → Emails**: defaults work for dev. For deliverability
  later, configure a custom SMTP.

## 4. Configure redirect URLs (email confirmation + password reset)

Dashboard → **Authentication → URL Configuration**:

- **Site URL**: `fridgecheck://` (the app scheme; any dev value works)
- **Redirect URLs** — add:
  - `fridgecheck://auth/callback` — sign-up confirmations land here
  - `fridgecheck://reset-password` — recovery emails land here
  - `fridgecheck://**` — wildcard covering future deep links
  - `exp://**` — Expo Go development (`exp://<host>:<port>/--/…`)

The app generates these URLs dynamically with `Linking.createURL`
(`src/lib/auth-links.ts`), so sign-up passes `emailRedirectTo` and
password reset passes `redirectTo` — no hardcoded hosts. Both the
callback route (`src/app/auth/callback.tsx`) and the reset screen handle
implicit `#access_token` fragments and PKCE `?code` params; expired links
surface an error card instead of looping.

> Expo Go note: email links carry `exp://<lan-ip>:8081/--/…` URLs — they
> only resolve on a device on the same network with Metro running. A dev
> build makes `fridgecheck://` work everywhere.

## 5. Environment variables

**`mobile/.env`** (copy `.env.example`):

```
EXPO_PUBLIC_API_URL=http://YOUR_MAC_IP:8000
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…
```

**`backend/.env`** (copy `.env.example`):

```
OPENAI_API_KEY=sk-…
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_…
# optional: RATE_LIMIT_PER_MINUTE=20
```

The backend verifies each request's Bearer token against
`{SUPABASE_URL}/auth/v1/user` — the publishable key suffices; the
service-role key is not needed anywhere.

Restart Metro (`Ctrl+C` → `npx expo start`) after editing `.env` —
`EXPO_PUBLIC_*` vars are inlined at bundle time.

## 6. Run locally

```bash
# backend (same Wi-Fi as the phone)
cd backend && source .venv/bin/activate
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

# app
cd mobile && npx expo start        # scan QR in Expo Go
```

Sign up → confirm email → sign in. New accounts start empty; a one-time
card on Home offers to import any pre-auth local data.

## 7. Testing

- **Backend** (`backend/tests/`): 25 tests — endpoint validation plus
  auth (`401` missing/invalid token, mocked token verify), rate limit
  (`429`), and meal generation (mocked model). No Supabase project or
  OpenAI key required; `pytest -q`.
- **Frontend** (`mobile/`): `npm test` covers domain logic, recognition
  mapping, personalization, planner/list math, and cloud row-mapping /
  migration remapping (pure, offline).
- **Manual verification** with two accounts:
  1. Sign up `a@…` and `b@…`; add items under `a` only.
  2. Sign `a` out, `b` in → `b` sees an empty inventory (RLS isolation).
  3. `curl -X POST :8000/api/scan/fridge` without a token → `401`.
  4. Kill the app, relaunch → session persists (AsyncStorage).
- Purchases are recorded via `record_purchases` (transactional;
  `batch_id` makes retries idempotent).
