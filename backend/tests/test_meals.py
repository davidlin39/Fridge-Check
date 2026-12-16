"""AI recipe-generation tests — `_call_model` is patched, so no paid calls."""

from __future__ import annotations

import os
import sys
from unittest.mock import patch

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.main import app  # noqa: E402

client = TestClient(app)

GOOD_RECIPE = {
    "name": "Lemon Herb Chicken",
    "description": "Bright weeknight chicken with a pan sauce.",
    "servings": 4,
    "prep_minutes": 10,
    "cook_minutes": 20,
    "ingredients": [
        {
            "name": "Chicken Breast",
            "quantity": 1.5,
            "unit": "lb",
            "category": "meat",
            "optional": False,
        },
        {
            "name": "Lemon",
            "quantity": 2,
            "unit": "count",
            "category": "fruits",
            "optional": False,
        },
        {
            "name": "Fresh Parsley",
            "quantity": None,
            "unit": None,
            "category": "vegetables",
            "optional": True,
        },
    ],
    "instructions": ["Season the chicken.", "Sear 6 min per side.", "Finish with lemon."],
}


def gen(**overrides):
    body = {"request": "lemon chicken", "servings": 4}
    body.update(overrides)
    return client.post("/api/meals/generate", json=body)


def test_generate_returns_structured_recipe(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    with patch("app.vision._call_model", return_value=GOOD_RECIPE):
        res = gen()
    assert res.status_code == 200
    data = res.json()
    assert data["name"] == "Lemon Herb Chicken"
    assert data["servings"] == 4
    assert data["prep_minutes"] + data["cook_minutes"] == 30
    assert len(data["ingredients"]) == 3
    assert data["ingredients"][2]["optional"] is True
    assert len(data["instructions"]) == 3


def test_generate_prompt_carries_constraints(monkeypatch):
    """Dietary/exclusions/time limits must reach the model prompt."""
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    seen: dict[str, str] = {}

    def spy(prompt, images, schema_name, schema):
        seen["prompt"] = prompt
        assert images == []  # generation sends no images
        return GOOD_RECIPE

    with patch("app.vision._call_model", side_effect=spy):
        gen(dietary=["gluten-free"], exclude=["peanuts"], max_minutes=30)
    assert "gluten-free" in seen["prompt"]
    assert "peanuts" in seen["prompt"]
    assert "30" in seen["prompt"]
    assert "lemon chicken" in seen["prompt"]


def test_generate_validates_request(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    assert gen(request="").status_code == 422
    assert gen(servings=0).status_code == 422
    assert gen(max_minutes=2).status_code == 422


def test_generate_503_without_key(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    assert gen().status_code == 503


def test_generate_rejects_invalid_model_output(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    with patch("app.vision._call_model", return_value={"name": 42}):
        assert gen().status_code == 502
    with patch("app.vision._call_model", return_value={**GOOD_RECIPE, "ingredients": []}):
        assert gen().status_code == 502


def test_generate_requires_auth():
    saved = app.dependency_overrides.copy()
    app.dependency_overrides.clear()
    try:
        assert client.post("/api/meals/generate", json={"request": "x"}).status_code == 401
    finally:
        app.dependency_overrides.update(saved)
