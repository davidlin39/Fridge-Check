"""Fridge Check API.

Endpoints:
  GET  /health              — liveness + AI availability check (unauthenticated)
  POST /api/scan/fridge     — fridge/pantry photo(s) → detected grocery items
  POST /api/scan/recipe     — recipe screenshot(s) → structured recipe
  POST /api/meals/generate  — dish request → generated recipe (no images)

Cost & abuse protections:
- Server-side emergency kill switch (`AI_ENABLED=false`) blocks all OpenAI calls.
- Per-user per-minute rate limit + transactional persistent per-user and
  app-wide daily/monthly limits enforced BEFORE invoking OpenAI.
- Per-user payload-hash in-flight deduplication and 60s idempotency cache
  prevent accidental duplicate OpenAI calls on double-taps or client retries.
- Uploaded images are validated, optimized, held in memory, and discarded —
  never stored, logged, or sent anywhere but the model call.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import time
from typing import Any, Callable, TypeVar

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.auth import current_user
from app.config import get_settings
from app.images import PreparedImage, prepare_images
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

logger = logging.getLogger(__name__)

settings = get_settings()
settings.validate()  # fail fast — a misconfigured deploy must not boot

app = FastAPI(title="Fridge Check API", version="0.9.0")

# Browser CORS: explicit origins only in production (native mobile apps
# send no Origin header, so a locked-down/empty list does not affect them).
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)

T = TypeVar("T")
_IDEMPOTENCY_TTL_SECONDS = 60.0
_MAX_CACHE_ENTRIES = 256
_inflight: dict[str, asyncio.Task[Any]] = {}
_recent_cache: dict[str, tuple[float, Any]] = {}


def _prune_cache(now: float) -> None:
    expired = [k for k, (exp, _) in _recent_cache.items() if exp <= now]
    for k in expired:
        _recent_cache.pop(k, None)
    if len(_recent_cache) > _MAX_CACHE_ENTRIES:
        oldest = sorted(_recent_cache.items(), key=lambda kv: kv[1][0])[
            : len(_recent_cache) - _MAX_CACHE_ENTRIES
        ]
        for k, _ in oldest:
            _recent_cache.pop(k, None)


def _images_digest(prepared: list[PreparedImage]) -> str:
    h = hashlib.sha256()
    for img in prepared:
        h.update(img.media_type.encode())
        h.update(img.data)
    return h.hexdigest()


async def _run_deduped_ai(
    user_id: str,
    endpoint: str,
    payload_digest: str,
    fn: Callable[[], T],
) -> T:
    """Deduplicate identical in-flight and recent (60s) AI requests per user."""
    key = f"{user_id}:{endpoint}:{payload_digest}"
    now = time.monotonic()
    _prune_cache(now)

    cached = _recent_cache.get(key)
    if cached and cached[0] > now:
        return cached[1]

    existing = _inflight.get(key)
    if existing is not None:
        return await existing

    async def _execute() -> T:
        # Check kill switch, rate limit, and transactional quotas BEFORE model call.
        await _guard_ai_request(user_id)
        return await asyncio.to_thread(fn)

    task: asyncio.Task[T] = asyncio.create_task(_execute())
    _inflight[key] = task
    try:
        result = await task
        _recent_cache[key] = (time.monotonic() + _IDEMPOTENCY_TTL_SECONDS, result)
        return result
    finally:
        _inflight.pop(key, None)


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
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "Something went wrong — please try again."},
    )


async def _guard_ai_request(user_id: str) -> None:
    """Per-minute burst limit + kill switch + persistent per-user/app-wide quotas."""
    limiter.check(user_id)
    await usage.check_and_increment(user_id)


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "ai_enabled": get_settings().ai_enabled}


@app.post("/api/scan/fridge", response_model=FridgeScanResponse)
async def scan_fridge(
    images: list[UploadFile] = File(...),
    user_id: str = Depends(current_user),
) -> FridgeScanResponse:
    prepared = await prepare_images(images)
    return await _run_deduped_ai(
        user_id,
        "scan_fridge",
        _images_digest(prepared),
        lambda: detect_fridge_items(prepared),
    )


@app.post("/api/scan/recipe", response_model=RecipeScanResponse)
async def scan_recipe(
    images: list[UploadFile] = File(...),
    user_id: str = Depends(current_user),
) -> RecipeScanResponse:
    prepared = await prepare_images(images)
    return await _run_deduped_ai(
        user_id,
        "scan_recipe",
        _images_digest(prepared),
        lambda: extract_recipe(prepared),
    )


@app.post("/api/meals/generate", response_model=GeneratedRecipe)
async def generate_meal(
    body: MealGenerateRequest,
    user_id: str = Depends(current_user),
) -> GeneratedRecipe:
    digest = hashlib.sha256(
        json.dumps(body.model_dump(), sort_keys=True).encode()
    ).hexdigest()
    return await _run_deduped_ai(
        user_id,
        "meals_generate",
        digest,
        lambda: generate_recipe(body),
    )
