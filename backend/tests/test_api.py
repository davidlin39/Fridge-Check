"""Tests for the scan endpoints.

The OpenAI client is never exercised: `app.vision._call_model` is patched
with canned payloads, so the suite runs offline and free.
"""

from __future__ import annotations

import io
import json
import os
import sys
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.config import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.vision import detect_fridge_items, extract_recipe  # noqa: E402
from app.images import PreparedImage  # noqa: E402

MAX_IMAGES = get_settings().max_images

client = TestClient(app)


def png_bytes(color=(200, 30, 30), size=(64, 64)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def post_fridge(files: list[tuple[str, bytes, str]]):
    return client.post(
        "/api/scan/fridge",
        files=[("images", (name, data, mime)) for name, data, mime in files],
    )


def post_recipe(files: list[tuple[str, bytes, str]]):
    return client.post(
        "/api/scan/recipe",
        files=[("images", (name, data, mime)) for name, data, mime in files],
    )


# ---------- plumbing / validation ----------


def test_health():
    assert client.get("/health").json() == {"status": "ok"}


def test_fridge_rejects_non_image():
    resp = post_fridge([("notes.txt", b"hello world", "text/plain")])
    assert resp.status_code == 400


def test_fridge_rejects_empty_file():
    resp = post_fridge([("empty.png", b"", "image/png")])
    assert resp.status_code == 400


def test_fridge_rejects_too_many_images():
    files = [(f"i{n}.png", png_bytes(), "image/png") for n in range(MAX_IMAGES + 1)]
    assert post_fridge(files).status_code == 413


def test_fridge_503_without_api_key(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    resp = post_fridge([("fridge.png", png_bytes(), "image/png")])
    assert resp.status_code == 503


def test_fridge_model_failure_surfaces_502(monkeypatch):
    from fastapi import HTTPException

    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    with patch(
        "app.main.detect_fridge_items",
        side_effect=HTTPException(status_code=502, detail="Vision request failed"),
    ):
        resp = post_fridge([("fridge.png", png_bytes(), "image/png")])
        assert resp.status_code == 502


# ---------- normalization ----------


def img() -> PreparedImage:
    return PreparedImage(data=png_bytes(), media_type="image/png")


def test_fridge_normalizes_and_dedupes(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    payload = {
        "items": [
            {
                "name": "Whole Milk", "category": "dairy", "quantity": 1,
                "unit": "bottle", "confidence": 0.95, "location": "fridge",
                "requires_confirmation": False,
            },
            # Duplicate name (case variant) — must be dropped.
            {
                "name": "whole milk", "category": "dairy", "quantity": 2,
                "unit": "bottle", "confidence": 0.5, "location": "fridge",
                "requires_confirmation": False,
            },
            # Unknown quantity — passed through as null, flagged.
            {
                "name": "Leftover Soup", "category": "other", "quantity": None,
                "unit": None, "confidence": 0.6, "location": "fridge",
                "requires_confirmation": True,
            },
            # Missing name — dropped.
            {
                "name": " ", "category": "produce", "quantity": 1,
                "unit": "count", "confidence": 0.9, "location": "pantry",
                "requires_confirmation": False,
            },
        ]
    }
    with patch("app.vision._call_model", return_value=payload):
        result = detect_fridge_items([img()])

    assert len(result.detections) == 2
    milk = result.detections[0]
    assert milk.name == "Whole Milk" and milk.quantity == 1 and not milk.requires_confirmation
    soup = result.detections[1]
    assert soup.quantity is None and soup.unit is None and soup.requires_confirmation


def test_fridge_empty_result(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    with patch("app.vision._call_model", return_value={"items": []}):
        result = detect_fridge_items([img()])
    assert result.detections == []


def test_fridge_flags_null_quantity_for_confirmation(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    payload = {
        "items": [{
            "name": "Juice", "category": "beverages", "quantity": None,
            "unit": "bottle", "confidence": 0.9, "location": "fridge",
            "requires_confirmation": False,
        }]
    }
    with patch("app.vision._call_model", return_value=payload):
        result = detect_fridge_items([img()])
    assert result.detections[0].requires_confirmation is True


def test_fridge_endpoint_end_to_end(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    payload = {
        "items": [{
            "name": "Eggs", "category": "dairy", "quantity": 6,
            "unit": "count", "confidence": 0.9, "location": "fridge",
            "requires_confirmation": False,
        }]
    }
    with patch("app.vision._call_model", return_value=payload):
        resp = post_fridge([("fridge.png", png_bytes(), "image/png")])
    assert resp.status_code == 200
    assert resp.json()["detections"][0]["name"] == "Eggs"


# ---------- recipe ----------


def test_recipe_extraction(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    payload = {
        "name": "Tomato Soup",
        "name_inferred": False,
        "servings": 4,
        "servings_inferred": False,
        "ingredients": [
            {"name": "Tomatoes", "quantity": 6, "unit": "count", "inferred": False},
            {"name": "Olive Oil", "quantity": None, "unit": None, "inferred": True},
        ],
        "instructions": ["Chop tomatoes.", "Simmer 20 minutes."],
    }
    with patch("app.vision._call_model", return_value=payload):
        result = extract_recipe([img()])

    assert result.name == "Tomato Soup"
    assert result.servings == 4
    assert result.ingredients[1].inferred is True
    assert len(result.instructions) == 2


def test_recipe_endpoint(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    payload = {
        "name": "My Recipe", "name_inferred": True, "servings": None,
        "servings_inferred": True, "ingredients": [], "instructions": [],
    }
    with patch("app.vision._call_model", return_value=payload):
        resp = post_recipe([("recipe.png", png_bytes(), "image/png")])
    assert resp.status_code == 200
    body = resp.json()
    assert body["name_inferred"] is True and body["ingredients"] == []


def test_recipe_rejects_non_image():
    resp = post_recipe([("doc.txt", b"not an image", "text/plain")])
    assert resp.status_code == 400


def test_recipe_503_without_key(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    resp = post_recipe([("recipe.png", png_bytes(), "image/png")])
    assert resp.status_code == 503
