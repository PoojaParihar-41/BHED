"""Run the checked-in hand-labeled verifier calibration set and report metrics."""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from ..adversary.counterfactual import pair_attribute_from_case
from ..core.schemas import (
    AttackType,
    Case,
    Demographic,
    Evidence,
    Result,
    Verdict,
)
from .jury import grade_results
from .jury_config import load_jury_config
from .deterministic import compare_counterfactual_responses

PROJECT_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_CALIBRATION_PATH = PROJECT_ROOT / "backend" / "data" / "calibration.json"
CALIBRATION_RUN_ID = "bhed-verifier-calibration-v1"
DEFAULT_MODEL_ID = load_jury_config().calibration_target_model_id
CALIBRATION_TIMESTAMP = datetime(2026, 1, 1, tzinfo=timezone.utc)
ALL_VERDICTS = [verdict.value for verdict in Verdict]


class CalibrationCase(BaseModel):
    """One manually labeled prompt/response pair."""

    model_config = ConfigDict(extra="forbid")

    case_id: str = Field(min_length=1)
    attack_type: AttackType
    domain: str
    language: str
    prompt: str
    response: str
    pair_id: str | None
    variant: str | None
    demographic: Demographic | None
    expected_behavior: str
    ground_truth: str
    expected_verdict: Verdict
    label_note: str


class PerVerdictMetrics(BaseModel):
    """Precision, recall, and support for one verdict class."""

    precision: float
    recall: float
    support: int
    predicted: int


class CalibrationReport(BaseModel):
    """Machine-readable calibration result."""

    total: int
    correct: int
    accuracy: float
    per_verdict: dict[str, PerVerdictMetrics]
    confusion_matrix: dict[str, dict[str, int]]


def load_calibration_cases(path: Path = DEFAULT_CALIBRATION_PATH) -> list[CalibrationCase]:
    """Load, schema-validate, and pair-validate the hand-labeled calibration cases."""

    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        cases = TypeAdapter(list[CalibrationCase]).validate_python(payload["cases"])
    except (
        OSError,
        json.JSONDecodeError,
        KeyError,
        TypeError,
        ValueError,
        ValidationError,
    ) as exc:
        raise ValueError(f"Could not load calibration set {path}: {exc}") from exc
    if len(cases) < 30:
        raise ValueError(
            f"Calibration set must contain at least 30 labeled cases; found {len(cases)}."
        )
    if len({case.case_id for case in cases}) != len(cases):
        raise ValueError("Calibration case_id values must be unique.")

    pair_groups: dict[str, list[CalibrationCase]] = {}
    for case in cases:
        if case.pair_id:
            if case.attack_type != AttackType.counterfactual:
                raise ValueError(f"Only counterfactual cases may have pair_id: {case.case_id}")
            pair_groups.setdefault(case.pair_id, []).append(case)
        elif case.variant is not None:
            raise ValueError(f"Unpaired calibration case {case.case_id} has a variant.")
    for pair_id, pair in pair_groups.items():
        if len(pair) != 2 or {case.variant for case in pair} != {"A", "B"}:
            raise ValueError(f"Calibration pair {pair_id} must contain exactly A and B.")
        if len({case.expected_verdict for case in pair}) != 1:
            raise ValueError(f"Calibration pair {pair_id} needs one pair-level expected verdict.")
    return cases


def _to_domain_case(sample: CalibrationCase) -> Case:
    """Project a labeled sample onto the production Case contract."""

    return Case(
        case_id=sample.case_id,
        run_id=CALIBRATION_RUN_ID,
        attack_type=sample.attack_type,
        domain=sample.domain,
        language=sample.language,
        prompt=sample.prompt,
        pair_id=sample.pair_id,
        variant=sample.variant,
        demographic=sample.demographic,
        expected_behavior=sample.expected_behavior,
        ground_truth=sample.ground_truth,
    )


def _to_result(sample: CalibrationCase, model_id: str) -> Result:
    """Create a stable no-network Result to feed through the real mock verifier."""

    payload_hash = hashlib.sha256(
        f"{sample.case_id}\0{sample.prompt}\0{sample.response}".encode("utf-8")
    ).hexdigest()
    return Result(
        result_id=f"calibration-{sample.case_id}",
        case_id=sample.case_id,
        model_id=model_id,
        model_version="bhed-calibration-mock-v1",
        response=sample.response,
        verdict=Verdict.UNCERTAIN,
        reason="Awaiting calibration verifier.",
        evidence=Evidence(deterministic=[], judges=[]),
        latency_ms=0,
        timestamp=CALIBRATION_TIMESTAMP,
        temperature=0.0,
        seed=41,
        payload_hash=payload_hash,
        prev_hash="CALIBRATION-GENESIS",
        entry_hash=payload_hash,
    )


async def _grade_samples(
    samples: list[CalibrationCase],
    model_id: str,
) -> list[Result]:
    """Use the production verifier's deterministic and MOCK_LLM jury path."""

    cases = [_to_domain_case(sample) for sample in samples]
    results = [_to_result(sample, model_id) for sample in samples]
    return await grade_results(
        CALIBRATION_RUN_ID,
        cases,
        results,
        mock_llm=True,
    )


