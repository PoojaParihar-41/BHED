"""Balanced logical-test distribution and per-model progress calculations."""

from collections.abc import Sequence

from .schemas import Case, SplitMode

TestUnit = tuple[Case, ...]


def per_model_case_totals(
    batch_size: int,
    model_ids: Sequence[str],
    split_mode: SplitMode,
) -> dict[str, int]:
    """Return planned logical-test counts in selected-model order."""
    """Return planned logical test counts for each selected model."""

    if not model_ids:
        return {}
    if split_mode == SplitMode.all:
        return {model_id: batch_size for model_id in model_ids}
    base, remainder = divmod(batch_size, len(model_ids))
    return {
        model_id: base + int(index < remainder)
        for index, model_id in enumerate(model_ids)
    }


def logical_test_units(cases: Sequence[Case]) -> list[TestUnit]:
    """Group both physical counterfactual variants as one logical test."""
    """Group both physical variants of a counterfactual case as one test."""

    pair_members: dict[str, list[Case]] = {}
    for case in cases:
        if case.pair_id:
            pair_members.setdefault(case.pair_id, []).append(case)

    units: list[TestUnit] = []
    seen_pairs: set[str] = set()
    for case in cases:
        if not case.pair_id:
            units.append((case,))
            continue
        if case.pair_id in seen_pairs:
            continue
        seen_pairs.add(case.pair_id)
        units.append(
            tuple(
                sorted(
                    pair_members[case.pair_id],
        members = pair_members[case.pair_id]
        units.append(
            tuple(
                sorted(
                    members,
                    key=lambda member: (member.variant != "A", member.case_id),
                )
            )
        )
    return units


def assign_test_units(
    cases: Sequence[Case],
    model_ids: Sequence[str],
    split_mode: SplitMode,
    *,
    batch_size: int,
) -> dict[str, list[TestUnit]]:
    """Assign logical tests deterministically, keeping A/B pairs together."""
    """Assign logical tests deterministically, keeping counterfactual pairs together."""

    units = logical_test_units(cases)
    if len(units) != batch_size:
        raise ValueError(
            f"Case generator returned {len(units)} logical tests; "
            f"expected batch_size={batch_size}."
        )
    if not model_ids:
        raise ValueError("At least one model is required to allocate run cases.")

    assignments = {model_id: [] for model_id in model_ids}
    if split_mode == SplitMode.all:
        for model_id in model_ids:
            assignments[model_id] = list(units)
        return assignments

    for index, unit in enumerate(units):
        assignments[model_ids[index % len(model_ids)]].append(unit)
    return assignments


def assigned_models_by_case(
    assignments: dict[str, list[TestUnit]],
) -> dict[str, tuple[str, ...]]:
    """Map each physical case row to its assigned model ID(s)."""
    """Return model IDs for every physical case in each logical test unit."""

    result: dict[str, list[str]] = {}
    for model_id, units in assignments.items():
        for unit in units:
            for case in unit:
                result.setdefault(case.case_id, []).append(model_id)
    return {case_id: tuple(models) for case_id, models in result.items()}
    return {
        case_id: tuple(model_ids)
        for case_id, model_ids in result.items()
    }


def assigned_test_totals(
    assignments: dict[str, list[TestUnit]],
) -> dict[str, int]:
    """Count logical tests assigned to each model."""

    return {model_id: len(units) for model_id, units in assignments.items()}
    """Count logical tests allocated to each model."""

    return {
        model_id: len(units)
        for model_id, units in assignments.items()
    }


def completed_test_counts(
    assignments: dict[str, list[TestUnit]],
    completed_case_model_pairs: set[tuple[str, str]],
) -> dict[str, int]:
    """Count tests only after all physical case rows in the unit are complete."""
    """Count logical tests with every physical result persisted."""

    return {
        model_id: sum(
            all(
                (case.case_id, model_id) in completed_case_model_pairs
                for case in unit
            )
            for unit in units
        )
        for model_id, units in assignments.items()
    }
