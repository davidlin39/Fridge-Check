# Fridge Check — Operating Cost Audit & Cost Controls

This document audits every external network request, paid dependency, storage surface, and cost-control mechanism across the Fridge Check frontend (`mobile/`) and backend (`backend/`).

> **Important:** This audit minimizes recurring costs and caps runaway API bills, **not** a guarantee of zero operating cost. Hosting, database growth, store developer accounts, and enabled AI endpoints can still incur charges depending on traffic and deployment tiers.

---

## 1. Inventory of External Services & Third-Party Requests

| Service | Where Called | Purpose | Can Incur Charges? | Mandatory for Core App? |
| :--- | :--- | :--- | :--- | :--- |
| **OpenAI Responses API** (`gpt-4o-mini` default) | `backend/app/vision.py` via `/api/scan/fridge`, `/api/scan/recipe`, `/api/meals/generate` | Fridge photo item detection, recipe screenshot extraction, AI recipe generation | **Yes** (per input/output token + image tokens) | **No** — can be disabled via `AI_ENABLED=false`; manual entry, on-device receipt scan, and offline catalog remain available |
| **Supabase** (Auth + Postgres REST/RPC) | `mobile/src/lib/supabase.ts`, `mobile/src/lib/sync.ts`, `backend/app/auth.py`, `backend/app/usage.py` | User authentication, RLS-isolated user data sync, transactional AI usage quota RPC (`ai_usage_check_and_hit`) | **Yes, above free tier** (DB size > 500 MB, egress, MAUs, compute add-ons, Pro plan) | Optional for guest demo; required for cloud account sync |
| **Backend Hosting** (e.g., Render / Fly / Railway) | `mobile/src/lib/api.ts` (`EXPO_PUBLIC_API_URL`) | Runs FastAPI backend for AI endpoints | **Yes, above free tier** (always-on instances, RAM/CPU, bandwidth) | Only required if AI features are enabled |
| **Web Hosting** (e.g., Vercel) | Static Expo Web export (`mobile/dist`) | Serves the web build | **Yes, above free tier** (bandwidth / commercial team seats) | Only for web deployment |
| **Unsplash & TheMealDB static image URLs** | `mobile/src/data/food-images.ts` | Static `<img>` thumbnails for ingredients/meals | No API key or billing account; subject to third-party availability / hotlink policies | No (purely decorative) |
| **Apple Maps / Google Maps universal URLs** | `mobile/src/domain/stores.ts` (`Linking.openURL`) | Opens installed Maps app for store directions | **No** (deep-link handoff; zero Maps/Places API keys or SDK billing) | No |
| **Apple Vision, Google ML Kit (bundled), Apple MapKit** | `mobile/modules/on-device-ocr/`, `mobile/modules/apple-mapkit-search/` | On-device receipt OCR and iOS nearby grocery store search | **No per-request API cost** (runs locally on device) | No (manual fallback on Web/Expo Go) |

### Confirmation on Grocery Store Features
None of the grocery features introduce mandatory paid dependencies, paid retailer APIs, or web scraping:
- **Nearby Stores**: Foreground `expo-location` + local iOS MapKit + Haversine math + manual entry fallback.
- **Store Preferences**: 100% local deterministic scoring (`mobile/src/domain/storePreferences.ts`).
- **Receipt Scanning**: 100% on-device Apple Vision / bundled ML Kit OCR + local deterministic parser (`mobile/src/domain/receiptParser.ts`).
- **Historical Price Intelligence**: 100% local integer minor-unit math (`mobile/src/domain/priceIntelligence.ts`).
- **Offline Substitutions**: 100% local 100+ ingredient database & deterministic ranking (`mobile/src/domain/substitutions.ts`).
- **Historical Store Availability & Trip Recommendations**: 100% local smoothed historical estimation (`mobile/src/domain/storeAvailability.ts`); optional `GroceryProvider` (`mobile/src/services/groceryProvider.ts`) is **disabled by default** and requires zero API keys.

---

## 2. Billing Triggers & Duplicate-Call Protections

