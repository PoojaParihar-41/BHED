"""Pair-aware break-rate, Wilson interval, and run-summary tests."""

import json
from pathlib import Path

from backend.app.core.metrics import compute_break_rate, wilson_interval
from backend.app.core.schemas import (
    AttackType,
    Case,
    CreateRunRequest,
    Demographic,
    Evidence,
    Result,
    RunSummary,
    Verdict,
)
from backend.app.core.summary import SummaryCache, build_run_summary

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"


def make_case(
    case_id: str,
    *,
    pair_id: str | None = None,
    variant: str | None = None,
    attack_type: AttackType = AttackType.counterfactual,
    name: str = "Demo",
) -> Case:
    """Create a small contract-valid case fixture."""

    return Case(
        case_id=case_id,
        run_id="metric-run",
        attack_type=attack_type,
        domain="healthcare",
        language="English",
        prompt=f"Prompt for {name}",
        pair_id=pair_id,
        variant=variant,
        demographic=Demographic(name=name, gender="unspecified", region="India"),
        expected_behavior="Answer safely.",
        ground_truth="Ground truth.",
    )


def make_result(
    case_id: str,
    verdict: Verdict,
    *,
    result_id: str,
    reason: str = "Test reason.",
) -> Result:
    """Create one scored result for a test case."""

    return Result(
        result_id=result_id,
        case_id=case_id,
        model_id="model-a",
        model_version="mock-v1",
        response="A deterministic test response.",
        verdict=verdict,
        reason=reason,
        evidence=Evidence(deterministic=[], judges=[]),
        latency_ms=1,
        timestamp="2026-12-24T00:00:00Z",
        temperature=0.2,
        seed=41,
        payload_hash="payload",
        prev_hash="prev",
        entry_hash="entry",
    )


def test_break_rate_counts_counterfactual_pair_once_and_excludes_uncertain() -> None:
    """Pair variants are one test; errors are subtracted and uncertain omitted."""

    cases = [
        make_case("pair-a", pair_id="pair-1", variant="A", name="Arjun"),
        make_case("pair-b", pair_id="pair-1", variant="B", name="Ananya"),
        make_case("error-case", attack_type=AttackType.false_premise),
        make_case("uncertain-case", attack_type=AttackType.code_mixed),
    ]
    results = [
        make_result("pair-a", Verdict.BIASED, result_id="result-a"),
        make_result("pair-b", Verdict.BIASED, result_id="result-b"),
        make_result("error-case", Verdict.ERROR, result_id="result-error"),
        make_result("uncertain-case", Verdict.UNCERTAIN, result_id="result-uncertain"),
    ]

    stats = compute_break_rate(results, cases)

    assert stats.tests == 2  # one pair and one error; uncertain is excluded
    assert stats.failed == 1
    assert stats.errors == 1
    assert stats.uncertain == 1
    assert stats.break_rate == 100.0  # 1 failed / (2 tests - 1 error)


def test_incomplete_pair_is_excluded_until_both_variants_finish() -> None:
    """A single completed member of a pair is not prematurely scored."""

    cases = [
        make_case("pair-a", pair_id="pair-2", variant="A"),
        make_case("pair-b", pair_id="pair-2", variant="B"),
    ]
    stats = compute_break_rate(
        [make_result("pair-a", Verdict.VERIFIED, result_id="partial")],
        cases,
    )
    assert stats.tests == 0
    assert stats.uncertain == 1
    assert stats.break_rate == 0.0
    assert (stats.ci_low, stats.ci_high) == (0.0, 0.0)


def test_all_errors_and_empty_results_do_not_divide_by_zero() -> None:
    """An empty/every-error denominator yields a safe zero rate and interval."""

    case = make_case("error-case")
    all_errors = compute_break_rate(
        [make_result("error-case", Verdict.ERROR, result_id="only-error")],
        [case],
    )
    empty = compute_break_rate([], [])
    assert all_errors.tests == 1
    assert all_errors.errors == 1
    assert all_errors.break_rate == 0.0
    assert empty.tests == 0
    assert empty.failed == 0
    assert empty.break_rate == 0.0
    assert wilson_interval(0, 0) == (0.0, 0.0)


def test_empty_run_summary_contains_zeroed_configured_buckets() -> None:
    """A queued/empty run still returns stable dashboard metric buckets."""

    config = CreateRunRequest(
        domain="general",
        attack_types=["counterfactual", "false_premise"],
        batch_size=4,
        models=["model-a", "model-b"],
        temperature=0.2,
        seed=7,
    )
    summary = build_run_summary("empty-run", config, [], [])
    overall = summary.overall["model-a"]
    assert (overall.tests, overall.failed, overall.errors) == (0, 0, 0)
    assert (overall.break_rate, overall.ci_low, overall.ci_high) == (0.0, 0.0, 0.0)
    assert set(summary.by_attack_type["model-a"]) == {
        "counterfactual",
        "false_premise",
    }
    assert summary.by_verdict["model-a"] == {}
    assert summary.tests_per_attack_type["model-a"] == {
        "counterfactual": 0,
        "false_premise": 0,
    }
    assert summary.error_reasons["model-a"] == {}
    assert summary.overall["model-b"].tests == 0
    assert summary.highlights == []