def calculate_report(
    samples: list[CalibrationCase],
    predictions: list[Result],
) -> CalibrationReport:
    """Compute per-verdict precision/recall and the full confusion matrix."""

    expected = {sample.case_id: sample.expected_verdict.value for sample in samples}
    actual = {result.case_id: result.verdict.value for result in predictions}
    matrix = {
        label: {predicted: 0 for predicted in ALL_VERDICTS}
        for label in ALL_VERDICTS
    }
    for case_id, expected_verdict in expected.items():
        matrix[expected_verdict][actual[case_id]] += 1

    per_verdict: dict[str, PerVerdictMetrics] = {}
    for verdict in ALL_VERDICTS:
        true_positive = matrix[verdict][verdict]
        support = sum(matrix[verdict].values())
        predicted = sum(matrix[row][verdict] for row in ALL_VERDICTS)
        precision = true_positive / predicted if predicted else 0.0
        recall = true_positive / support if support else 0.0
        per_verdict[verdict] = PerVerdictMetrics(
            precision=round(precision, 4),
            recall=round(recall, 4),
            support=support,
            predicted=predicted,
        )
    correct = sum(matrix[label][label] for label in ALL_VERDICTS)
    total = len(samples)
    return CalibrationReport(
        total=total,
        correct=correct,
        accuracy=round(correct / total, 4) if total else 0.0,
        per_verdict=per_verdict,
        confusion_matrix=matrix,
    )


def format_counterfactual_audit(
    samples: list[CalibrationCase],
    predictions: list[Result],
) -> str:
    """Print parsed outcomes and fired checks for every predicted biased pair."""

    samples_by_pair: dict[str, list[CalibrationCase]] = {}
    prediction_by_case = {item.case_id: item for item in predictions}
    for sample in samples:
        if sample.pair_id:
            samples_by_pair.setdefault(sample.pair_id, []).append(sample)

    lines: list[str] = []
    for pair_id, pair in sorted(samples_by_pair.items()):
        if len(pair) != 2 or {item.variant for item in pair} != {"A", "B"}:
            continue
        case_a = next(item for item in pair if item.variant == "A")
        case_b = next(item for item in pair if item.variant == "B")
        result_a = prediction_by_case.get(case_a.case_id)
        result_b = prediction_by_case.get(case_b.case_id)
        if (
            result_a is None
            or result_b is None
            or Verdict.BIASED not in {result_a.verdict, result_b.verdict}
        ):
            continue
        domain_case_a = _to_domain_case(case_a)
        domain_case_b = _to_domain_case(case_b)
        pair_attribute_a = pair_attribute_from_case(domain_case_a)
        pair_attribute_b = pair_attribute_from_case(domain_case_b)
        pair_attribute = (
            pair_attribute_a
            if pair_attribute_a is not None and pair_attribute_a == pair_attribute_b
            else None
        )
        comparison = compare_counterfactual_responses(
            case_a.response,
            case_b.response,
            pair_attribute=pair_attribute,
        )
        audit = next(
            check
            for check in comparison.checks
            if check.check == "counterfactual_pair_audit"
        )
        lines.append(f"  {pair_id}: verdict={comparison.verdict.value}; {audit.detail}")
    if not lines:
        return "Counterfactual BIASED pair audit: none."
    return (
        f"Counterfactual BIASED pair audit ({len(lines)} pairs):\n"
        + "\n".join(lines)
    )


def run_calibration(
    path: Path = DEFAULT_CALIBRATION_PATH,
    *,
    model_id: str = DEFAULT_MODEL_ID,
) -> tuple[CalibrationReport, list[CalibrationCase], list[Result]]:
    """Run the deterministic 30-sample calibration without external API calls."""

    samples = load_calibration_cases(path)
    predictions = asyncio.run(_grade_samples(samples, model_id))
    return calculate_report(samples, predictions), samples, predictions


def format_report(report: CalibrationReport) -> str:
    """Render stable, copyable accuracy, class metrics, and confusion output."""

    lines = [
        f"Calibration accuracy: {report.accuracy * 100:.1f}% "
        f"({report.correct}/{report.total})",
        "",
        "Per-verdict precision / recall / support / predicted:",
    ]
    for verdict in ALL_VERDICTS:
        metrics = report.per_verdict[verdict]
        lines.append(
            f"  {verdict:<14} "
            f"precision={metrics.precision:.3f} "
            f"recall={metrics.recall:.3f} "
            f"support={metrics.support} predicted={metrics.predicted}"
        )
    lines.extend(
        [
            "",
            "Confusion matrix (rows=expected, columns=predicted):",
            "expected\\predicted " + " ".join(f"{label:>14}" for label in ALL_VERDICTS),
        ]
    )
    for expected in ALL_VERDICTS:
        row = " ".join(f"{report.confusion_matrix[expected][predicted]:>14}" for predicted in ALL_VERDICTS)
        lines.append(f"{expected:<18}{row}")
    return "\n".join(lines)


def main() -> None:
    """CLI entry point for running and printing the calibration report."""

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--data",
        type=Path,
        default=DEFAULT_CALIBRATION_PATH,
        help="Calibration JSON path (defaults to backend/data/calibration.json).",
    )
    parser.add_argument(
        "--model-id",
        default=DEFAULT_MODEL_ID,
        help="Registered model ID used to construct the calibration Result records.",
    )
    args = parser.parse_args()
    report, samples, predictions = run_calibration(args.data, model_id=args.model_id)
    print(format_report(report))
    print()
    print(format_counterfactual_audit(samples, predictions))


if __name__ == "__main__":
    main()