### Primary Billing Triggers
1. **OpenAI image & text tokens** — triggered only by `POST /api/scan/fridge`, `POST /api/scan/recipe`, and `POST /api/meals/generate`.
2. **Supabase Postgres storage & egress** — triggered by syncing user collections (`inventory_items`, `shopping_list_items`, `purchase_history`, `inventory_events`, `prediction_history`, `shopping_trips`, `store_availability_observations`, etc.).
3. **Hosting compute / bandwidth** — triggered by web traffic and backend runtime.

### Protections Implemented Against Accidental Duplicate Calls
- **Zero hidden SDK retries**: `backend/app/vision.py` constructs `OpenAI(..., max_retries=0)` so transient upstream 429/5xx errors never silently fire 3× billable calls for one user request.
- **Server-side payload-hash deduplication & 60s idempotency cache**: `backend/app/main.py` (`_run_deduped_ai`) hashes `(user_id, endpoint, payload_sha256)`. Concurrent identical uploads share one in-flight task, and identical retries within 60 seconds return the cached response without re-calling OpenAI or double-counting quota.
- **Client-side in-flight deduplication**: `mobile/src/lib/api.ts` (`deduped`) coalesces double-taps before sending HTTP requests.
- **Per-account recipe caching**: `mobile/src/services/recipes.ts` caches generated recipes per `userId` in both memory (`${userId}:${requestKey}`) and AsyncStorage (`fridgecheck/recipes/v1/<userId>`), including `dietary` and `exclude` parameters in the key, and clears in-memory cache on sign-out (`clearRecipeSessionCache`) so recipes never leak across accounts.

---

## 3. Configurable Server-Side Usage Limits & Emergency Kill Switch

All AI usage limits are enforced **server-side BEFORE calling OpenAI** via the transactional Postgres RPC `public.ai_usage_check_and_hit` (`supabase/migrations/0011_ai_cost_controls.sql`), using `pg_advisory_xact_lock` so concurrent bursts cannot race past caps. If the database is unreachable, the backend **fails closed** (HTTP 503).

| Environment Variable | Default | Scope | Description |
| :--- | :--- | :--- | :--- |
| `AI_ENABLED` | `true` | App-wide | **Emergency kill switch.** Set to `false` to immediately disable all OpenAI endpoints (HTTP 503) without redeploying code. When `false`, `OPENAI_API_KEY` is not even required to boot. |
| `AI_APP_DAILY_LIMIT` | `500` | App-wide / UTC day | Hard cap on total AI requests across all users per UTC day. |
| `AI_APP_MONTHLY_LIMIT` | `10000` | App-wide / UTC month | Hard cap on total AI requests across all users per UTC month. |
| `AI_DAILY_LIMIT_PER_USER` | `50` | Per-user / UTC day | Hard cap on AI requests per authenticated user per UTC day. |
| `AI_MONTHLY_LIMIT_PER_USER` | `500` | Per-user / UTC month | Hard cap on AI requests per authenticated user per UTC month. |
| `RATE_LIMIT_PER_MINUTE` | `20` | Per-user / minute | Burst protection (`backend/app/ratelimit.py`). |
| `OPENAI_MODEL` | `gpt-4o-mini` | Backend | Model selector (keep on low-cost mini/nano tier). |
| `MAX_IMAGES` / `MAX_IMAGE_BYTES` | `6` / `10 MB` | Per request | Caps image payload size; client also downscales to 1600px JPEG (`quality=0.75`) before upload. |

### How to Disable Paid Functionality Immediately
1. **Disable all OpenAI spend**: Set `AI_ENABLED=false` in the backend environment and restart (or remove `OPENAI_API_KEY`). Check `GET /health` → `{"status": "ok", "ai_enabled": false}`.
2. **Hard OpenAI billing cap**: Additionally set a monthly hard spend limit inside your OpenAI billing dashboard as a defense-in-depth backstop.
3. **Manual alternatives when AI is disabled or limited**:
   - **Inventory**: Add items manually on the **Fridge** tab or scan grocery receipts on-device (**Scan → Scan Receipt**).
   - **Recipes**: Browse the bundled offline `MEAL_CATALOG`, saved recipes, and previously cached recipes on the **Meals** tab, or add custom meals in the **Planner**.

