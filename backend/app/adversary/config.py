"""Typed model configuration for the real adversarial case attacker."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

CONFIG_PATH = Path(__file__).with_name("attacker_config.json")


class AttackerConfig(BaseModel):
    """Free-tier model and deterministic sampling configuration."""

    model_config = ConfigDict(extra="forbid")

    attacker_model_id: str = Field(min_length=1)
    temperature: Literal[0.0] = 0.0
    max_tokens: int = Field(ge=128, le=4096)


@lru_cache(maxsize=1)
def load_attacker_config() -> AttackerConfig:
    """Load the configured adversary model ID."""

    return AttackerConfig.model_validate_json(CONFIG_PATH.read_text(encoding="utf-8"))
