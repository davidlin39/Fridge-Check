# Fridge Check — Backend

Python FastAPI service that fronts the OpenAI vision API for the mobile app.
Images arrive as multipart uploads, are validated (Pillow), sent to the model
with a strict JSON schema, and normalized into the app's domain vocabulary.
Images are held in memory only — never stored or logged.

All secrets live in `.env` (see `.env.example`). The `OPENAI_API_KEY` never
leaves this service — the app uploads only images. **Local development only**
until auth and rate limiting land.

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET`  | `/health` | Liveness check |
| `POST` | `/api/scan/fridge` | 1–6 fridge/pantry photos → detected grocery items |
| `POST` | `/api/scan/recipe` | recipe screenshot(s) → structured recipe |
| `POST` | `/api/meals/generate` | dish/NL request → generated recipe (JSON body, no images) |

### `POST /api/meals/generate`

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
Same auth + rate limiting as the scan endpoints; generation sends text
only to the model — no images or personal data.

### `POST /api/scan/fridge`

Multipart field: `images` (repeatable, up to 6 files; JPEG/PNG/WEBP/GIF,
≤10 MB each). Response:

```json
{
  "detections": [
    {
      "name": "Whole Milk",
      "category": "dairy",
      "quantity": 1,
      "unit": "bottle",
      "confidence": 0.95,
      "location": "fridge",
      "requires_confirmation": false
    }
  ]
}
```

`quantity` is `null` when it can't be estimated (never invented);
`requires_confirmation` flags rows the user should eyeball.

### `POST /api/scan/recipe`

Same upload shape. Response carries `name`, `servings`, `ingredients[]
(name, quantity, unit, inferred)`, `instructions[]`, and `*_inferred`
flags distinguishing extracted data from guesses.

## Setup

```bash
cd backend
python3.13 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

cp .env.example .env
# add your key: OPENAI_API_KEY=sk-...
```

## Run

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
# → http://127.0.0.1:8000/health
```

Use `--host 0.0.0.0` so a phone running Expo Go on the same Wi-Fi can reach
it — the app derives this machine's LAN IP from Metro's `hostUri`
automatically. To point elsewhere, set `EXPO_PUBLIC_API_URL` in
`mobile/.env` (see `mobile/.env.example`).

## Test the endpoints

`/api/scan/*` requires a Supabase access token (`/health` is open):

```bash
# liveness (no auth)
curl http://127.0.0.1:8000/health

# fridge scan — needs the app's Supabase JWT
curl -X POST http://127.0.0.1:8000/api/scan/fridge \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -F "images=@fridge.jpg" -F "images=@shelf.png"

# recipe screenshot
curl -X POST http://127.0.0.1:8000/api/scan/recipe \
  -H "Authorization: Bearer $ACCESS_TOKEN" -F "images=@recipe.png"
```

`SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` must be set in `.env`; tokens
are verified against `/auth/v1/user` and per-user rate-limited
(`RATE_LIMIT_PER_MINUTE`, default 20). See `docs/supabase-setup.md`.

## Unit tests

Mocked model + auth responses — no keys needed, no paid calls:

```bash
.venv/bin/python -m pytest tests/ -q
```

## Errors

`400` invalid/missing/empty images · `401` missing/invalid token ·
`413` too many or too large · `415` unsupported format ·
`429` rate limit · `503` `OPENAI_API_KEY` or Supabase env not set ·
`502` model/upstream failure.
