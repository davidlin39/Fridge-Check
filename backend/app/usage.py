"""Transactional per-user and application-wide AI usage accounting + kill switch.

Two backends:

- Production: the `ai_usage_check_and_hit` Postgres RPC (migration 0011) checks
  per-user daily/monthly and app-wide daily/monthly limits inside one advisory-
  locked transaction BEFORE incrementing any counter, so concurrent requests
  cannot race past configured budgets and counts survive restarts.
- Development / no service key: an in-memory counter with the same check-before-
  increment semantics. Production startup validation refuses to boot without
  SUPABASE_SERVICE_ROLE_KEY so persistence cannot silently degrade.

Kill switch: setting `AI_ENABLED=false` rejects all AI endpoints immediately
with HTTP 503 before touching OpenAI or consuming quota.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import HTTPException

from app.config import Settings, get_settings

_TIMEOUT = httpx.Timeout(8.0)


class AIDisabledError(HTTPException):
    def __init__(self) -> None:
        super().__init__(
            status_code=503,
            detail=(
                "AI features are temporarily disabled by the administrator. "
                "You can still add items manually, scan receipts on-device, "
                "or browse offline recipes."
            ),
        )


class DailyUsageLimit(HTTPException):
    def __init__(self, detail: str) -> None:
        super().__init__(status_code=429, detail=detail)


def _limit_message(reason: str, settings: Settings) -> str:
    if reason == "app_monthly_limit":
        return (
            "Application monthly AI budget reached — please use manual entry, "
            "on-device receipt scan, or offline catalog recipes."
        )
    if reason == "app_daily_limit":
        return (
            "Application daily AI budget reached — resets at midnight UTC. "
            "Use manual entry, on-device receipt scan, or offline recipes in the meantime."
        )
    if reason == "user_monthly_limit":
        return (
            f"Monthly AI limit reached ({settings.ai_monthly_limit_per_user} requests) — "
            "use manual entry or offline recipes until next month."
        )
    return (
        f"Daily AI limit reached ({settings.ai_daily_limit_per_user} requests) — "
        "resets at midnight UTC. Use manual entry or offline recipes in the meantime."
    )


class UsageTracker:
    def __init__(self) -> None:
        self._user_daily: dict[tuple[str, str], int] = defaultdict(int)
        self._user_monthly: dict[tuple[str, str], int] = defaultdict(int)
        self._app_daily: dict[str, int] = defaultdict(int)
        self._app_monthly: dict[str, int] = defaultdict(int)

    def reset(self) -> None:
        self._user_daily.clear()
        self._user_monthly.clear()
        self._app_daily.clear()
        self._app_monthly.clear()

    async def check_and_increment(self, user_id: str) -> None:
        """Enforce kill switch + atomic per-user and app-wide daily/monthly limits."""
        settings = get_settings()
        if not settings.ai_enabled:
            raise AIDisabledError()

        now = datetime.now(timezone.utc)
        day = now.date().isoformat()
        month = now.strftime("%Y-%m")

        if settings.supabase_url and settings.supabase_service_role_key:
            result = await self._hit_remote(settings, user_id, day, month)
            if not result.get("allowed", False):
                reason = str(result.get("reason") or "user_daily_limit")
                raise DailyUsageLimit(_limit_message(reason, settings))
            return

        reason = self._hit_memory(settings, user_id, day, month)
        if reason is not None:
            raise DailyUsageLimit(_limit_message(reason, settings))

    def _hit_memory(
        self, settings: Settings, user_id: str, day: str, month: str
    ) -> str | None:
        if self._app_monthly[month] >= settings.ai_app_monthly_limit:
            return "app_monthly_limit"
        if self._app_daily[day] >= settings.ai_app_daily_limit:
            return "app_daily_limit"
        if self._user_monthly[(user_id, month)] >= settings.ai_monthly_limit_per_user:
            return "user_monthly_limit"
        if self._user_daily[(user_id, day)] >= settings.ai_daily_limit_per_user:
            return "user_daily_limit"

        self._user_daily[(user_id, day)] += 1
        self._user_monthly[(user_id, month)] += 1
        self._app_daily[day] += 1
        self._app_monthly[month] += 1
        return None

    async def _hit_remote(
        self, settings: Settings, user_id: str, day: str, month: str
    ) -> dict[str, Any]:
        assert settings.supabase_url and settings.supabase_service_role_key
        try:
            async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
                resp = await client.post(
                    f"{settings.supabase_url}/rest/v1/rpc/ai_usage_check_and_hit",
                    headers={
                        "apikey": settings.supabase_service_role_key,
                        "Authorization": f"Bearer {settings.supabase_service_role_key}",
                    },
                    json={
                        "p_user": user_id,
                        "p_day": day,
                        "p_month": month,
                        "p_user_daily_limit": settings.ai_daily_limit_per_user,
                        "p_user_monthly_limit": settings.ai_monthly_limit_per_user,
                        "p_app_daily_limit": settings.ai_app_daily_limit,
                        "p_app_monthly_limit": settings.ai_app_monthly_limit,
                    },
                )
        except httpx.HTTPError as exc:
            # Fail closed — without accounting there is no cost protection.
            raise HTTPException(
                status_code=503,
                detail="Usage accounting is temporarily unavailable — try again shortly.",
            ) from exc
        if resp.status_code != 200:
            raise HTTPException(
                status_code=503,
                detail="Usage accounting is temporarily unavailable — try again shortly.",
            )
        data = resp.json()
        if not isinstance(data, dict) or "allowed" not in data:
            raise HTTPException(
                status_code=503,
                detail="Usage accounting returned an unexpected response.",
            )
        return data


usage = UsageTracker()
