"""Fridge Check API.

Endpoints:
  GET  /health              — liveness check (unauthenticated)
  POST /api/scan/fridge     — fridge/pantry photo(s) → detected grocery items
  POST /api/scan/recipe     — recipe screenshot(s) → structured recipe
  POST /api/meals/generate  — dish request → generated recipe (no images)

Every /api/* endpoint requires a valid Supabase access token (Bearer
header). Configuration is environment-driven (see app/config.py): in
production the service refuses to boot without the required keys, CORS is
restricted to explicit browser origins (native apps send no Origin header
and are unaffected), uploads are size/format/dimension-checked, OpenAI
calls run off the event loop with a hard timeout, and per-user per-minute
+ per-day AI limits apply — the daily quota is persisted atomically via
Supabase so restarts and retries can't reset or race it.

Uploaded images are validated, optimized, held in memory, and discarded —
never stored, logged, or sent anywhere but the model call. No tokens, API
keys, or user data are logged.
"""

from __future__ import annotations

import asyncio

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.auth import current_user
from app.config import get_settings
from app.images import prepare_images
from app.ratelimit import limiter
from app.schemas import (
    FridgeScanResponse,
    GeneratedRecipe,
    MealGenerateRequest,
    RecipeScanResponse,
)
from app.usage import usage
from app.vision import detect_fridge_items, extract_recipe, generate_recipe

load_dotenv()

settings = get_settings()
settings.validate()  # fail fast — a misconfigured deploy must not boot

app = FastAPI(title="Fridge Check API", version="0.8.0")

# Browser CORS: explicit origins only in production (native mobile apps
# send no Origin header, so a locked-down/empty list does not affect them).
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def cap_request_body(request: Request, call_next):
    """Reject oversized requests before the body is read."""
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > settings.max_body_bytes:
        return JSONResponse(
            status_code=413,
            content={"detail": "Request body too large."},
        )
    return await call_next(request)


@app.exception_handler(Exception)
async def safe_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """Unhandled errors never leak stack traces or internals to clients."""
    return JSONResponse(
        status_code=500,
        content={"detail": "Something went wrong — please try again."},
    )


async def _guard_ai_request(user_id: str) -> None:
    """Per-minute burst limit + persistent daily quota, counted first."""
    limiter.check(user_id)
    await usage.check_and_increment(user_id)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/scan/fridge", response_model=FridgeScanResponse)
async def scan_fridge(
    images: list[UploadFile] = File(...),
    user_id: str = Depends(current_user),
) -> FridgeScanResponse:
    await _guard_ai_request(user_id)
    prepared = await prepare_images(images)
    return await asyncio.to_thread(detect_fridge_items, prepared)


@app.post("/api/scan/recipe", response_model=RecipeScanResponse)
async def scan_recipe(
    images: list[UploadFile] = File(...),
    user_id: str = Depends(current_user),
) -> RecipeScanResponse:
    await _guard_ai_request(user_id)
    prepared = await prepare_images(images)
    return await asyncio.to_thread(extract_recipe, prepared)


@app.post("/api/meals/generate", response_model=GeneratedRecipe)
async def generate_meal(
    body: MealGenerateRequest,
    user_id: str = Depends(current_user),
) -> GeneratedRecipe:
    await _guard_ai_request(user_id)
    return await asyncio.to_thread(generate_recipe, body)
