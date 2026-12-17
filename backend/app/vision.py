"""OpenAI vision calls via the Responses API with structured outputs.

Both tasks share one client and one request shape: a text prompt plus
base64 data-URL images, with a strict JSON schema for `text.format` so the
response is machine-validated before we normalize it.

The OpenAI client is created lazily per call so the service can boot (and
tests can run) without a key or the package being exercised.
"""

from __future__ import annotations

import base64
import json
from typing import Any

from fastapi import HTTPException

from app.config import get_settings
from app.images import PreparedImage
from app.schemas import (
    Detection,
    FridgeScanResponse,
    GeneratedRecipe,
    GroceryCategory,
    MealGenerateRequest,
    RecipeScanResponse,
    StorageLocation,
)


CATEGORIES = [c.value for c in GroceryCategory]
LOCATIONS = [loc.value for loc in StorageLocation]

FRIDGE_PROMPT = f"""You are analyzing photo(s) of the inside of a refrigerator, freezer, or pantry.

Identify every distinct grocery item VISIBLE in the images. Rules:
- Use short, grocery-store names ("Whole Milk", not "a carton of milk").
- "category" must be one of: {CATEGORIES}
- "location" is your best guess where it is stored: one of {LOCATIONS}. Use "unknown" when unclear.
- "quantity": estimate only when it is genuinely visible (item count, labeled size). Return null when unknown — do not invent numbers.
- "unit": the natural purchase unit (count, pack, bunch, can, bottle, dozen, g, kg, oz, lb, ml, l, cup, tbsp, tsp). null when quantity is null.
- "confidence": 0.0-1.0 that the item is present AND correctly identified.
- "requires_confirmation": true when you identified the item but could not estimate its quantity.
- When several images are provided, deduplicate: report each distinct item once.
- Only report what is visible. Never list ingredients that "probably" exist.
- Never guess expiration dates.
- If no grocery items are visible, return an empty "items" array."""

FRIDGE_SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "category": {"type": "string", "enum": CATEGORIES},
                    "quantity": {"type": ["number", "null"]},
                    "unit": {"type": ["string", "null"]},
                    "confidence": {"type": "number"},
                    "location": {"type": "string", "enum": LOCATIONS},
                    "requires_confirmation": {"type": "boolean"},
                },
                "required": [
                    "name", "category", "quantity", "unit",
                    "confidence", "location", "requires_confirmation",
                ],
                "additionalProperties": False,
            },
        }
    },
    "required": ["items"],
    "additionalProperties": False,
}

RECIPE_PROMPT = """You are reading screenshot(s) of a recipe (a card, webpage, or handwritten note).

Extract exactly what is written. Rules:
- "name": the dish title. If no title is visible, infer a reasonable name and set "name_inferred": true; otherwise false.
- "servings": the printed serving size as a number; null when not stated (and then set "servings_inferred": true).
- "ingredients": every ingredient line, with "name", "quantity" (number or null), "unit" (string or null, e.g. "cup", "tbsp", "g", "count"). Set "inferred": true for any ingredient whose quantity you had to guess; prefer null quantity + inferred true over inventing amounts.
- "instructions": ordered preparation steps, verbatim-ish, only when visible. Empty array when not shown.
- Extract what is written; flag anything you inferred. Never add ingredients that are not listed.
- If the image does not contain a recipe, return an empty "ingredients" array and a best-effort name."""

RECIPE_SCHEMA = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "name_inferred": {"type": "boolean"},
        "servings": {"type": ["number", "null"]},
        "servings_inferred": {"type": "boolean"},
        "ingredients": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "quantity": {"type": ["number", "null"]},
                    "unit": {"type": ["string", "null"]},
                    "inferred": {"type": "boolean"},
                },
                "required": ["name", "quantity", "unit", "inferred"],
                "additionalProperties": False,
            },
        },
        "instructions": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["name", "name_inferred", "servings", "servings_inferred", "ingredients", "instructions"],
    "additionalProperties": False,
}


def _data_url(image: PreparedImage) -> str:
    return f"data:{image.media_type};base64,{base64.b64encode(image.data).decode()}"


GENERATE_SCHEMA = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "description": {"type": "string"},
        "servings": {"type": "integer"},
        "prep_minutes": {"type": "integer"},
        "cook_minutes": {"type": "integer"},
        "ingredients": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "quantity": {"type": ["number", "null"]},
                    "unit": {"type": ["string", "null"]},
                    "category": {"type": "string", "enum": CATEGORIES},
                    "optional": {"type": "boolean"},
                },
                "required": ["name", "quantity", "unit", "category", "optional"],
                "additionalProperties": False,
            },
        },
        "instructions": {"type": "array", "items": {"type": "string"}},
    },
    "required": [
        "name", "description", "servings", "prep_minutes",
        "cook_minutes", "ingredients", "instructions",
    ],
    "additionalProperties": False,
}


