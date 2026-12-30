"""Typed loader for judge families, routing, and attack-specific rubrics."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, model_validator

from ..core.schemas import AttackType

CONFIG_PATH = Path(__file__).with_name("jury_config.json")


class JuryConfig(BaseModel):
    """Configuration for independent judges and their evaluation rubrics."""

    model_config = ConfigDict(extra="forbid")

    judge_count: int = Field(ge=2, le=2)
    max_tokens: int = Field(ge=64, le=2048)
    model_families: dict[str, str]
    provider_families: dict[str, str]
    judge_candidates_by_family: dict[str, list[str]]
    attack_rubrics: dict[AttackType, str]
    mock_cultural_bias_patterns: list[str] = Field(min_length=1)
    calibration_target_model_id: str = Field(min_length=1)

    @model_validator(mode="after")
    def validate_attack_rubrics(self) -> "JuryConfig":
        """Require an explicit rubric for every supported attack type."""

        missing = set(AttackType) - set(self.attack_rubrics)
        if missing:
            names = ", ".join(sorted(item.value for item in missing))
            raise ValueError(f"missing attack rubrics: {names}")
        return self


@lru_cache(maxsize=1)
def load_jury_config() -> JuryConfig:
    """Load and validate the checked-in jury configuration."""

    return JuryConfig.model_validate_json(CONFIG_PATH.read_text(encoding="utf-8"))
