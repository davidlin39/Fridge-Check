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
    takeout = "takeout"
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


# ---------- AI recipe generation ----------

DIETARY_TAGS = [
    "vegetarian", "vegan", "gluten-free", "dairy-free", "nut-free",
    "high-protein", "low-carb", "pescatarian", "halal", "kosher",
]


class MealGenerateRequest(BaseModel):
    """A dish name or free-text request ("something quick with chicken")."""

    request: str = Field(min_length=1, max_length=200)
    servings: int = Field(default=4, ge=1, le=20)
    dietary: list[str] = Field(default_factory=list, max_length=10)
    exclude: list[str] = Field(default_factory=list, max_length=20)
    max_minutes: int | None = Field(default=None, ge=5, le=480)


class GeneratedIngredient(BaseModel):
    name: str
    quantity: float | None = None
    unit: str | None = None
    category: GroceryCategory = GroceryCategory.other
    # Optional/finishing ingredients (garnish, "to taste") — never required
    # for the dish to work and never pushed to the list unchecked.
    optional: bool = False


class GeneratedRecipe(BaseModel):
    name: str
    description: str = ""
    servings: int = Field(ge=1)
    prep_minutes: int = Field(default=20, ge=0)
    cook_minutes: int = Field(default=0, ge=0)
    ingredients: list[GeneratedIngredient]
    instructions: list[str] = []
