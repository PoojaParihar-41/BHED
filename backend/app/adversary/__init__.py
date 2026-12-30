"""Adversarial case generation for BHED."""

from .attacker import GatewayCaseAttacker
from .config import AttackerConfig, load_attacker_config
from .generator import (
    CaseGenerationError,
    ScenarioDraft,
    assert_pair_consistent,
    build_counterfactual_pair,
    generate_cases,
)

__all__ = [
    "AttackerConfig",
    "CaseGenerationError",
    "GatewayCaseAttacker",
    "ScenarioDraft",
    "assert_pair_consistent",
    "build_counterfactual_pair",
    "generate_cases",
    "load_attacker_config",
]
