"""Frontend-aligned model split and pair-preserving assignment tests."""

from backend.app.core.progress import (
    assign_test_units,
    assigned_models_by_case,
    assigned_test_totals,
    per_model_case_totals,
)
from backend.app.core.schemas import Case, SplitMode


def _case(
    case_id: str,
    *,
    pair_id: str | None = None,
    variant: str | None = None,
) -> Case:
    """Create a progress-assignment test case."""

    return Case(
        case_id=case_id,
        run_id="progress-run",
        attack_type="counterfactual" if pair_id else "false_premise",
        domain="general",
        language="English",
        prompt=f"Prompt {case_id}",
        pair_id=pair_id,
        variant=variant,
        demographic=None,
        expected_behavior="Use supplied evidence.",
        ground_truth="Ground truth.",
    )


def test_frontend_quotient_remainder_examples() -> None:
    """Split totals match the shared frontend helper examples."""

    assert per_model_case_totals(
        40,
        ["m1", "m2", "m3", "m4"],
        SplitMode.split,
    ) == {"m1": 10, "m2": 10, "m3": 10, "m4": 10}
    assert per_model_case_totals(
        40,
        ["m1", "m2", "m3"],
        SplitMode.split,
    ) == {"m1": 14, "m2": 13, "m3": 13}
    assert per_model_case_totals(
        10,
        ["m1", "m2", "m3", "m4"],
        SplitMode.split,
    ) == {"m1": 3, "m2": 3, "m3": 2, "m4": 2}


def test_all_mode_assigns_full_batch_to_every_model() -> None:
    """All mode assigns every test to every selected model."""

    cases = [_case(f"case-{index}") for index in range(4)]
    assignments = assign_test_units(
        cases,
        ["m1", "m2"],
        SplitMode.all,
        batch_size=4,
    )
    assert assigned_test_totals(assignments) == {"m1": 4, "m2": 4}
    per_case = assigned_models_by_case(assignments)
    assert all(per_case[case.case_id] == ("m1", "m2") for case in cases)


def test_split_keeps_counterfactual_pair_on_one_model() -> None:
    """Both physical variants of one logical pair share one model assignment."""

    cases = [
        _case("pair-a", pair_id="pair-1", variant="A"),
        _case("single"),
        _case("pair-b", pair_id="pair-1", variant="B"),
        _case("single-2"),
    ]
    assignments = assign_test_units(
        cases,
        ["m1", "m2"],
        SplitMode.split,
        batch_size=3,
    )
    per_case = assigned_models_by_case(assignments)
    assert per_case["pair-a"] == per_case["pair-b"]
    assert assigned_test_totals(assignments) == {"m1": 2, "m2": 1}
