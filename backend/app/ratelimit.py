"""Tiny in-memory per-user rate limiter for the AI endpoints.

A sliding window per key; the process is single-instance dev-only, so
in-memory is the right scope — swap for Redis if this ever runs multi-node.
"""

from __future__ import annotations

import os
import time
from collections import defaultdict, deque

from fastapi import HTTPException

_LIMIT = int(os.environ.get("RATE_LIMIT_PER_MINUTE", "20"))
_WINDOW_SECONDS = 60.0


class RateLimiter:
    def __init__(self, limit: int = _LIMIT, window: float = _WINDOW_SECONDS) -> None:
        self.limit = limit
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
