"""Typed configuration for guardrail generation and regression sampling."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

CONFIG_PATH = Path(__file__).with_name("patcher_config.json")


class PatcherConfig(BaseModel):
    """Controls patch-model selection, output bounds, and regression sample size."""

    model_config = ConfigDict(extra="forbid")

    attacker_model_id: str = Field(min_length=1)
    max_tokens: int = Field(ge=128, le=2048)
    regression_sample_size: int = Field(ge=0, le=100)
    max_cluster_examples: int = Field(ge=1, le=20)


@lru_cache(maxsize=1)
def load_patcher_config() -> PatcherConfig:
    """Load and validate the checked-in patcher configuration."""

    return PatcherConfig.model_validate_json(CONFIG_PATH.read_text(encoding="utf-8"))
