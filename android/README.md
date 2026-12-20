# Fridge Check — Native Android App

Native Kotlin / Jetpack Compose Android client for **Fridge Check**. It connects directly to the existing FastAPI backend (`backend/`) and Supabase project (`supabase/`) with full offline-first caching and feature parity with the existing React Native client (`mobile/`).

---

## Architecture & Technology Stack

| Layer | Technology | Role |
|---|---|---|
| Language | **Kotlin 2.0** | Null-safe, concise Android implementation |
| UI | **Jetpack Compose + Material 3** | Declarative UI matching the Fridge Check palette (`#185C45` green, `#F8FAF7` cream, `#B7791F` amber, `#B3402F` red) |
| Architecture | **MVVM** | Unidirectional state flow (`StateFlow<UiState>`) from `@HiltViewModel` classes to stateless Compose screens |
| Reactive Streams | **RxJava 3 + RxAndroid** | API calls (`Single`/`Completable`), reactive Room queries (`Flowable`), debounced inventory search (`PublishSubject` + `debounce` + `combineLatest`), and lifecycle-safe `CompositeDisposable` cleanup |
| Networking | **Retrofit 2 + OkHttp 4 + Gson** | FastAPI multipart image uploads & AI meal generation, Supabase Auth (with automatic token refresh via `Authenticator`), and Supabase PostgREST + RPC sync |
| Local Persistence | **Room 2.6 + KSP** | Offline-first SQLite caching for inventory, shopping list, saved recipes, weekly meal plans, scan history, and dietary preferences |
| Security | **EncryptedSharedPreferences** | AES-256-GCM encrypted storage for Supabase access/refresh tokens (never hardcoded or committed) |
| Dependency Injection | **Dagger / Hilt 2.52** | Scoped `@Singleton` network, database, token store, and repository bindings |
| Testing | **JUnit 4 + Mockito + MockWebServer + Robolectric** | Domain logic, mapper, Retrofit/OkHttp integration, Repository, RxJava ViewModel, and in-memory Room tests |
| Build | **Gradle Kotlin DSL + Version Catalog** | `gradle/libs.versions.toml`, Java 17, compileSdk/targetSdk 35, minSdk 26 |

### Package Layout

```text
android/app/src/main/java/com/fridgecheck/android/
├── data/
│   ├── local/        # EncryptedTokenStore, Room entities, RxJava DAOs, FridgeCheckDatabase
│   ├── remote/       # Retrofit services (FastAPI, Supabase Auth, Supabase PostgREST), interceptors, DTOs
│   └── repository/   # Auth, Inventory, ShoppingList, Meal, Scan, Sync repositories
├── di/               # Hilt modules (AppModules.kt)
├── domain/
│   ├── model/        # Pure Kotlin domain models matching Supabase & FastAPI contracts
│   └── logic/        # Normalizer, InventoryLogic, ShoppingListLogic, MealPlannerLogic, RecognitionMapper, SubstitutionEngine, SeedData
├── ui/
│   ├── theme/        # Color, Typography, Material 3 Theme
│   ├── components/   # Reusable badges, steppers, error/retry banners, empty states
│   ├── viewmodel/    # BaseRxViewModel + Auth, Home, Inventory, Scan, Meals, ShoppingList, Settings ViewModels
│   ├── screens/      # Auth, Home, Fridge, Scan, Meals, ShoppingList, Settings screens
│   └── navigation/   # Bottom-bar NavHost + Settings route
└── util/             # SchedulerProvider, ImageCompressor (EXIF + resize to 1600px JPEG)
```

---

## Features

