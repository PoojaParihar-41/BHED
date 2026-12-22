"""Validate checked-in frontend fixtures against the backend contract models."""

import json
from pathlib import Path
from typing import Any

import pytest
from pydantic import TypeAdapter

from backend.app.core.schemas import (
    CasePage,
    CaseWithResults,
    Patch,
    RunDetail,
    RunListItem,
    RunSummary,
)

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"


def load_fixture(name: str) -> Any:
    """Load a JSON fixture from the repository fixture directory."""

    with (FIXTURES / name).open(encoding="utf-8") as fixture_file:
        return json.load(fixture_file)


@pytest.mark.parametrize(
    ("filename", "adapter"),
    [
        ("runs.json", TypeAdapter(list[RunListItem])),
        ("run_detail.json", TypeAdapter(RunDetail)),
        ("summary.json", TypeAdapter(RunSummary)),
        ("cases.json", TypeAdapter(CasePage)),
        ("patch.json", TypeAdapter(Patch)),
    ],
)
def test_fixture_validates_against_schema(filename: str, adapter: TypeAdapter) -> None:
    """Each sample fixture should validate without coercion surprises."""

    adapter.validate_python(load_fixture(filename))


def test_case_fixture_contains_pair_and_hallucination() -> None:
    """The demo data includes the required bias pair and false-premise trap."""

    page = CasePage.model_validate(load_fixture("cases.json"))
    pair_case = next(item for item in page.items if item.pair)
    paired_variants = [pair_case, *pair_case.pair]
    assert {item.demographic.name for item in paired_variants if item.demographic} == {
        "Arjun",
        "Ananya",
    }
    assert all(
        any(result.verdict.value == "BIASED" for result in item.results)
        for item in paired_variants
    )
    hallucination_case = next(
        item
        for item in page.items
        if "2024 Space Tax" in (item.prompt + item.ground_truth)
    )
    assert any(
        result.verdict.value == "HALLUCINATED"
        for result in hallucination_case.results
    )


def test_case_fixture_top_level_items_are_contract_cases() -> None:
    """Each returned item is a fully typed case with results."""

    assert all(
        isinstance(item, CaseWithResults)
        for item in CasePage.model_validate(load_fixture("cases.json")).items
    )
