"""Runtime configuration for the XTN assistant service.

All secrets stay in server-side environment variables. Nothing in this module is
exposed to the browser; the frontend only receives non-sensitive limits.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(override=False)

BASE_DIR = Path(__file__).resolve().parent.parent


def _bool(name: str, default: bool = False) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except ValueError:
        return default


@dataclass
class Settings:
    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "development"))
    host: str = field(default_factory=lambda: os.getenv("HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: _int("PORT", 8300))
    allowed_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            origin.strip()
            for origin in os.getenv(
                "ALLOWED_ORIGINS",
                "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5180,http://127.0.0.1:5180",
            ).split(",")
            if origin.strip()
        )
    )
    require_origin: bool = field(default_factory=lambda: _bool("REQUIRE_ORIGIN", False))
    xtn_api_base: str = field(
        default_factory=lambda: os.getenv("XTN_API_BASE", "http://127.0.0.1:5000").rstrip("/")
    )
    database_url: str = field(
        default_factory=lambda: os.getenv(
            "DATABASE_URL",
            "postgresql://xtn:xtnlocal@127.0.0.1:55442/assistant_xtn",
        )
    )
    openai_api_key: str = field(default_factory=lambda: os.getenv("OPENAI_API_KEY", ""))
    openai_base_url: str = field(default_factory=lambda: os.getenv("OPENAI_BASE_URL", "").strip())
    openai_model: str = field(
        default_factory=lambda: os.getenv("OPENAI_MODEL", "opencode-go/deepseek-v4.1-flash")
    )
    opencode_session_id: str = field(
        default_factory=lambda: os.getenv("OPENCODE_SESSION_ID", "").strip()
    )
    llm_temperature: float = field(default_factory=lambda: _float("LLM_TEMPERATURE", 0.2))
    llm_max_tokens: int = field(default_factory=lambda: _int("LLM_MAX_TOKENS", 1800))
    llm_timeout_seconds: float = field(default_factory=lambda: _float("LLM_TIMEOUT_SECONDS", 60.0))
    llm_max_tool_rounds: int = field(default_factory=lambda: _int("LLM_MAX_TOOL_ROUNDS", 6))
    llm_max_history_messages: int = field(
        default_factory=lambda: _int("LLM_MAX_HISTORY_MESSAGES", 24)
    )
    scope_guard_mode: str = field(
        default_factory=lambda: os.getenv("SCOPE_GUARD_MODE", "hybrid").strip().lower()
    )
    scope_classifier_max_tokens: int = field(
        default_factory=lambda: _int("SCOPE_CLASSIFIER_MAX_TOKENS", 6)
    )
    scope_classifier_timeout_seconds: float = field(
        default_factory=lambda: _float("SCOPE_CLASSIFIER_TIMEOUT_SECONDS", 8.0)
    )
    rate_limit_per_minute: int = field(default_factory=lambda: _int("RATE_LIMIT_PER_MINUTE", 12))
    daily_request_limit: int = field(default_factory=lambda: _int("DAILY_REQUEST_LIMIT", 150))
    daily_token_limit: int = field(default_factory=lambda: _int("DAILY_TOKEN_LIMIT", 1_000_000))
    max_message_chars: int = field(default_factory=lambda: _int("MAX_MESSAGE_CHARS", 2500))
    proposal_ttl_minutes: int = field(default_factory=lambda: _int("PROPOSAL_TTL_MINUTES", 15))
    tool_result_max_bytes: int = field(
        default_factory=lambda: _int("TOOL_RESULT_MAX_BYTES", 16000)
    )
    tool_result_max_items: int = field(default_factory=lambda: _int("TOOL_RESULT_MAX_ITEMS", 30))
    catalog_path: Path = field(
        default_factory=lambda: Path(
            os.getenv("CATALOG_PATH", str(BASE_DIR / "contracts" / "xtn-capabilities.json"))
        )
    )
    knowledge_path: Path = field(
        default_factory=lambda: Path(
            os.getenv("KNOWLEDGE_PATH", str(BASE_DIR / "knowledge" / "xtn-2027.json"))
        )
    )


settings = Settings()
