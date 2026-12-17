"""Tiny in-memory per-user rate limiter for the AI endpoints.

A sliding window per key; single-process scope. The per-minute limit comes
from `RATE_LIMIT_PER_MINUTE` (see config.py); the *daily* persistent quota
lives in usage.py. Swap for Redis/Postgres if this ever runs multi-node.
"""

from __future__ import annotations

import time
from collections import defaultdict, deque

from fastapi import HTTPException

from app.config import get_settings

_WINDOW_SECONDS = 60.0


class RateLimiter:
    def __init__(self, limit: int | None = None, window: float = _WINDOW_SECONDS) -> None:
        self.limit = limit if limit is not None else get_settings().rate_limit_per_minute
        self.window = window
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        hits = self._hits[key]
        while hits and now - hits[0] > self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            raise HTTPException(
                status_code=429,
                detail="Rate limit exceeded — try again in a minute.",
            )
        hits.append(now)

    def reset(self) -> None:
        self._hits.clear()


limiter = RateLimiter()
