"""Daily per-user AI usage accounting.

Two backends:

- Production: the `ai_usage_hit` Postgres RPC (migration 0005) performs an
  atomic INSERT ... ON CONFLICT DO UPDATE ... RETURNING, so concurrent
  requests can't race the counter and counts survive restarts. Called with
  the *service-role* key — users can never touch their own counters.
- Development / no service key: an in-memory counter. Fine for the
  single-process dev server; production startup validation refuses to boot
  without the service key so persistence can't silently degrade.

The increment happens *before* the model call — an attempted request costs
one unit regardless of outcome, which also makes retry-storms countable.
"""

from __future__ import annotations

import time
from collections import defaultdict
from datetime import datetime, timezone

import httpx
from fastapi import HTTPException

from app.config import get_settings

_TIMEOUT = httpx.Timeout(8.0)


class DailyUsageLimit(HTTPException):
    def __init__(self, limit: int) -> None:
        super().__init__(
            status_code=429,
            detail=(
                f"Daily AI limit reached ({limit} requests) — "
                "your allowance resets at midnight UTC."
            ),
        )


class UsageTracker:
    def __init__(self) -> None:
        self._memory: dict[tuple[str, str], int] = defaultdict(int)

    def reset(self) -> None:
        self._memory.clear()

    async def check_and_increment(self, user_id: str) -> None:
        """Atomically count this request; raise 429 past the daily limit."""
        settings = get_settings()
        day = datetime.now(timezone.utc).date().isoformat()
        if settings.supabase_url and settings.supabase_service_role_key:
            count = await self._hit_remote(
                settings.supabase_url,
                settings.supabase_service_role_key,
                user_id,
                day,
            )
        else:
            count = self._hit_memory(user_id, day)
        if count > settings.ai_daily_limit_per_user:
            raise DailyUsageLimit(settings.ai_daily_limit_per_user)

    def _hit_memory(self, user_id: str, day: str) -> int:
        key = (user_id, day)
        self._memory[key] += 1
        return self._memory[key]

    async def _hit_remote(self, url: str, service_key: str, user_id: str, day: str) -> int:
        try:
            async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
                resp = await client.post(
                    f"{url}/rest/v1/rpc/ai_usage_hit",
                    headers={
                        "apikey": service_key,
                        "Authorization": f"Bearer {service_key}",
                    },
                    json={"p_user": user_id, "p_day": day},
                )
        except httpx.HTTPError as exc:
            # Fail closed — without accounting there's no cost protection.
            raise HTTPException(
                status_code=503,
                detail="Usage accounting is temporarily unavailable — try again shortly.",
            ) from exc
        if resp.status_code != 200:
            raise HTTPException(
                status_code=503,
                detail="Usage accounting is temporarily unavailable — try again shortly.",
            )
        try:
            return int(resp.json())
        except (ValueError, TypeError) as exc:
            raise HTTPException(
                status_code=503,
                detail="Usage accounting returned an unexpected response.",
            ) from exc


usage = UsageTracker()
