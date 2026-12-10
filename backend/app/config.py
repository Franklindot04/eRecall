"""Settings read from environment variables."""

from functools import lru_cache
from typing import Annotated

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    """Backend settings. Each field maps to an ERECALL_ environment variable."""

    model_config = SettingsConfigDict(env_prefix="ERECALL_")

    cors_origins: Annotated[list[str], NoDecode] = ["http://127.0.0.1:3000"]

    @field_validator("cors_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> object:
        """Turn a comma-separated string into a list of origins."""
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value


@lru_cache
def get_settings() -> Settings:
    """Return the settings, read once per process."""
    return Settings()
