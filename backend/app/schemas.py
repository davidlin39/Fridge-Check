"""Pydantic models for the scan endpoints.

Two vocabularies are involved:
- The *recognition* vocabulary below (what the vision model returns)
- The *app* vocabulary in mobile/src/domain/types.ts — the mobile client maps
  between them; this service stays faithful to the grocery domain.
"""

from __future__ import annotations

from enum import Enum

from pydantic import BaseModel, Field


class GroceryCategory(str, Enum):
    dairy = "dairy"
    meat = "meat"
    seafood = "seafood"
    vegetables = "vegetables"
    fruits = "fruits"
    beverages = "beverages"
    condiments = "condiments"
    grains = "grains"
    frozen_foods = "frozen_foods"
    other = "other"


class StorageLocation(str, Enum):
    fridge = "fridge"
    freezer = "freezer"
    pantry = "pantry"
    unknown = "unknown"


class Detection(BaseModel):
    """One recognized grocery item."""

    name: str
    category: GroceryCategory = GroceryCategory.other
    # Null means the quantity could not be estimated — never invented.
    quantity: float | None = None
    unit: str | None = None
    confidence: float = Field(default=0.5, ge=0.0, le=1.0)
    location: StorageLocation = StorageLocation.unknown
    # True when the user should eyeball the quantity before saving.
    requires_confirmation: bool = False


class FridgeScanResponse(BaseModel):
    detections: list[Detection]


class RecipeIngredient(BaseModel):
    name: str
    quantity: float | None = None
    unit: str | None = None
    # True when the value was inferred (typical amount), not printed.
    inferred: bool = False


class RecipeScanResponse(BaseModel):
    name: str
    name_inferred: bool = False
    servings: float | None = None
    servings_inferred: bool = False
    ingredients: list[RecipeIngredient]
    instructions: list[str] = []
