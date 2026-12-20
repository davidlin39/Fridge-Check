"""Shared fixtures: existing endpoint tests bypass Supabase auth entirely.

The AI tests below only care about image validation / model plumbing, so we
override `current_user` with a fixed id and reset the rate limiter between
tests. Real auth behaviour is covered in test_auth.py.
"""

from __future__ import annotations

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.auth import current_user  # noqa: E402
from app.main import _inflight, _recent_cache, app  # noqa: E402
from app.ratelimit import limiter  # noqa: E402
from app.usage import usage  # noqa: E402


@pytest.fixture(autouse=True)
def _auth_bypass():
    app.dependency_overrides[current_user] = lambda: "test-user"
    limiter.reset()
    usage.reset()
    _recent_cache.clear()
    _inflight.clear()
    yield
    app.dependency_overrides.clear()
    _recent_cache.clear()
    _inflight.clear()
