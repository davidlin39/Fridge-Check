# Deploying the backend to Render

The backend is the FastAPI service in `backend/`. Render runs it as a Web
Service; `render.yaml` at the repo root is a blueprint you can apply in one
step, or you can configure the service by hand — the values are identical.

## 0. Prerequisites

- Render account (free plan works — cold starts apply, see §6)
- Supabase project with **all migrations applied**, including
  `supabase/migrations/0005_ai_usage.sql` (daily AI quota RPC)
- An OpenAI API key
- The Supabase **service-role** key (Dashboard → Project Settings → API →
  `service_role` — keep it secret, backend only)

## 1. Deploy with the blueprint

Render dashboard → **New → Blueprint** → connect the repo → Render reads
`render.yaml` and creates `fridge-check-api` with:

- root directory `backend`
- build `pip install -r requirements.txt`
- start `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Python 3.12, health check `GET /health`

You'll be prompted for the `sync: false` secrets. Fill them in (§2).

Manual alternative: **New → Web Service** → same repo → enter the same
root dir, build/start commands, Python version, and env vars.

## 2. Environment variables

| Var | Required (prod) | Notes |
|---|---|---|
| `ENVIRONMENT` | yes | `production` — enables strict boot validation |
| `OPENAI_API_KEY` | yes | server-side only, never in the app |
| `OPENAI_MODEL` | no | default `gpt-4o-mini` |
| `OPENAI_TIMEOUT_SECONDS` | no | default `60` |
| `SUPABASE_URL` | yes | `https://<ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | yes | same anon key the app uses |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | powers `ai_usage_hit` RPC; bypasses RLS — backend only |
| `RATE_LIMIT_PER_MINUTE` | no | per-user burst limit, default `20` |
| `AI_DAILY_LIMIT_PER_USER` | no | per-user daily quota, default `50` |
| `ALLOWED_ORIGINS` | no | comma-separated browser origins; **empty = none**. `*` is rejected in production. Native apps send no `Origin` header and are unaffected |

Startup validation: with `ENVIRONMENT=production` the service **refuses to
boot** if any required var is missing or `ALLOWED_ORIGINS` contains `*`.

## 3. Point the app at it

In `mobile/.env` (and in EAS/production env config):

```
EXPO_PUBLIC_API_URL=https://fridge-check-api.onrender.com
```

Production builds require an `https://` URL — unset or `http://` values
fail loudly instead of falling back to localhost. Development keeps the
Metro-host/LAN fallback, so Expo Go is unchanged.

## 4. Supabase checklist

- Apply `0005_ai_usage.sql` (SQL Editor or `supabase db push`) —
  creates `ai_usage_daily` + the atomic `ai_usage_hit` RPC. It has no
  client-facing policies; only the service role can execute it.
- Auth redirects (already configured in Phase 6.5):
  `fridgecheck://auth/callback`, `fridgecheck://reset-password`,
  `fridgecheck://**`, `exp://**` in **Authentication → URL Configuration**.
- All user tables have RLS ownership policies — no extra work for
  data isolation.

## 5. Verify the deploy

```bash
curl https://YOUR-SERVICE.onrender.com/health
# {"status":"ok"}

# Auth enforced (401, not 500):
curl -X POST https://YOUR-SERVICE.onrender.com/api/meals/generate \
  -H 'Content-Type: application/json' -d '{"request":"soup"}'
# {"detail":"Missing bearer token."}
```

Then in the app (production build): sign in → Scan a photo → expect real
detections. Check **Render → Logs** — you should see no secrets and no
stack traces (unhandled errors return a generic 500 body).

## 6. Cold starts (free plan)

Free web services sleep after ~15 min idle; first request can take ~50s.
The app already waits up to 90s per AI request, so the first scan after
idle just takes longer. Options: a cron ping to `/health` every ~10 min,
or a paid plan (no sleeping).

## 7. Quotas & limits

- **Per-minute** (burst): `RATE_LIMIT_PER_MINUTE`, in-memory, per user → 429
- **Per-day**: `AI_DAILY_LIMIT_PER_USER`, persisted in `ai_usage_daily` via
  an atomic RPC → 429 "Daily AI limit reached … resets at midnight UTC"
- **Double-tap**: the app dedupes identical in-flight requests client-side;
  server-side every attempt counts against the daily quota anyway
- **OpenAI quota**: provider `RateLimitError` → 503 "temporarily
  rate-limited" (no key or quota details exposed)

## 8. Rollback

- Render keeps deploy history: service → **Events** → select the previous
  successful deploy → **Rollback** (redeploys the earlier commit).
- Or `git revert` the offending commit and push — `autoDeploy` ships it.
- Migrations are append-only/idempotent; `0005` is additive, so rolling
  the service back does not require a schema rollback. If you ever must
  remove it: `drop function ai_usage_hit; drop table ai_usage_daily;`

## 9. Deploying the Web App (Vercel)

`vercel.json` at the repo root exports the Expo web SPA (`mobile/dist`) with
client-side route rewrites:

1. Import `davidlin39/Fridge-Check` in Vercel (keep root directory as repo root).
2. Add optional environment variables if you want real accounts/AI on web:
   - `EXPO_PUBLIC_API_URL=https://fridge-check-api.onrender.com`
   - `EXPO_PUBLIC_SUPABASE_URL`
   - `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   (Without these, visitors can still use **Try interactive demo** with zero setup.)
3. In Render, add your Vercel URL (e.g. `https://fridge-check.vercel.app`) to
   `ALLOWED_ORIGINS` so signed-in browser scans pass CORS preflight.
