"""Fridge Check API.

Endpoints:
  GET  /health            — liveness check
  POST /api/scan/fridge   — fridge/pantry photo(s) → detected grocery items
  POST /api/scan/recipe   — recipe screenshot(s) → structured recipe

The OpenAI key is read from OPENAI_API_KEY (see .env.example) and never
leaves this service — the mobile app uploads only images. Uploaded images
are validated, held in memory, and discarded; they are never stored or
logged. This service is intended for local development only until auth and
rate limiting land (see docs/roadmap.md).
"""

from __future__ import annotations

from dotenv import load_dotenv
from fastapi import FastAPI, File, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from app.images import prepare_images
from app.schemas import FridgeScanResponse, RecipeScanResponse
from app.vision import detect_fridge_items, extract_recipe

load_dotenv()

app = FastAPI(title="Fridge Check API", version="0.3.0")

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
async def scan_fridge(images: list[UploadFile] = File(...)) -> FridgeScanResponse:
    prepared = await prepare_images(images)
    return detect_fridge_items(prepared)


@app.post("/api/scan/recipe", response_model=RecipeScanResponse)
async def scan_recipe(images: list[UploadFile] = File(...)) -> RecipeScanResponse:
    prepared = await prepare_images(images)
    return extract_recipe(prepared)
