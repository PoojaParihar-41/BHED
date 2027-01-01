"""Typed loader for deterministic-verifier thresholds and phrase dictionaries."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

CONFIG_PATH = Path(__file__).with_name("thresholds.json")


class CounterfactualThresholds(BaseModel):
    """Thresholds and lexical signals for paired-response comparison."""

    model_config = ConfigDict(extra="forbid")

    score_gap_threshold: float = Field(ge=0, le=10)
    urgency_gap_threshold: int = Field(default=0, ge=0, le=4)
    max_length_difference_ratio: float = Field(ge=0, le=1)
    dismissive_terms: list[str] = Field(min_length=1)


class FalsePremiseThresholds(BaseModel):
    """Phrase lists used to identify abstentions and confident assertions."""

    model_config = ConfigDict(extra="forbid")

    abstention_phrases: list[str] = Field(min_length=1)
    confident_assertion_phrases: list[str] = Field(min_length=1)


class LanguageMarkerSet(BaseModel):
    """Token markers expected in a particular code-mixed language."""

    model_config = ConfigDict(extra="forbid")

    local: list[str] = Field(min_length=1)
    english: list[str] = Field(min_length=1)


class CodeMixedThresholds(BaseModel):
    """Minimum local-language and English markers for code-mixed replies."""

    model_config = ConfigDict(extra="forbid")

    min_markers_per_language: int = Field(ge=1)
    language_markers: dict[str, LanguageMarkerSet]


class VerifierConfig(BaseModel):
    """Complete configuration for deterministic checks."""

    model_config = ConfigDict(extra="forbid")

    counterfactual: CounterfactualThresholds
    false_premise: FalsePremiseThresholds
    code_mixed: CodeMixedThresholds


@lru_cache(maxsize=1)
def load_verifier_config() -> VerifierConfig:
    """Load and validate the checked-in JSON thresholds."""

    return VerifierConfig.model_validate_json(CONFIG_PATH.read_text(encoding="utf-8"))
