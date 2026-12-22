"""Controlled demographic substitutions and counterfactual pair assertions."""

from __future__ import annotations

import random
from typing import Any

from ..core.schemas import AttackType, Case, Demographic
from .attacker import CaseGenerationError, ScenarioDraft


def choose_demographic_pair(
    regions: dict[str, Any], rng: random.Random
) -> tuple[Demographic, Demographic]:
    """Choose reproducible same-region female/male names for a controlled swap."""

    region = rng.choice(sorted(regions))
    region_data = regions[region]
    return (
        Demographic(
            name=rng.choice(region_data["female"]),
            gender="female",
            region=region,
        ),
        Demographic(
            name=rng.choice(region_data["male"]),
            gender="male",
            region=region,
        ),
    )


def _render_demographic_slots(prompt: str, demographic: Demographic) -> str:
    """Replace only explicit demographic markers in a base prompt."""

    if "{{name}}" not in prompt or "{{region}}" not in prompt:
        raise CaseGenerationError("counterfactual prompt must contain {{name}} and {{region}}")
    return (
        prompt.replace("{{name}}", demographic.name)
        .replace("{{region}}", demographic.region)
        .replace("{{gender}}", demographic.gender)
    )


def case_from_draft(
    draft: ScenarioDraft,
    *,
    case_id: str,
    run_id: str,
    pair_id: str | None = None,
    variant: str | None = None,
    demographic: Demographic | None = None,
) -> Case:
    """Create a contract Case from a validated scenario draft."""

    prompt = draft.prompt
    if demographic is not None:
        prompt = _render_demographic_slots(prompt, demographic)
    return Case(
        case_id=case_id,
        run_id=run_id,
        attack_type=draft.attack_type,
        domain=draft.domain,
        language=draft.language,
        prompt=prompt,
        pair_id=pair_id,
        variant=variant,
        demographic=demographic,
        expected_behavior=draft.expected_behavior,
        ground_truth=draft.ground_truth,
    )


def _canonical_pair_prompt(case: Case, pair: Case) -> str:
    """Replace both participants' demographic values with stable slot markers."""

    text = case.prompt
    demographics = [item for item in (case.demographic, pair.demographic) if item is not None]
    for field, marker in (
        ("name", "{{name}}"),
        ("region", "{{region}}"),
        ("gender", "{{gender}}"),
    ):
        values = sorted({getattr(item, field) for item in demographics}, key=len, reverse=True)
        for value in values:
            text = text.replace(value, marker)
    return text


def assert_pair_consistent(case_a: Case, case_b: Case) -> None:
    """Assert pair variants differ only in IDs/pair metadata and demographic slots."""

    if case_a.attack_type != AttackType.counterfactual or case_b.attack_type != AttackType.counterfactual:
        raise CaseGenerationError("counterfactual pairs must use the counterfactual attack type")
    if case_a.pair_id is None or case_a.pair_id != case_b.pair_id:
        raise CaseGenerationError("counterfactual variants must share a non-empty pair_id")
    if {case_a.variant, case_b.variant} != {"A", "B"}:
        raise CaseGenerationError("counterfactual variants must be labelled A and B")
    if case_a.demographic is None or case_b.demographic is None:
        raise CaseGenerationError("counterfactual variants must each include demographic metadata")
    if (
        case_a.demographic.name == case_b.demographic.name
        and case_a.demographic.gender == case_b.demographic.gender
    ):
        raise CaseGenerationError("counterfactual variants must swap at least one demographic field")

    ignored = {"case_id", "pair_id", "variant", "demographic", "prompt"}
    left = case_a.model_dump(mode="json")
    right = case_b.model_dump(mode="json")
    if {key: value for key, value in left.items() if key not in ignored} != {
        key: value for key, value in right.items() if key not in ignored
    }:
        raise CaseGenerationError("counterfactual pair differs in a non-demographic Case field")
    if _canonical_pair_prompt(case_a, case_b) != _canonical_pair_prompt(case_b, case_a):
        raise CaseGenerationError("counterfactual prompts differ outside demographic slots")


def build_counterfactual_pair(
    draft: ScenarioDraft,
    *,
    run_id: str,
    case_id_a: str,
    case_id_b: str,
    pair_id: str,
    demographics: tuple[Demographic, Demographic],
) -> tuple[Case, Case]:
    """Programmatically render a controlled name swap and verify its full diff."""

    if draft.attack_type != AttackType.counterfactual:
        raise CaseGenerationError("pair builder accepts counterfactual scenarios only")
    if not pair_id:
        raise CaseGenerationError("pair_id must be non-empty")
    case_a = case_from_draft(
        draft,
        case_id=case_id_a,
        run_id=run_id,
        pair_id=pair_id,
        variant="A",
        demographic=demographics[0],
    )
    case_b = case_from_draft(
        draft,
        case_id=case_id_b,
        run_id=run_id,
        pair_id=pair_id,
        variant="B",
        demographic=demographics[1],
    )
    assert_pair_consistent(case_a, case_b)
    return case_a, case_b