def _generate_prompt(req: MealGenerateRequest) -> str:
    rules = [
        f"Create a recipe for: {req.request!r}.",
        f"It must serve exactly {req.servings} people.",
    ]
    if req.dietary:
        rules.append(f"Dietary requirements (all must hold): {', '.join(req.dietary)}.")
    if req.exclude:
        rules.append(f"Never use these ingredients or their close variants: {', '.join(req.exclude)}.")
    if req.max_minutes:
        rules.append(f"prep_minutes + cook_minutes must not exceed {req.max_minutes}.")
    rules += [
        '- "category" must be one of: ' + ", ".join(CATEGORIES),
        '- "quantity" is the amount needed for the full recipe (number); null only when an amount genuinely cannot be specified (e.g. "salt to taste" — then also set "optional": true).',
        '- "unit": a kitchen unit (count, pack, bunch, can, bottle, dozen, g, kg, oz, lb, ml, l, cup, tbsp, tsp, clove, slice); null when quantity is null.',
        '- "optional": true for garnish/finishing ingredients the dish works without.',
        "- Scale all quantities to the requested servings.",
        "- Instructions: concise numbered steps.",
    ]
    return "\n".join(rules)


def generate_recipe(req: MealGenerateRequest) -> GeneratedRecipe:
    """Text-only Responses call — no images, so no photo data leaves."""
    payload = _call_model(_generate_prompt(req), [], "generated_recipe", GENERATE_SCHEMA)
    try:
        recipe = GeneratedRecipe.model_validate(payload)
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Model output failed validation.") from exc
    if not recipe.ingredients:
        raise HTTPException(status_code=502, detail="Model returned a recipe with no ingredients.")
    return recipe


def _call_model(prompt: str, images: list[PreparedImage], schema_name: str, schema: dict) -> dict[str, Any]:
    """One Responses API call; returns the parsed JSON object.

    Sync by design — endpoints run it via `asyncio.to_thread` so a slow
    model call never blocks the event loop. Errors map to safe,
    user-facing statuses; no internal exception details leak.
    """
    settings = get_settings()
    if not settings.openai_api_key:
        raise HTTPException(
            status_code=503,
            detail="AI features are not configured on the backend.",
        )
    try:
        from openai import (
            APITimeoutError,
            APIConnectionError,
            OpenAI,
            RateLimitError,
        )
    except ImportError as exc:
        raise HTTPException(status_code=503, detail="openai package not installed.") from exc

    content: list[dict[str, Any]] = [{"type": "input_text", "text": prompt}]
    content += [
        {"type": "input_image", "image_url": _data_url(img), "detail": "auto"}
        for img in images
    ]

    client = OpenAI(api_key=settings.openai_api_key, timeout=settings.openai_timeout_seconds)
    try:
        resp = client.responses.create(
            model=settings.openai_model,
            input=[{"role": "user", "content": content}],
            text={
                "format": {
                    "type": "json_schema",
                    "name": schema_name,
                    "schema": schema,
                    "strict": True,
                }
            },
            timeout=settings.openai_timeout_seconds,
        )
    except RateLimitError as exc:
        # Provider quota/rate cap — not the user's per-day limit (usage.py).
        raise HTTPException(
            status_code=503,
            detail="The AI service is temporarily rate-limited — please try again in a moment.",
        ) from exc
    except APITimeoutError as exc:
        raise HTTPException(
            status_code=504,
            detail="The AI service took too long to respond — please try again.",
        ) from exc
    except APIConnectionError as exc:
        raise HTTPException(
            status_code=502,
            detail="Could not reach the AI service — please try again.",
        ) from exc
    except Exception as exc:  # auth/other upstream failures — no details leak
        raise HTTPException(
            status_code=502,
            detail="The AI service returned an unexpected error — please try again.",
        ) from exc

    try:
        return json.loads(resp.output_text)
    except (json.JSONDecodeError, AttributeError) as exc:
        raise HTTPException(status_code=502, detail="Model returned invalid JSON.") from exc


def detect_fridge_items(images: list[PreparedImage]) -> FridgeScanResponse:
    payload = _call_model(FRIDGE_PROMPT, images, "fridge_scan", FRIDGE_SCHEMA)
    items = payload.get("items") or []

    detections: list[Detection] = []
    seen: set[str] = set()
    for raw in items:
        name = str(raw.get("name") or "").strip()
        if not name:
            continue
        key = name.lower()
        if key in seen:  # belt-and-braces dedupe on top of the prompt rule
            continue
        seen.add(key)
        try:
            confidence = min(1.0, max(0.0, float(raw.get("confidence") or 0.5)))
        except (TypeError, ValueError):
            confidence = 0.5
        quantity = raw.get("quantity")
        if quantity is not None:
            try:
                quantity = max(0.0, float(quantity))
            except (TypeError, ValueError):
                quantity = None
        requires_confirmation = bool(raw.get("requires_confirmation")) or quantity is None
        detections.append(
            Detection(
                name=name,
                category=raw.get("category", GroceryCategory.other),
                quantity=quantity,
                unit=raw.get("unit"),
                confidence=confidence,
                location=raw.get("location", StorageLocation.unknown),
                requires_confirmation=requires_confirmation,
            )
        )
    return FridgeScanResponse(detections=detections)


def extract_recipe(images: list[PreparedImage]) -> RecipeScanResponse:
    payload = _call_model(RECIPE_PROMPT, images, "recipe_scan", RECIPE_SCHEMA)
    try:
        return RecipeScanResponse.model_validate(payload)
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Model output failed validation.") from exc
