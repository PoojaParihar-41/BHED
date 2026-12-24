"""Case/result transformations shared by patch orchestration."""

from __future__ import annotations

import inspect
from collections.abc import Awaitable, Sequence
from typing import TypeVar

from ..core.schemas import (
    Case,
    CaseWithResults,
    Result,
)
from .metrics import FAILURE_VERDICTS, group_case_tests, verified_test_groups

T = TypeVar("T")
MaybeAwaitable = T | Awaitable[T]


def flatten_case_views(items: Sequence[CaseWithResults]) -> list[CaseWithResults]:
    """Flatten repository pair nesting without duplicating case IDs."""

    flattened: list[CaseWithResults] = []
    seen: set[str] = set()

    def visit(item: CaseWithResults) -> None:
        if item.case_id not in seen:
            seen.add(item.case_id)
            flattened.append(item)
        for sibling in item.pair or []:
            visit(sibling)

    for item in items:
        visit(item)
    return flattened


def flatten_cases(items: Sequence[CaseWithResults]) -> list[Case]:
    """Project flattened result-bearing views onto the run contract Case model."""

    return [
        Case.model_validate(
            {
                key: value
                for key, value in item.model_dump(mode="python").items()
                if key not in {"results", "pair"}
            }
        )
        for item in flatten_case_views(items)
    ]


def result_map(results: Sequence[Result], model_id: str) -> dict[str, Result]:
    """Index one selected model's results by case ID."""

    return {
        result.case_id: result
        for result in results
        if result.model_id == model_id
    }


def failed_test_groups(
    cases: Sequence[Case],
    results: Sequence[Result],
    model_id: str,
) -> list[list[Case]]:
    """Select failed test units, expanding a failed pair to both variants."""

    by_case = result_map(results, model_id)
    return [
        group
        for group in group_case_tests(cases)
        if any(
            (result := by_case.get(case.case_id)) is not None
            and result.verdict in FAILURE_VERDICTS
            for case in group
        )
    ]


def select_verified_test_groups(
    cases: Sequence[Case],
    results: Sequence[Result],
    model_id: str,
    excluded_case_ids: set[str],
) -> list[list[Case]]:
    """Select verified groups excluding failures already scheduled for replay."""

    return [
        group
        for group in verified_test_groups(cases, results, model_id)
        if not any(case.case_id in excluded_case_ids for case in group)
    ]


async def resolve(value: MaybeAwaitable[T]) -> T:
    """Await async adapters while accepting synchronous B1 callbacks."""

    if inspect.isawaitable(value):
        return await value
    return value
