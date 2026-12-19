# Fridge Check — Mobile

AI-powered grocery shopping assistant built with Expo, React Native,
TypeScript, and Expo Router. Inventory + lists live in AsyncStorage; image
recognition runs through the FastAPI backend in `../backend` (OpenAI key
stays server-side — the app only uploads photos, after asking consent).

## Features

- **Home** — personalized greeting, kitchen stats (in stock / running low /
  expiring), expiring-soon list, restock suggestions, "Tonight's ideas" meal
  cards, shopping list preview, profile → settings
- **My Fridge** — searchable inventory, category filter chips, fridge /
  freezer / pantry sections, food photos, expiry badges, quantity steppers,
  staple (star) toggle, swipe-to-delete, add/edit modal with expiry picker
- **Scan** — live camera preview (expo-camera), photo-library multi-select,
  retake/keep preview, one-time AI consent, compressed upload to the
  backend's vision endpoint, scanning animation, editable detections with
  confidence + "check qty" badges, retry on failure, confirm into inventory,
  scan history with thumbnails
- **Meals** — dish search, recipe screenshot import via `/api/scan/recipe`
  with extracted-vs-inferred labeling and visible instructions, recipe
  cards with photos and coverage bars, servings stepper that rescales
  ingredients, per-ingredient have/need comparison, "add missing to list"
- **Shopping List** — manual entry, running-low quick adds, category
  grouping, checkboxes, quantity steppers, per-item reason ("Running low",
  "For Creamy Tomato Pasta"), progress bar, swipe-to-delete, "mark purchased"
  moves items into inventory + purchase history
- **Settings** (modal) — profile, preference toggles, sign out, delete
  account, reset demo data
- **Auth** (`src/app/(auth)/`) — Supabase email/password sign-in + sign-up
  with email confirmation, password reset via `fridgecheck://` deep link,
  persistent sessions with auto token refresh, protected navigation

## Persistence

Accounts sync to Supabase (`src/lib/sync.ts` + `supabase/migrations/`):
inventory, shopping list, scan history, purchases (transactional via the
`record_purchases` RPC), and saved recipes. A per-account AsyncStorage
cache keeps the app usable offline — changes replay automatically and a
banner appears if sync fails. First sign-in offers a one-time import of
any pre-auth local data; new accounts start empty.

See `../docs/supabase-setup.md` for project setup, migrations, and email
redirect configuration.

Recognition calls the backend through `src/services/recognition.ts`
(`HttpRecognizer`). Set `EXPO_PUBLIC_MOCK_AI=1` in `.env` to force the
clearly-labeled mock mode — no backend required.

## Run locally (Expo Go)

```bash
cd mobile
npm install
npx expo start
```

Then scan the QR code with **Expo Go** (iOS/Android), or press `i` / `a` for a
simulator/emulator, or `w` for web.

## Nearby Grocery Store Discovery (Development Build & Expo Go Fallback)

In-app nearby store search on iOS uses Apple's native `MKLocalSearch` via the
local Expo module in `modules/apple-mapkit-search/` (zero paid APIs or billing
accounts). Because Expo Go only bundles standard Expo SDK native modules,
running in-app MapKit search requires an iOS development build:

```bash
cd mobile
# Local iOS simulator / device development build (requires macOS + Xcode)
npx expo run:ios

# Or build an iOS development client in the cloud with EAS
npx eas-cli@latest build --profile development --platform ios
```

**Graceful fallback (Expo Go, Android, and Web):** If the local Apple MapKit
native module is unavailable (such as inside Expo Go, on Android, or on Web),
the **Nearby Stores** screen automatically falls back to manual store entry,
saved/favorite stores, and a one-tap **Browse in Maps / Directions** handoff to
the platform's installed Maps app. Location permission is foreground-only and
requested only when the user taps **Use current location**.

## On-Device Grocery Receipt Scanning (Development Build & Expo Go Fallback)

Receipt text recognition runs 100% on-device via the local Expo module in
`modules/on-device-ocr/` with **zero per-scan AI/OCR API charges** (receipt
images are never sent to OpenAI, Google Cloud Vision, AWS Textract, or any
external service, and are discarded by default after scanning):

- **iOS:** Apple's native Vision framework (`VNRecognizeTextRequest`, `.accurate`).
- **Android:** Bundled on-device Google ML Kit Text Recognition (`com.google.mlkit:text-recognition:16.0.1`).

Because Expo Go does not include custom local native modules, on-device OCR
requires a development build:

```bash
cd mobile
# Local iOS or Android development build
npx expo run:ios
npx expo run:android

# Or cloud development builds with EAS
npx eas-cli@latest build --profile development --platform ios
npx eas-cli@latest build --profile development --platform android
```

**Graceful fallback (Expo Go & Web):** When on-device OCR is unavailable, the
**Scan Receipt** flow automatically falls back to manual receipt entry and
pasted receipt text parsing using the same deterministic local TypeScript
parser, abbreviation learner, privacy redactor, and confirmation workflow.

## Checks

```bash
npx tsc --noEmit    # typecheck
npm test            # vitest — domain logic (inventory, list, meals, expiry)
npx expo lint       # lint
```

## Project layout

```
src/
├── app/
│   ├── (tabs)/        # Home, My Fridge, Scan, Meals, Shopping List
│   ├── settings.tsx   # modal screen
│   └── _layout.tsx    # Stack + gesture-handler root
├── components/        # cards, badges, tab bar, editor modal, FoodThumb, …
├── constants/         # theme tokens (palette, spacing, radii)
├── data/              # mock.ts seeds, food-images.ts photo map
├── domain/            # pure business logic (unit-tested)
├── lib/api.ts         # backend client (unused while recognition is mocked)
├── services/          # recognition.ts — detection seam (mock → real API)
└── store/             # AppContext — useReducer store + AsyncStorage
```

See `../docs/architecture.md` and `../docs/roadmap.md` for the bigger picture.