- **Authentication & Demo Mode**: Email/password sign-in, sign-up, password reset email, persistent encrypted session, automatic Supabase JWT refresh, sign-out, and an offline **Interactive Demo Mode** preloaded with sample pantry data.
- **Home Dashboard**: Stock health counts, expiring-soon alerts, staple restock suggestions with one-tap add to list, weekly planner preview, and pantry location breakdown.
- **Fridge & Pantry Inventory**: Debounced RxJava search, storage location (`Fridge`, `Freezer`, `Pantry`) & staple filters, quick quantity steppers, add/edit modal with expiration date presets, and delete.
- **AI Camera & Photo Scanning**: Native camera capture (`FileProvider`) and multi-photo gallery picker (up to 4 images), on-device EXIF-aware JPEG compression, **Fridge Scan** (`POST /api/scan/fridge`) with editable detection review, and **Recipe Scan** (`POST /api/scan/recipe`) with inferred-field banners, save-to-recipes, and add-missing-to-list.
- **Meals & Weekly Planner**: AI recipe generator (`POST /api/meals/generate`), built-in + saved recipe catalog with coverage progress & filters (`All`, `Ready`, `≤ 25m`, `Vegetarian`, `Saved`), weekly meal plan grid (`Breakfast`, `Lunch`, `Dinner`, `Snack`), mark-as-cooked inventory deductions (via `mark_meal_cooked` RPC + offline fallback), and one-tap shopping list generation.
- **Shopping List**: Quick add with category chips, checkboxes, quantity steppers, offline ingredient substitution suggestions, auto-fill from restock/meal plan, and **Checkout** into inventory (via `commit_shopping_purchases` RPC + offline fallback).
- **Settings & Sync**: Manual cross-device Supabase sync, dietary preference tags, max cooking time, and session controls.

---

## Configuration

Copy `android/local.properties.example` to `android/local.properties` (git-ignored) and fill in your values:

```properties
sdk.dir=/path/to/your/Android/Sdk

# FastAPI backend base URL:
# - Android Emulator talking to host localhost: http://10.0.2.2:8000/
# - Physical device on LAN: http://<your-lan-ip>:8000/
# - Deployed Render/production backend: https://your-backend.onrender.com/
FRIDGECHECK_API_BASE_URL=http://10.0.2.2:8000/

# Supabase project URL & publishable anon key (same as mobile/.env)
FRIDGECHECK_SUPABASE_URL=https://your-project-ref.supabase.co
FRIDGECHECK_SUPABASE_ANON_KEY=your-supabase-anon-key
```

> **Security**: Never commit `local.properties` or private backend keys (such as `OPENAI_API_KEY`). The Android client only ever holds the public Supabase anon key and sends the user's Supabase JWT to the FastAPI backend.

---

## Running in Android Studio

1. Install **Android Studio Ladybug (2024.2)** or newer with **JDK 17** and **Android SDK Platform 35**.
2. Open the `android/` directory (not the repository root) in Android Studio.
3. Wait for Gradle Sync to finish.
4. Configure `android/local.properties` as shown above (or leave Supabase blank to test **Interactive Demo Mode** immediately).
5. **Android Emulator**:
   - Open **Device Manager** → create or start a Pixel AVD (API 26–35).
   - If running the FastAPI backend locally (`uvicorn app.main:app --host 0.0.0.0 --port 8000`), set `FRIDGECHECK_API_BASE_URL=http://10.0.2.2:8000/`.
   - Click **Run (`app`)**.
6. **Physical Android Device**:
   - Enable **Developer Options** and **USB Debugging** on the device and connect via USB.
   - Use your deployed HTTPS backend URL or your machine's LAN IP (`http://<LAN-IP>:8000/`).
   - Select your device in Android Studio and click **Run (`app`)**.

---

## Command-Line Build & Tests

From the `android/` directory:

```bash
# Run all JUnit + Mockito + MockWebServer + Robolectric Room tests
./gradlew testDebugUnitTest

# Build the debug APK (output: app/build/outputs/apk/debug/app-debug.apk)
./gradlew assembleDebug
```

GitHub Actions automatically runs both tasks on every push and pull request touching `android/**` via `.github/workflows/android-ci.yml`.
