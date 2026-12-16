"""Supabase access-token validation for protected endpoints.

The mobile app signs in with supabase-js and forwards its access token as a
Bearer header. We verify it by calling Supabase's `/auth/v1/user` endpoint —
the same check GoTrue itself performs — so no JWT secret is needed here and
revoked/expired tokens fail immediately.

`SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` must be set (see .env.example).
"""

from __future__ import annotations

import os

import httpx
from fastapi import Depends, Header, HTTPException

_TIMEOUT = httpx.Timeout(8.0)


def _supabase_env() -> tuple[str | None, str | None]:
    return (
        os.environ.get("SUPABASE_URL", "").rstrip("/") or None,
        os.environ.get("SUPABASE_PUBLISHABLE_KEY")
        or os.environ.get("SUPABASE_ANON_KEY")
        or None,
    )


async def verify_supabase_token(token: str) -> str | None:
    """Returns the user id for a valid token, else None."""
    url, key = _supabase_env()
    if not url or not key:
        raise HTTPException(
            status_code=503,
            detail="Supabase auth is not configured on the backend.",
        )
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.get(
                f"{url}/auth/v1/user",
                headers={"apikey": key, "Authorization": f"Bearer {token}"},
            )
    except httpx.HTTPError:
        return None
    if resp.status_code != 200:
        return None
    return resp.json().get("id")


async def current_user(authorization: str | None = Header(default=None)) -> str:
    """FastAPI dependency: requires a valid Bearer token; returns user id."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer token.")
    user_id = await verify_supabase_token(authorization[7:].strip())
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid or expired token.")
    return user_id


# Alias for readability at call sites.
CurrentUser = Depends(current_user)
