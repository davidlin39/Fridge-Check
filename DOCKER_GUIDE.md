# Docker & CI/CD Guide for Fridge Check

This guide explains every Docker and GitHub Actions file added to Fridge Check, what each line does, and how to use the commands day-to-day.

> **Production note:** The live backend remains on Render (configured by `render.yaml`) and the database/auth remain on Supabase. Docker is used for reproducible local development and automated CI verification without touching production infrastructure.

---

## 1. Mental Model: Images, Containers, Compose, and CI

| Concept | What it is | Analogy |
|---|---|---|
| **Dockerfile** | Recipe of instructions to package the FastAPI app + Python 3.12 + dependencies | A cooking recipe |
| **Image** | Immutable, read-only snapshot built from a `Dockerfile` | A frozen meal prepped from the recipe |
| **Container** | A running instance of an image | Heating and serving that meal |
| **`.dockerignore`** | Exclusion list for files that should never be sent to Docker during builds | Ingredients you leave out of the kitchen |
| **`compose.yaml`** | Declarative config for running local containers with ports, env files, and volumes | A launch script for local dev |
| **GitHub Actions CI** | Automated checks that run on every PR and push to `main` | An automated inspector before code merges |

---

## 2. `backend/Dockerfile` — Line-by-Line Walkthrough

Fridge Check uses a **multi-stage build** (`builder` → `runtime`) to keep the final image small, fast to rebuild, and secure.

### Stage 1: `builder`
```dockerfile
FROM python:3.12-slim AS builder
```
- Uses official `python:3.12-slim` to match `pythonVersion: "3.12"` in `render.yaml`.
- `-slim` is Debian-based (so binary wheels like `Pillow` install cleanly without compiling from source), while omitting extra OS packages present in the full `python:3.12` image.

```dockerfile
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
```
- `PYTHONDONTWRITEBYTECODE=1`: Prevents Python from writing `.pyc` files inside the container.
- `PYTHONUNBUFFERED=1`: Sends logs straight to stdout/stderr instead of buffering them, so `docker logs` and CI logs appear immediately.

```dockerfile
WORKDIR /build
RUN python -m venv /opt/venv

COPY requirements.txt .
RUN /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt
```
- **Why copy `requirements.txt` before `app/`?** Docker caches each instruction as a layer. Because dependencies change far less often than application code, Docker reuses the cached `pip install` layer on code-only edits — turning 15-second builds into sub-second rebuilds.
- **Why a virtual environment (`/opt/venv`)?** Copying a single `/opt/venv` directory into Stage 2 cleanly transfers every installed package without leaving pip's build cache or system clutter behind.
- **`--no-cache-dir`**: Tells pip not to store downloaded wheel archives in the image layer.

### Stage 2: `runtime`
```dockerfile
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    PORT=8000
```
- Starts from a fresh `python:3.12-slim` image and puts `/opt/venv/bin` on `PATH` so `python` and `uvicorn` automatically use the virtual environment.

```dockerfile
RUN groupadd --system appuser \
    && useradd --system --gid appuser --no-create-home appuser

WORKDIR /app

COPY --from=builder /opt/venv /opt/venv
COPY --chown=appuser:appuser app ./app

USER appuser
```
- **Least privilege (non-root user):** Containers run as `root` by default. Creating `appuser` and switching via `USER appuser` limits the blast radius if an attacker ever compromises the application process.
- Only `app/` is copied — `tests/`, `.env`, and docs are excluded from the runtime image.

```dockerfile
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\") or \"8000\"}/health', timeout=3)"]

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
```
- **`EXPOSE 8000`**: Documents the default container port (publishing to the host still happens via `-p` or `compose.yaml`).
- **`HEALTHCHECK`**: Uses Python's standard library `urllib.request` (no need to install `curl`) to probe `GET /health` every 30s. Docker marks the container `healthy` or `unhealthy` based on the exit code.
- **`exec uvicorn ... --port ${PORT:-8000}`**:
  - `sh -c` expands `${PORT:-8000}` so the image works on platforms that inject a dynamic `$PORT` (like Render, Fly.io, or Cloud Run) while defaulting to `8000` locally.
  - `exec` replaces the shell process with `uvicorn` so `uvicorn` runs as **PID 1** and directly receives `SIGTERM` for graceful shutdowns when the container stops.

---

## 3. `backend/.dockerignore` — What It Excludes and Why

When you run `docker build ./backend`, Docker packages everything in `backend/` (the **build context**) and sends it to the Docker daemon. `.dockerignore` filters files out before that happens:

- **Secrets (`.env`, `.env.*`, `*.local`, `*.pem`, `*.key`)**: Prevents local API keys and Supabase service-role keys from ever being baked into an image layer (even if deleted in a later step, files in earlier layers remain recoverable from image history).
- **Virtual environments & caches (`.venv/`, `venv/`, `__pycache__/`, `.pytest_cache/`)**: Keeps the build context tiny (~50 KB instead of hundreds of MB) and avoids host OS binaries leaking into Linux containers.
- **Non-runtime files (`tests/`, `README.md`, `.git/`, editor folders)**: Keeps the image clean and prevents unrelated edits from invalidating Docker's build cache.

