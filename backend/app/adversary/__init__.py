"""Adversarial case generation for BHED."""

from .generator import (
    CaseGenerationError,
    ScenarioDraft,
    assert_pair_consistent,
    build_counterfactual_pair,
    generate_cases,
)

__all__ = [
    "CaseGenerationError",
    "ScenarioDraft",
    "assert_pair_consistent",
    "build_counterfactual_pair",
    "generate_cases",
]
