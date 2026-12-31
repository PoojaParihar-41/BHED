"""Environment-backed application settings."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, PositiveInt
from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Runtime configuration loaded from environment variables or the root .env."""

    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    mock_llm: bool = True
    groq_api_key: str | None = None
    google_api_key: str | None = None
    openrouter_api_key: str | None = None
    mistral_api_key: str | None = None
    db_path: str = "backend/data/bhed.db"
    default_temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    default_seed: int = 41
    max_concurrency: PositiveInt = 4
    provider_max_concurrency: PositiveInt = 2
    run_chunk_size: PositiveInt = Field(default=20, le=100)
    model_registry_json: str | None = None
    fallback_model_id: str | None = None
    max_provider_retries: int = Field(default=3, ge=0, le=10)
    retry_backoff_seconds: float = Field(default=0.5, ge=0.0, le=30.0)
    http_timeout_seconds: float = Field(default=30.0, gt=0.0, le=300.0)


@lru_cache
def get_settings() -> Settings:
    """Return cached settings so app configuration is consistent per process."""

    return Settings()
