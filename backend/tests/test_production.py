"""Phase 8 tests: daily AI limits, quota/timeout errors, safe failures.

All model calls are patched — nothing here makes paid requests. The remote
usage path is exercised against a stubbed httpx client, so no real Supabase
call happens either.
"""

from __future__ import annotations

import asyncio
import io
import os
import sys
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import usage as usage_mod  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.usage import DailyUsageLimit, UsageTracker, usage  # noqa: E402

client = TestClient(app, raise_server_exceptions=False)


def png_bytes(color=(30, 30, 200)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (32, 32), color).save(buf, format="PNG")
    return buf.getvalue()


def post_fridge(color=(30, 30, 200)):
    return client.post(
        "/api/scan/fridge",
        files=[("images", ("f.png", png_bytes(color), "image/png"))],
    )


def post_generate():
    return client.post("/api/meals/generate", json={"request": "soup"})


# ---------- daily limit (in-memory path) ----------


def test_daily_limit_429(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setenv("AI_DAILY_LIMIT_PER_USER", "2")
    with patch("app.vision._call_model", return_value={"items": []}):
        assert post_fridge((10, 20, 30)).status_code == 200
        assert post_fridge((40, 50, 60)).status_code == 200
        resp = post_fridge((70, 80, 90))
    assert resp.status_code == 429
    assert "daily" in resp.json()["detail"].lower()


def test_daily_limit_tracks_per_user(monkeypatch):
    monkeypatch.setenv("AI_DAILY_LIMIT_PER_USER", "1")
    tracker = UsageTracker()
    asyncio.run(tracker.check_and_increment("u1"))
    with pytest.raises(DailyUsageLimit):
        asyncio.run(tracker.check_and_increment("u1"))
    asyncio.run(tracker.check_and_increment("u2"))  # other user unaffected


def test_daily_limit_counts_before_model_call(monkeypatch):
    """A failed request still consumes quota — retry storms are countable."""
    monkeypatch.setenv("AI_DAILY_LIMIT_PER_USER", "1")
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    from fastapi import HTTPException

    with patch(
        "app.vision._call_model",
        side_effect=HTTPException(status_code=502, detail="upstream"),
    ):
        assert post_fridge().status_code == 502
        assert post_fridge().status_code == 429  # quota, not another upstream call


# ---------- remote (Supabase RPC) path ----------


class _FakeResp:
    def __init__(self, status=200, body=1):
        self.status_code = status
        self._body = body

    def json(self):
        return self._body


class _FakeClient:
    """Stands in for httpx.AsyncClient inside _hit_remote."""

    next_resp = _FakeResp()
    raise_error = None

    def __init__(self, *a, **k):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def post(self, url, headers=None, json=None):
        assert url.endswith("/rest/v1/rpc/ai_usage_check_and_hit")
        assert "service-key" == headers["apikey"]
        if _FakeClient.raise_error:
            raise _FakeClient.raise_error
        return _FakeClient.next_resp


def test_remote_usage_hit_returns_count(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-key")
    monkeypatch.setenv("AI_DAILY_LIMIT_PER_USER", "10")
    _FakeClient.next_resp = _FakeResp(200, {"allowed": True, "user_daily": 3})
    monkeypatch.setattr(usage_mod.httpx, "AsyncClient", _FakeClient)
    tracker = UsageTracker()
    asyncio.run(tracker.check_and_increment("u1"))  # allowed → fine

    _FakeClient.next_resp = _FakeResp(200, {"allowed": False, "reason": "user_daily_limit"})
    with pytest.raises(DailyUsageLimit):
        asyncio.run(tracker.check_and_increment("u1"))


def test_remote_usage_failure_fails_closed(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-key")
    _FakeClient.raise_error = usage_mod.httpx.ConnectError("down")
    monkeypatch.setattr(usage_mod.httpx, "AsyncClient", _FakeClient)
    try:
        tracker = UsageTracker()
        with pytest.raises(Exception) as exc:
            asyncio.run(tracker.check_and_increment("u1"))
        assert getattr(exc.value, "status_code", None) == 503
    finally:
        _FakeClient.raise_error = None


# ---------- quota / timeout / upstream errors ----------


def _fake_openai_module(exc: Exception):
    """sys.modules['openai'] stand-in: real error classes, stub client."""
    import types

    import openai

    class FakeResponses:
        @staticmethod
        def create(**kwargs):
            raise exc

    fake = types.SimpleNamespace(
        **{name: getattr(openai, name) for name in dir(openai)}
    )
    fake.OpenAI = lambda **kwargs: types.SimpleNamespace(responses=FakeResponses())
    return fake


def _http_request():
    import httpx

    return httpx.Request("POST", "https://api.openai.com/v1/responses")


def test_openai_quota_error_maps_to_safe_503(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    import httpx
    import openai

    from app.vision import _call_model

    err = openai.RateLimitError(
        "quota exceeded",
        response=httpx.Response(429, request=_http_request()),
        body=None,
    )
    monkeypatch.setitem(sys.modules, "openai", _fake_openai_module(err))
    with pytest.raises(Exception) as exc:
        _call_model("p", [], "s", {})
    assert getattr(exc.value, "status_code", None) == 503
    assert "quota" not in str(getattr(exc.value, "detail", "")).lower()


def test_openai_timeout_maps_to_504(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    import openai

    from app.vision import _call_model

    err = openai.APITimeoutError(request=_http_request())
    monkeypatch.setitem(sys.modules, "openai", _fake_openai_module(err))
    with pytest.raises(Exception) as exc:
        _call_model("p", [], "s", {})
    assert getattr(exc.value, "status_code", None) == 504


def test_unhandled_error_returns_safe_500(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    with patch("app.main.prepare_images", side_effect=RuntimeError("secret internals")):
        resp = post_fridge()
    assert resp.status_code == 500
    assert resp.json()["detail"] == "Something went wrong — please try again."


# ---------- request-body cap ----------


def test_oversized_request_rejected_early():
    huge = settings_len = get_settings().max_body_bytes + 1
    resp = client.post(
        "/api/scan/fridge",
        content=b"x" * 0,  # body irrelevant; Content-Length header is checked first
        headers={"Content-Length": str(huge)},
    )
    assert resp.status_code == 413


# ---------- health ----------


def test_health_is_public_and_available():
    assert client.get("/health").status_code == 200
    assert client.get("/health").json() == {"status": "ok", "ai_enabled": True}


# ---------- image optimization ----------


def test_large_image_is_downscaled_for_model(monkeypatch):
    """Uploads bigger than MODEL_MAX_DIM get resized before the model call."""
    from app.images import MODEL_MAX_DIM, _verify_and_optimize

    buf = io.BytesIO()
    Image.new("RGB", (4000, 2000), (10, 10, 10)).save(buf, format="JPEG")
    prepared = _verify_and_optimize(buf.getvalue(), get_settings())
    with Image.open(io.BytesIO(prepared.data)) as out:
        assert max(out.size) <= MODEL_MAX_DIM
        assert out.format == "JPEG"
    assert prepared.media_type == "image/jpeg"
