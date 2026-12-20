"""Auth + rate-limit behaviour on the scan endpoints.

`verify_supabase_token` is patched so tests never call Supabase; the FastAPI
dependency override from conftest is lifted per-test where needed.
"""

from __future__ import annotations

import io
import os
import sys
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.auth import current_user  # noqa: E402
from app.main import app  # noqa: E402
from app.ratelimit import RateLimiter, limiter  # noqa: E402

client = TestClient(app)


def png_bytes(color=(10, 200, 10)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (32, 32), color).save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture
def real_auth():
    """Temporarily remove the conftest bypass so `current_user` runs for real."""
    saved = app.dependency_overrides.copy()
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()
    app.dependency_overrides.update(saved)


def post_fridge(color=(10, 200, 10), **kwargs):
    return client.post(
        "/api/scan/fridge",
        files=[("images", ("fridge.png", png_bytes(color), "image/png"))],
        **kwargs,
    )


def test_missing_token_is_401(real_auth):
    assert post_fridge().status_code == 401


def test_invalid_token_is_401(real_auth):
    with patch("app.auth.verify_supabase_token", return_value=None):
        resp = post_fridge(headers={"Authorization": "Bearer bogus"})
    assert resp.status_code == 401


def test_valid_token_reaches_handler(real_auth, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")

    async def fake_verify(token: str):
        assert token == "good-token"
        return "user-abc"

    with patch("app.auth.verify_supabase_token", side_effect=fake_verify), patch(
        "app.vision._call_model", return_value={"items": []}
    ):
        resp = post_fridge(headers={"Authorization": "Bearer good-token"})
    assert resp.status_code == 200


def test_rate_limit_429(real_auth, monkeypatch):
    """After `limit` requests from one user, the next returns 429."""
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setattr(limiter, "limit", 2)

    async def fake_verify(token: str):
        return "user-limited"

    with patch("app.auth.verify_supabase_token", side_effect=fake_verify), patch(
        "app.vision._call_model", return_value={"items": []}
    ):
        headers = {"Authorization": "Bearer tok"}
        assert post_fridge((10, 200, 10), headers=headers).status_code == 200
        assert post_fridge((20, 200, 20), headers=headers).status_code == 200
        assert post_fridge((30, 200, 30), headers=headers).status_code == 429


def test_limiter_blocks_after_limit():
    rl = RateLimiter(limit=3)
    rl.check("u1")
    rl.check("u1")
    rl.check("u1")
    with pytest.raises(Exception) as exc:
        rl.check("u1")
    assert getattr(exc.value, "status_code", None) == 429
    # Other keys unaffected
    rl.check("u2")
