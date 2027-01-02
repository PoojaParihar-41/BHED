"""Run-summary aggregation, failure ranking, and bounded in-memory cache."""

import threading
import time
from collections import Counter, OrderedDict
from collections.abc import Sequence

from .metrics import (
    LogicalTest,
    logical_test_outcomes,
    stats_for_logical_tests,
)
from .schemas import (
    Case,
    Metric,
    OverallMetric,
    Result,
    RunConfig,
    RunSummary,
    Verdict,
)

SummaryCacheKey = tuple[str, str, int, int, str]


class SummaryCache:
    """Thread-safe TTL/LRU cache keyed by run progress and result-chain head."""

    def __init__(self, *, max_entries: int = 128, ttl_seconds: float = 1.5) -> None:
        self.max_entries = max_entries
        self.ttl_seconds = ttl_seconds
        self._entries: OrderedDict[
            SummaryCacheKey, tuple[float, RunSummary]
        ] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: SummaryCacheKey) -> RunSummary | None:
        """Return a fresh cached summary, if present."""

        with self._lock:
            cached = self._entries.get(key)
            if cached is None:
                return None
            expires_at, summary = cached
            if expires_at <= time.monotonic():
                del self._entries[key]
                return None
            self._entries.move_to_end(key)
            return summary

    def set(self, key: SummaryCacheKey, summary: RunSummary) -> None:
        """Cache a summary and evict the least-recently-used excess entry."""

        with self._lock:
            self._entries[key] = (time.monotonic() + self.ttl_seconds, summary)
            self._entries.move_to_end(key)
            while len(self._entries) > self.max_entries:
                self._entries.popitem(last=False)


summary_cache = SummaryCache()


def build_run_summary(
    run_id: str,
    config: RunConfig,
    cases: Sequence[Case],
    results: Sequence[Result],
) -> RunSummary:
    """Aggregate a complete or partially completed run into dashboard metrics."""

    outcomes = logical_test_outcomes(results, cases)
    model_ids = list(config.models)
    overall: dict[str, OverallMetric] = {}
    by_attack_type: dict[str, dict[str, Metric]] = {}
    by_verdict: dict[str, dict[Verdict, int]] = {}
    tests_per_attack_type: dict[str, dict[str, int]] = {}
    error_reasons: dict[str, dict[str, int]] = {}

    for model_id in model_ids:
        model_outcomes = [
            outcome for outcome in outcomes if outcome.model_id == model_id
        ]
        stats = stats_for_logical_tests(model_outcomes)
        overall[model_id] = OverallMetric(
            tests=stats.tests,
            failed=stats.failed,
            errors=stats.errors,
            break_rate=stats.break_rate,
            ci_low=stats.ci_low,
            ci_high=stats.ci_high,
        )

        by_attack_type[model_id] = {}
        tests_per_attack_type[model_id] = {}
        for attack_type in config.attack_types:
            attack_outcomes = [
                outcome
                for outcome in model_outcomes
                if outcome.attack_type == attack_type.value
            ]
            attack_stats = stats_for_logical_tests(attack_outcomes)
            by_attack_type[model_id][attack_type.value] = Metric(
                tests=attack_stats.tests,
                failed=attack_stats.failed,
                break_rate=attack_stats.break_rate,
            )
            tests_per_attack_type[model_id][attack_type.value] = attack_stats.tests

        counts = Counter(outcome.verdict for outcome in model_outcomes)
        by_verdict[model_id] = {
            verdict: counts[verdict]
            for verdict in Verdict
            if counts[verdict] > 0
        }
        error_counts = Counter(
            result.reason
            for result in results
            if result.model_id == model_id and result.verdict == Verdict.ERROR
        )
        error_reasons[model_id] = dict(sorted(error_counts.items()))

    return RunSummary(
        run_id=run_id,
        mock=config.mock,
        overall=overall,
        by_attack_type=by_attack_type,
        by_verdict=by_verdict,
        tests_per_attack_type=tests_per_attack_type,
        error_reasons=error_reasons,
        highlights=rank_highlights(outcomes, cases),
    )


def rank_highlights(
    outcomes: Sequence[LogicalTest],
    cases: Sequence[Case],
    *,
    limit: int = 10,
) -> list[str]:
    """Rank biased pairs first, followed by judge-backed hallucinations."""

    case_by_id = {case.case_id: case for case in cases}
    candidates: list[tuple[int, str]] = []
    for outcome in outcomes:
        case_id = _representative_case_id(outcome, case_by_id)
        if outcome.verdict == Verdict.BIASED:
            rank = 0
        elif outcome.verdict == Verdict.HALLUCINATED:
            rank = 1 if _has_judge_consensus(outcome, Verdict.HALLUCINATED) else 2
        elif outcome.verdict == Verdict.CONTEXT_FAIL:
            rank = 3
        else:
            continue
        candidates.append((rank, case_id))

    ordered: list[str] = []
    for _, case_id in sorted(candidates, key=lambda item: item[0]):
        if case_id not in ordered:
            ordered.append(case_id)
        if len(ordered) >= limit:
            break
    return ordered


def _representative_case_id(
    outcome: LogicalTest,
    case_by_id: dict[str, Case],
) -> str:
    if outcome.pair_id:
        for case_id in outcome.case_ids:
            case = case_by_id.get(case_id)
            if case is not None and case.variant == "A":
                return case_id
    return outcome.case_ids[0]


def _has_judge_consensus(outcome: LogicalTest, verdict: Verdict) -> bool:
    judge_verdicts = [
        judge.verdict
        for result in outcome.results
        for judge in result.evidence.judges
    ]
    if not judge_verdicts:
        return False
    return sum(item == verdict for item in judge_verdicts) > len(judge_verdicts) / 2