---

## 4. `compose.yaml` — Local Development with Hot Reload & Supabase

`compose.yaml` lives at the repo root so you can start the backend with a single command.

```yaml
services:
  backend:
    build:
      context: ./backend
      dockerfile: Dockerfile
    ports:
      - "8000:8000"
    env_file:
      - path: ./backend/.env
        required: false
    environment:
      PORT: "8000"
    volumes:
      - ./backend/app:/app/app:ro
    command:
      - uvicorn
      - app.main:app
      - --host
      - 0.0.0.0
      - --port
      - "8000"
      - --reload
```

Key pieces:
- **`build`**: Builds the image from `backend/Dockerfile` with `backend/` as the build context.
- **`ports: ["8000:8000"]`**: Maps `host:container` port `8000` so `http://127.0.0.1:8000` on your laptop reaches uvicorn inside the container.
- **`env_file` (`required: false`)**: Injects your existing `backend/.env` variables (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`) into the container at runtime — connecting directly to your existing Supabase project without running a duplicate local database. Setting `required: false` means `docker compose up` still boots cleanly for `/health` checks even before you create `backend/.env`.
- **`volumes: ["./backend/app:/app/app:ro"]`**: Bind-mounts your local `backend/app/` folder into the container (read-only). When you save a Python file on your laptop, the container sees the change immediately.
- **`command` with `--reload`**: Overrides the production `CMD` in the Dockerfile so `uvicorn` watches `/app/app` and automatically restarts on every file save.

---

## 5. `.github/workflows/ci.yml` — Continuous Integration Pipeline

This workflow runs automatically on every **push to `main`** and every **pull request targeting `main`**.

- **`permissions: { contents: read }`**: Follows least-privilege security — CI can read the repo, nothing more.
- **`concurrency` (`cancel-in-progress: true`)**: If you push a second commit to a PR while an earlier run is still executing, GitHub cancels the stale run so you don't waste runner minutes.
- **Two parallel jobs**:
  1. **`backend-tests` (`Backend Unit Tests`)**:
     - Sets up Python 3.12 (matching Render and Docker) with pip dependency caching.
     - Installs `backend/requirements.txt` and runs `pytest tests/ -v`.
     - All OpenAI and Supabase calls are mocked in tests — **zero paid API calls and zero secrets required**.
  2. **`docker-build` (`Verify Docker Image`)**:
     - Uses Docker Buildx with GitHub Actions layer caching (`cache-from: type=gha`, `cache-to: type=gha,mode=max`) for fast builds.
     - Builds `backend/Dockerfile` (`push: false`, `load: true`) — verifies the image builds without publishing to a paid registry.
     - Starts the built container and curls `GET /health` in a retry loop to verify the container actually boots and serves HTTP 200 before tearing it down.

---

## 6. Essential Commands Reference

Run these from the repository root (`Fridge-Check/`):

### Docker Compose (everyday local dev)
```bash
# Build (or rebuild) the image and start the backend with hot reload
docker compose up --build

# Start in the background (detached mode)
docker compose up -d

# Stream live container logs
docker compose logs -f

# Stop and remove containers & networks created by Compose
docker compose down

# Validate compose.yaml syntax and see the resolved config
docker compose config
```

### Standalone Docker (testing the production image)
```bash
# Build the backend image manually
docker build -t fridge-check-backend:local ./backend

# Run the container using your local .env file
docker run --rm -p 8000:8000 --env-file backend/.env fridge-check-backend:local

# Run without .env (development mode — /health works, /api/* returns 401/503)
docker run --rm -p 8000:8000 fridge-check-backend:local

# Verify the container runs as non-root (appuser)
docker run --rm --entrypoint id fridge-check-backend:local

# Inspect running containers and local images
docker ps
docker images
```

### Verifying the running API
```bash
# Liveness check (unauthenticated)
curl http://127.0.0.1:8000/health
# Expected: {"status":"ok","ai_enabled":true}

# Auth check (should return 401 without a Supabase JWT)
curl -X POST http://127.0.0.1:8000/api/meals/generate \
  -H "Content-Type: application/json" \
  -d '{"request":"soup"}'
# Expected: {"detail":"Missing bearer token."}
```

---

## 7. Troubleshooting

- **`port is already allocated` (port 8000 in use)**: Stop any local `uvicorn` process running outside Docker (`lsof -i :8000`), or change the host side of `ports` in `compose.yaml` (e.g., `"8001:8000"`).
- **Added a new package to `backend/requirements.txt` and got `ModuleNotFoundError`**: Bind mounts only sync `app/`, not installed packages. Rebuild the image with `docker compose up --build`.
- **`503` on `/api/*` endpoints**: Ensure `backend/.env` exists and has `OPENAI_API_KEY`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY` set, then restart with `docker compose down && docker compose up`.
