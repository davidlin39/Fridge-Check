# Fridge Check

A new way to create shopping lists, on the go.

AI-powered grocery assistant that learns grocery habits, recognizes
ingredients from fridge and recipe photos, and generates personalized
shopping lists.

**Live Web Demo:** [fridge-check-15qf.vercel.app](https://fridge-check-15qf.vercel.app) — click **Try interactive demo** on the sign-in screen to explore a pre-stocked fridge, AI scan demo, and meal planner with no account required.

## Key folders

- `mobile/` — Expo + React Native app (TypeScript, Expo Router, React Native Web). Supports iOS, Android, and a static web SPA build (`npm --prefix mobile run build:web`). See [`mobile/README.md`](mobile/README.md) for local setup.
- `backend/` — Python FastAPI service deployed on Render (`POST /api/scan/fridge`, `POST /api/scan/recipe`, `POST /api/meals/generate`) using OpenAI vision + structured outputs and Supabase auth/quotas. See [`backend/README.md`](backend/README.md).
- `docs/` — [architecture](docs/architecture.md),
  [deployment](docs/deployment.md),
  [roadmap](docs/roadmap.md),
  [Supabase setup](docs/supabase-setup.md), and the
  [personalization algorithm](docs/personalization.md).

## Running the Backend with Docker

Production remains deployed on Render (`render.yaml`) with Supabase. For reproducible local backend development with hot reloading:

```bash
# 1. Create your local backend env file (never commit .env)
cp backend/.env.example backend/.env
# Fill in OPENAI_API_KEY, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, and (optionally) SUPABASE_SERVICE_ROLE_KEY

# 2. Build and start the FastAPI backend with hot reload
docker compose up --build

# 3. Verify the service is up
curl http://127.0.0.1:8000/health
```

Stop the container with `Ctrl+C` or `docker compose down`.

- **Beginner walkthrough & command reference:** see [`DOCKER_GUIDE.md`](DOCKER_GUIDE.md) for a file-by-file explanation of `backend/Dockerfile`, `backend/.dockerignore`, `compose.yaml`, and `.github/workflows/ci.yml`.
- **Continuous Integration:** GitHub Actions (`.github/workflows/ci.yml`) runs `pytest` on `backend/tests/` and verifies the Docker image builds and passes a `/health` smoke test on every pull request and push to `main`.
