"""Settings read from environment variables and the backend .env file."""

from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = BACKEND_DIR / ".env"


class ConfigurationError(RuntimeError):
    """Raised when the backend cannot start because a setting is missing or wrong."""


def _use_async_driver(url: str) -> str:
    """Point a plain PostgreSQL URL at the asyncpg driver."""
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+asyncpg://" + url.removeprefix(prefix)
    return url


class Settings(BaseSettings):
    """Backend settings. Each field maps to an ERECALL_ environment variable.

    Values come from the environment first, then from backend/.env. Empty values
    count as not set, so the default is used.
    """

    model_config = SettingsConfigDict(
        env_prefix="ERECALL_",
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore",
    )

    cors_origins: Annotated[list[str], NoDecode] = ["http://127.0.0.1:3000"]

    database_url: str | None = None
    test_database_url: str | None = None
    local_user_name: str = "Local user"

    llm_provider: Literal["fake", "compatible"] = "fake"
    llm_base_url: str | None = None
    llm_api_key: SecretStr | None = None
    llm_model: str | None = None
    llm_timeout_seconds: float = 60.0
    # Pause in milliseconds between the pieces of a streamed reply from the fake provider.
    fake_stream_delay_ms: Annotated[int, Field(ge=0, le=1000)] = 15

    memory_extraction_enabled: bool = True

    vector_store: str = "pgvector"
    embedding_model: str | None = None
    retrieval_limit: Annotated[int, Field(ge=1, le=50)] = 5
    # Most memories marked "applies to every reply" sent with each reply, newest first.
    every_reply_limit: Annotated[int, Field(ge=0, le=50)] = 5
    # On the retrieval evaluation with a real embedding model, expected memories scored from
    # about 0.23 up and most unrelated ones below 0.20, so 0.20 keeps the first and drops the rest.
    retrieval_min_similarity: Annotated[float, Field(ge=-1, le=1)] = 0.20
    # A new memory is compared with the user's active memories at or above this
    # similarity to decide whether to keep it, skip it or let it replace them.
    memory_reconcile_min_similarity: Annotated[float, Field(ge=-1, le=1)] = 0.6
    # Event memories not changed for this many days are archived by the
    # archive_stale_memories command. Other types never expire.
    event_memory_days: Annotated[int, Field(ge=1)] = 90

    # Traces and metrics are sent with OpenTelemetry only when this is true.
    otel_enabled: bool = False
    # Base URL of an OTLP HTTP receiver. /v1/traces and /v1/metrics are added to it.
    otel_endpoint: str = "http://127.0.0.1:4318"

    # How requests are signed in. "fake" accepts made-up tokens and is for tests and
    # local work only. "supabase" checks Supabase access tokens against the issuer's keys.
    auth_provider: Literal["fake", "supabase"] = "fake"
    # The token issuer, for Supabase https://<project>.supabase.co/auth/v1. Its public
    # keys are read from {issuer}/.well-known/jwks.json.
    auth_issuer: str | None = None
    auth_audience: str = "authenticated"
    # Messages a guest can send in any 24 hours.
    guest_daily_messages: Annotated[int, Field(ge=0)] = 20
    # Guests and their conversations are removed this many hours after they start,
    # by the remove_expired_guests command. Their tokens stop working at the same time.
    guest_retention_hours: Annotated[int, Field(ge=1)] = 24
    # When true, the first signed-in account takes over the local user and its data,
    # once, while the local user has no account.
    claim_local_data: bool = False

    @field_validator("cors_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> object:
        """Turn a comma-separated string into a list of origins."""
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("auth_issuer")
    @classmethod
    def strip_issuer(cls, value: str | None) -> str | None:
        """Drop a trailing slash, so the issuer matches the token's iss claim."""
        return value.rstrip("/") if value else value

    @field_validator("database_url", "test_database_url")
    @classmethod
    def async_driver(cls, value: str | None) -> str | None:
        """Use the asyncpg driver for PostgreSQL URLs."""
        return _use_async_driver(value) if value else value

    def missing_provider_settings(self) -> list[str]:
        """Names of the settings the chosen provider needs but that are not set."""
        if self.llm_provider != "compatible":
            return []
        return [
            name
            for name, value in (
                ("ERECALL_LLM_BASE_URL", self.llm_base_url),
                ("ERECALL_LLM_API_KEY", self.llm_api_key),
                ("ERECALL_LLM_MODEL", self.llm_model),
            )
            if value is None
        ]

    def require_database_url(self) -> str:
        """Return the database URL, or stop with a clear message if it is missing."""
        if self.database_url is None:
            raise ConfigurationError(
                "ERECALL_DATABASE_URL is not set. Add it to backend/.env or the environment."
            )
        return self.database_url


@lru_cache
def get_settings() -> Settings:
    """Return the settings, read once per process."""
    return Settings()
