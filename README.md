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
