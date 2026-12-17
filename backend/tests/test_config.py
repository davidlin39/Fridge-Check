"""Production configuration validation (app/config.py)."""

from __future__ import annotations

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.config import get_settings  # noqa: E402


@pytest.fixture
def clean_env(monkeypatch):
    for key in (
        "ENVIRONMENT", "OPENAI_API_KEY", "OPENAI_MODEL", "OPENAI_TIMEOUT_SECONDS",
        "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY",
        "SUPABASE_SERVICE_ROLE_KEY", "RATE_LIMIT_PER_MINUTE",
        "AI_DAILY_LIMIT_PER_USER", "ALLOWED_ORIGINS",
    ):
        monkeypatch.delenv(key, raising=False)
    return monkeypatch


def _prod_env(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "pk-test")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "sr-test")
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://app.example.com")


def test_development_needs_nothing(clean_env):
    clean_env.setenv("ENVIRONMENT", "development")
    get_settings().validate()  # must not raise


def test_defaults(clean_env):
    clean_env.setenv("ENVIRONMENT", "development")
    s = get_settings()
    assert s.openai_model == "gpt-4o-mini"
    assert s.rate_limit_per_minute == 20
    assert s.ai_daily_limit_per_user == 50
    assert s.allowed_origins == ["*"]  # dev convenience only


def test_production_valid(clean_env):
    _prod_env(clean_env)
    s = get_settings()
    s.validate()
    assert s.is_production
    assert s.allowed_origins == ["https://app.example.com"]


@pytest.mark.parametrize("missing", [
    "OPENAI_API_KEY", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
])
def test_production_missing_required_var_fails(clean_env, missing):
    _prod_env(clean_env)
    clean_env.delenv(missing)
    with pytest.raises(RuntimeError, match=missing):
        get_settings().validate()


def test_production_rejects_wildcard_origins(clean_env):
    _prod_env(clean_env)
    clean_env.setenv("ALLOWED_ORIGINS", "*")
    with pytest.raises(RuntimeError, match="ALLOWED_ORIGINS"):
        get_settings().validate()


def test_production_allows_empty_origins(clean_env):
    """No browser origins at all is valid — native apps send no Origin."""
    _prod_env(clean_env)
    clean_env.setenv("ALLOWED_ORIGINS", "")
    get_settings().validate()


def test_invalid_environment_value_fails(clean_env):
    clean_env.setenv("ENVIRONMENT", "staging-ish")
    with pytest.raises(RuntimeError, match="ENVIRONMENT"):
        get_settings().validate()


def test_origins_parsing(clean_env):
    _prod_env(clean_env)
    clean_env.setenv("ALLOWED_ORIGINS", " https://a.com/ , https://b.com ")
    assert get_settings().allowed_origins == ["https://a.com", "https://b.com"]
