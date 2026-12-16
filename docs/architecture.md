# Fridge Check — Architecture

Fridge Check is an AI-powered grocery assistant that learns users' grocery
habits, recognizes ingredients from fridge photos, and generates personalized
shopping lists.

## Monorepo layout

```
Fridge-Check/
├── mobile/      # Expo + React Native app (TypeScript, Expo Router)
├── backend/     # Python FastAPI service (scaffolded, not yet wired up)
└── docs/        # Architecture and roadmap documentation
```

## System overview

```
┌─────────────────┐        ┌──────────────────┐        ┌─────────────────┐
│   Mobile app    │  REST  │  FastAPI backend │        │  External svcs  │
│  (Expo / RN)    │ ─────► │  (planned)       │ ─────► │  OpenAI Vision  │
│                 │        │                  │        │  Supabase       │
│  Local state    │        │  Vision pipeline │        │  (Postgres+Auth)│
│  (milestone 1)  │        │  Shopping engine │        │                 │
└─────────────────┘        └──────────────────┘        └─────────────────┘
```

### Milestone 1 (current)

The mobile app runs entirely on **local state + mock data**. No network calls,
no secrets, no paid APIs. All domain logic lives in pure, testable functions so
it can later be moved behind the API without changing the UI.

### Target state

- **Mobile app** — thin client. Auth via Supabase Auth; calls the FastAPI
  backend for scans, recipe parsing, and list sync.
- **FastAPI backend** — owns all secrets (OpenAI key, Supabase service key).
  Responsibilities:
  - `POST /scans` — accepts a fridge photo, calls OpenAI Vision, returns
    detected items with confidence scores.
  - `POST /meals/ingredients` — parses a dish name or recipe screenshot into a
    normalized ingredient list.
  - `GET/POST /inventory`, `GET/POST /lists` — persistence backed by Supabase
    Postgres.
  - `GET /suggestions` — restock recommendations from purchase/scan history.
- **Supabase Postgres** — tables for `inventory_items`, `scans`,
  `shopping_list_items`, `purchases`, `meals`, and `profiles`. Row-level
  security per user.
- **OpenAI API** — vision model for ingredient detection and recipe extraction.
  The key lives only on the backend (`.env`, never shipped to the app).

## Mobile app structure (milestone 1)

```
mobile/src/
├── app/                    # Expo Router routes (screens only)
│   ├── _layout.tsx         # Root layout: theme + AppProvider + Stack
│   ├── (tabs)/
│   │   ├── _layout.tsx     # NativeTabs navigator — 5 tabs
│   │   ├── index.tsx       # Home
│   │   ├── fridge.tsx      # My Fridge (inventory CRUD)
│   │   ├── scan.tsx        # Scan (mock image recognition)
│   │   ├── meals.tsx       # Meals (meal-based shopping)
│   │   └── list.tsx        # Shopping List
│   └── +not-found.tsx
├── components/             # Reusable UI (cards, badges, rows, modals)
├── constants/theme.ts      # Design tokens (green palette, spacing, radii)
├── data/mock.ts            # Realistic seed data
├── domain/                 # Pure business logic (unit-tested, no React)
│   ├── types.ts
│   ├── categories.ts
│   ├── inventory.ts
│   ├── shoppingList.ts
│   ├── scan.ts
│   └── meals.ts
├── hooks/                  # use-app-store, use-theme, use-color-scheme
└── store/AppContext.tsx    # useReducer + React context, seeded with mock data
```

### Design decisions

- **Domain logic is pure.** `src/domain/` contains no React or React Native
  imports — just functions over plain data. The same functions power the UI
  today and can be ported to the backend (or kept client-side behind a sync
  layer) later.
- **Local state via `useReducer` + context.** Enough for milestone 1 without a
  state library; the action types mirror future API operations.
- **Recognition.** `POST /scans` on the backend accepts a photo and returns
  normalized detections via OpenAI Vision (`OPENAI_API_KEY` stays server-side;
  `OPENAI_MODEL` defaults to `gpt-4o-mini`). The app derives the API host from
  Metro's `hostUri` (overridable via `EXPO_PUBLIC_API_URL`), so it works in
  Expo Go on the same Wi-Fi. When the backend is unreachable or unconfigured,
  `src/domain/scan.ts` supplies canned detections and the review card is
  marked "Demo results".
- **NativeTabs.** Uses `expo-router`'s native tab bar with SF Symbols on iOS
  and Material symbols on Android — no icon font dependency for the tab bar.
  `@expo/vector-icons` (Ionicons) is used inside screens.
- **Typed routes** are enabled (`experiments.typedRoutes`) for compile-time
  route checking.

## Data model (shared mobile/backend vocabulary)

| Entity             | Key fields                                                        |
| ------------------ | ----------------------------------------------------------------- |
| `InventoryItem`    | id, name, category, quantity, unit, status, location, dates       |
| `ShoppingListItem` | id, name, category, quantity, unit, checked, source               |
| `ScanRecord`       | id, createdAt, detections[] (name, confidence, category)          |
| `Meal`             | id, name, servings, ingredients[] (name, quantity, unit)          |
| `Purchase`         | id, name, category, purchasedAt                                   |

`source` on a shopping list item records provenance (`'restock' | 'meal' |
'manual'`) so the list can explain why each item is there and dedupe across
sources by normalized name.