---

## 4. Supabase Storage, Database Growth, Images & Secret Hygiene

### Images (Zero Persistent Image Storage)
- **Fridge & recipe scans**: Uploaded images are compressed client-side, held strictly in memory during the backend request (`backend/app/images.py`), sent to OpenAI, and immediately discarded. **No images are uploaded to Supabase Storage or stored in Postgres.**
- **Receipt scans**: Images are processed on-device and discarded immediately after OCR; `scan-receipt.tsx` does not persist receipt photos.

### Database Growth & Network Usage
- **Debounced collection sync**: `mobile/src/store/AppContext.tsx` debounces collection writes (`useCollectionSync`) and caches state locally in AsyncStorage so cold starts render immediately.
- **Unbounded append-only tables to monitor**: `inventory_events`, `prediction_history`, `purchase_history`, `shopping_trips`, and `store_availability_observations` grow linearly with user activity. Periodically archive or prune rows older than 12–24 months if approaching Supabase free-tier 500 MB DB limits.
- **Sync optimization opportunity**: Currently `pushCollection` upserts the full local array for a changed collection on edit. For large inventories/histories, switching to dirty-row diffing would further cut Supabase egress and write IOPS.

### Secret Hygiene
- Verified via repository-wide search: `OPENAI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` appear **only** in `backend/app/` and are never referenced in `mobile/` or exposed via `EXPO_PUBLIC_*` variables.
- Client builds receive only the public `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (protected by Postgres Row Level Security on every table), and `EXPO_PUBLIC_API_URL`.

---

## 5. Free & On-Device Alternatives (Moving More Off Paid APIs)

| Feature | Current Implementation | Free / On-Device Alternative |
| :--- | :--- | :--- |
| Receipt OCR & parsing | **Already 100% on-device** (Apple Vision / ML Kit + local parser) | Done — zero per-scan API cost |
| Store discovery, preferences, prices, substitutions, availability | **Already 100% local** | Done — zero per-request API cost |
| Recipe screenshot extraction (`/api/scan/recipe`) | OpenAI Vision | Can be routed through the existing `on-device-ocr` native module + a local structured text parser (similar to `receiptParser.ts`), keeping OpenAI strictly as an opt-in fallback |
| Fridge photo scanning (`/api/scan/fridge`) | OpenAI Vision | Barcode scanning (UPC via `expo-camera` + free Open Food Facts lookup) or local CoreML/TFLite grocery classifier can cover packaged goods at zero API cost |
| AI recipe generation (`/api/meals/generate`) | OpenAI text + per-user cache | Expand bundled offline `MEAL_CATALOG` + local ingredient-matching filter (already works offline) |

---

## 6. Remaining Cost Risks (Honest Assessment)

1. **Enabled OpenAI usage**: While `AI_ENABLED=true`, real users within the configured `AI_APP_MONTHLY_LIMIT` will generate OpenAI token bills. Always pair `AI_APP_MONTHLY_LIMIT` with a hard dollar cap in the OpenAI dashboard.
2. **Supabase free-tier limits**: Supabase's free tier pauses inactive projects after 7 days and caps database size (500 MB) and bandwidth/egress; sustained multi-user traffic requires monitoring or upgrading.
3. **Backend & Web hosting**: Free hosting tiers can sleep, throttle, or require paid plans for always-on reliability or commercial use.
4. **App Store distribution**: Publishing native builds requires Apple Developer Program ($99/year) and Google Play Console ($25 one-time).
5. **In-memory rate limiter & idempotency cache**: `backend/app/ratelimit.py` and `_recent_cache` in `main.py` are per-process; multi-worker deployments should still rely on the Postgres `ai_usage_check_and_hit` RPC (which IS shared and transactional across all workers) as the authoritative budget enforcement layer.
