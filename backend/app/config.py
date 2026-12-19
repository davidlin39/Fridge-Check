"""Runtime configuration — development vs production.

Everything is env-driven (`load_dotenv()` in main picks up `.env` locally).
`get_settings()` parses once; `validate()` enforces what production needs —
it is called at app startup so a misconfigured deploy fails fast instead of
serving half-broken requests.

Required in production: OPENAI_API_KEY, SUPABASE_URL,
SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY.
ALLOWED_ORIGINS must never contain "*" in production (native apps don't
send Origin headers, so an empty list still lets them work while no
browser origin is permitted).
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field

DEVELOPMENT = "development"
PRODUCTION = "production"
_ENVIRONMENTS = {DEVELOPMENT, PRODUCTION}


def _int_env(name: str, default: int) -> int:
    raw = os.environ.get(name, "")
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        raise RuntimeError(f"{name} must be an integer, got {raw!r}") from None


def _float_env(name: str, default: float) -> float:
    raw = os.environ.get(name, "")
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        raise RuntimeError(f"{name} must be a number, got {raw!r}") from None


def _bool_env(name: str, default: bool) -> bool:
    raw = os.environ.get(name, "").strip().lower()
    if not raw:
        return default
    if raw in {"1", "true", "yes", "on"}:
        return True
    if raw in {"0", "false", "no", "off"}:
        return False
    raise RuntimeError(f"{name} must be a boolean (true/false), got {raw!r}")


@dataclass(frozen=True)
class Settings:
    environment: str = DEVELOPMENT
    ai_enabled: bool = True  # Server-side emergency kill switch (AI_ENABLED=false)
    openai_api_key: str | None = None
    openai_model: str = "gpt-4o-mini"
    openai_timeout_seconds: float = 60.0
    supabase_url: str | None = None
    supabase_publishable_key: str | None = None
    supabase_service_role_key: str | None = None
    rate_limit_per_minute: int = 20
    ai_daily_limit_per_user: int = 50
    ai_monthly_limit_per_user: int = 500
    ai_app_daily_limit: int = 500
    ai_app_monthly_limit: int = 10000
    allowed_origins: list[str] = field(default_factory=list)
    # Upload hard limits (also enforced per-image in images.py).
    max_body_bytes: int = 64 * 1024 * 1024  # whole request
    max_images: int = 6
    max_image_bytes: int = 10 * 1024 * 1024  # per image
    max_image_dimension: int = 8000  # px longest side accepted

    @property
    def is_production(self) -> bool:
        return self.environment == PRODUCTION

    def validate(self) -> None:
        """Raise RuntimeError listing every production problem found."""
        problems: list[str] = []
        if self.environment not in _ENVIRONMENTS:
            problems.append(
                f"ENVIRONMENT must be one of {sorted(_ENVIRONMENTS)}, got {self.environment!r}"
            )
        if not self.is_production:
            if problems:
                raise RuntimeError("; ".join(problems))
            return

        if self.ai_enabled and not self.openai_api_key:
            problems.append("OPENAI_API_KEY is required in production when AI_ENABLED=true")
        if not self.supabase_url:
            problems.append("SUPABASE_URL is required in production")
        if not self.supabase_publishable_key:
            problems.append("SUPABASE_PUBLISHABLE_KEY is required in production")
        if not self.supabase_service_role_key:
            problems.append(
                "SUPABASE_SERVICE_ROLE_KEY is required in production "
                "(persistent daily/monthly AI-usage accounting)"
            )
        if "*" in self.allowed_origins:
            problems.append("ALLOWED_ORIGINS must not contain '*' in production")
        if self.rate_limit_per_minute < 1:
            problems.append("RATE_LIMIT_PER_MINUTE must be >= 1")
        if self.ai_daily_limit_per_user < 1:
            problems.append("AI_DAILY_LIMIT_PER_USER must be >= 1")
        if self.ai_monthly_limit_per_user < 1:
            problems.append("AI_MONTHLY_LIMIT_PER_USER must be >= 1")
        if self.ai_app_daily_limit < 1:
            problems.append("AI_APP_DAILY_LIMIT must be >= 1")
        if self.ai_app_monthly_limit < 1:
            problems.append("AI_APP_MONTHLY_LIMIT must be >= 1")
        if problems:
            raise RuntimeError("Invalid production configuration: " + "; ".join(problems))


def get_settings() -> Settings:
    environment = os.environ.get("ENVIRONMENT", DEVELOPMENT).strip().lower() or DEVELOPMENT
    origins_raw = os.environ.get("ALLOWED_ORIGINS", "")
    origins = [o.strip().rstrip("/") for o in origins_raw.split(",") if o.strip()]
    if environment != PRODUCTION and not origins:
        origins = ["*"]  # dev convenience only — never in production
    return Settings(
        environment=environment,
        ai_enabled=_bool_env("AI_ENABLED", True),
        openai_api_key=os.environ.get("OPENAI_API_KEY") or None,
        openai_model=os.environ.get("OPENAI_MODEL", "gpt-4o-mini"),
        openai_timeout_seconds=_float_env("OPENAI_TIMEOUT_SECONDS", 60.0),
        supabase_url=(os.environ.get("SUPABASE_URL", "").rstrip("/") or None),
        supabase_publishable_key=(
            os.environ.get("SUPABASE_PUBLISHABLE_KEY")
            or os.environ.get("SUPABASE_ANON_KEY")
            or None
        ),
        supabase_service_role_key=os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or None,
        rate_limit_per_minute=_int_env("RATE_LIMIT_PER_MINUTE", 20),
        ai_daily_limit_per_user=_int_env("AI_DAILY_LIMIT_PER_USER", 50),
        ai_monthly_limit_per_user=_int_env("AI_MONTHLY_LIMIT_PER_USER", 500),
        ai_app_daily_limit=_int_env("AI_APP_DAILY_LIMIT", 500),
        ai_app_monthly_limit=_int_env("AI_APP_MONTHLY_LIMIT", 10000),
        allowed_origins=origins,
        max_body_bytes=_int_env("MAX_BODY_BYTES", 64 * 1024 * 1024),
        max_images=_int_env("MAX_IMAGES", 6),
        max_image_bytes=_int_env("MAX_IMAGE_BYTES", 10 * 1024 * 1024),
        max_image_dimension=_int_env("MAX_IMAGE_DIMENSION", 8000),
    )
