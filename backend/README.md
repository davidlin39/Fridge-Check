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

```bash
# liveness
curl http://127.0.0.1:8000/health

# fridge scan (any photo works)
curl -X POST http://127.0.0.1:8000/api/scan/fridge \
  -F "images=@fridge.jpg" -F "images=@shelf.png"

# recipe screenshot
curl -X POST http://127.0.0.1:8000/api/scan/recipe -F "images=@recipe.png"
```

## Unit tests

Mocked model responses — no API key needed, no paid calls:

```bash
.venv/bin/python -m pytest tests/ -q
```

## Errors

`400` invalid/missing/empty images · `413` too many or too large ·
`415` unsupported format · `503` `OPENAI_API_KEY` not set ·
`502` model/upstream failure.
