"""Fridge Check API.

Endpoints:
  GET  /health              — liveness check (unauthenticated)
  POST /api/scan/fridge     — fridge/pantry photo(s) → detected grocery items
  POST /api/scan/recipe     — recipe screenshot(s) → structured recipe
  POST /api/meals/generate  — dish request → generated recipe (no images)

The scan endpoints require a valid Supabase access token (Bearer header);
the user id is derived from the verified token and used for rate limiting.
The OpenAI key is read from OPENAI_API_KEY (see .env.example) and never
leaves this service — the mobile app uploads only images. Uploaded images
are validated, held in memory, and discarded; they are never stored or
logged. This service is intended for local development only.
"""

from __future__ import annotations

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from app.auth import current_user
from app.images import prepare_images
from app.ratelimit import limiter
from app.schemas import (
    FridgeScanResponse,
    GeneratedRecipe,
    MealGenerateRequest,
    RecipeScanResponse,
)
from app.vision import detect_fridge_items, extract_recipe, generate_recipe

load_dotenv()

app = FastAPI(title="Fridge Check API", version="0.5.0")

# Dev-friendly CORS; restrict to real origins before deploying anywhere.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/scan/fridge", response_model=FridgeScanResponse)
async def scan_fridge(
    images: list[UploadFile] = File(...),
    user_id: str = Depends(current_user),
) -> FridgeScanResponse:
    limiter.check(user_id)
    prepared = await prepare_images(images)
    return detect_fridge_items(prepared)


@app.post("/api/scan/recipe", response_model=RecipeScanResponse)
async def scan_recipe(
    images: list[UploadFile] = File(...),
    user_id: str = Depends(current_user),
) -> RecipeScanResponse:
    limiter.check(user_id)
    prepared = await prepare_images(images)
    return extract_recipe(prepared)


@app.post("/api/meals/generate", response_model=GeneratedRecipe)
def generate_meal(
    body: MealGenerateRequest,
    user_id: str = Depends(current_user),
) -> GeneratedRecipe:
    limiter.check(user_id)
    return generate_recipe(body)