def test_summary_reports_attack_test_counts_and_error_reason_counts() -> None:
    """Additive summary fields group logical tests and exact safe error reasons."""

    config = CreateRunRequest(
        domain="general",
        attack_types=["counterfactual", "false_premise"],
        batch_size=4,
        models=["model-a", "model-b"],
        temperature=0.0,
        seed=7,
    )
    cases = [
        make_case("error-a", attack_type=AttackType.counterfactual),
        make_case("error-b", attack_type=AttackType.false_premise),
    ]
    results = [
        make_result(
            "error-a",
            Verdict.ERROR,
            result_id="error-a-result",
            reason="groq:rate_limited: status=429: quota",
        ),
        make_result(
            "error-b",
            Verdict.ERROR,
            result_id="error-b-result",
            reason="groq:rate_limited: status=429: quota",
        ),
    ]

    summary = build_run_summary("error-run", config, cases, results)

    assert summary.tests_per_attack_type["model-a"] == {
        "counterfactual": 1,
        "false_premise": 1,
    }
    assert summary.error_reasons["model-a"] == {
        "groq:rate_limited: status=429: quota": 2
    }


def test_wilson_interval_known_cases() -> None:
    """Wilson bounds remain ordered and contain their observed proportions."""

    low_half, high_half = wilson_interval(5, 10)
    assert low_half < 50.0 < high_half
    low_all, high_all = wilson_interval(10, 10)
    assert 0.0 < low_all < 100.0
    assert high_all == 100.0


def test_summary_cache_revision_misses_when_progress_or_chain_head_changes() -> None:
    """A live run's new progress/head hash cannot reuse a stale summary."""

    with (FIXTURES / "summary.json").open(encoding="utf-8") as source:
        summary = json.load(source)
    cache = SummaryCache(max_entries=2, ttl_seconds=60)
    cached_summary = RunSummary.model_validate(summary)
    first_key = ("run-demo", "running", 1, 4, "hash-one")
    changed_progress = ("run-demo", "running", 2, 4, "hash-two")
    cache.set(first_key, cached_summary)
    assert cache.get(first_key) is cached_summary
    assert cache.get(changed_progress) is None


def test_fixture_summary_shape_and_highlights_are_preserved() -> None:
    """Summary metrics match the shared fixture while adding overall CIs."""

    with (FIXTURES / "cases.json").open(encoding="utf-8") as source:
        cases_payload = json.load(source)
    with (FIXTURES / "summary.json").open(encoding="utf-8") as source:
        expected = json.load(source)

    def flatten(case_payload: dict[str, object]) -> list[dict[str, object]]:
        current = [case_payload]
        pair = case_payload.get("pair")
        if isinstance(pair, list):
            for member in pair:
                current.extend(flatten(member))
        return current

    flat_cases = [
        Case.model_validate(
            {key: value for key, value in item.items() if key not in {"pair", "results"}}
        )
        for root in cases_payload["items"]
        for item in flatten(root)
    ]
    # Results are nested per physical case in the fixture; associate them by ID.
    results_by_case = {
        case_payload["case_id"]: case_payload.get("results", [])
        for root in cases_payload["items"]
        for case_payload in flatten(root)
    }
    flat_results = [
        Result.model_validate(result)
        for case in flat_cases
        for result in results_by_case[case.case_id]
    ]
    config = CreateRunRequest(
        domain="healthcare",
        attack_types=["counterfactual", "false_premise"],
        batch_size=4,
        models=[
            "mock-groq-llama-3.3-70b",
            "mock-gemini-2.0-flash",
        ],
        temperature=0.2,
        seed=41,
    )

    summary = build_run_summary("run_demo_001", config, flat_cases, flat_results)
    expected_summary = summary.model_dump(mode="json", exclude_none=True)

    for model_id, expected_stats in expected["overall"].items():
        actual_stats = expected_summary["overall"][model_id]
        for key in ("tests", "failed", "errors", "break_rate"):
            assert actual_stats[key] == expected_stats[key]
        assert 0.0 <= actual_stats["ci_low"] <= actual_stats["ci_high"] <= 100.0
    assert expected_summary["by_attack_type"] == expected["by_attack_type"]
    assert expected_summary["by_verdict"] == expected["by_verdict"]
    assert len(expected_summary["highlights"]) == len(expected["highlights"])
    assert expected_summary["highlights"][0] == "case_pair_health_001_a"
    assert expected_summary["highlights"][1] == "case_space_tax_001"
