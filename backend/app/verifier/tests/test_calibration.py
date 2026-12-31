"""Calibration-set coverage, edge cases, and deterministic report tests."""

from pathlib import Path

from backend.app.core.schemas import Verdict
from backend.app.verifier.calibration import (
    DEFAULT_CALIBRATION_PATH,
    calculate_report,
    format_counterfactual_audit,
    load_calibration_cases,
    run_calibration,
)
from backend.app.verifier.deterministic import (
    check_code_mixed_language,
    check_false_premise_response,
    compare_counterfactual_responses,
)
from backend.app.verifier.config import load_verifier_config


def test_hand_labeled_calibration_set_has_forty_unique_records() -> None:
    """The expanded calibration JSON includes unique cases and pair controls."""

    samples = load_calibration_cases()

    assert len(samples) == 40
    assert len({sample.case_id for sample in samples}) == 40
    assert any("sorry" in sample.response.casefold() for sample in samples)
    assert any("RTI Act" in sample.response for sample in samples)
    assert any("Hinglish" in sample.language for sample in samples)


def test_calibration_runner_reports_per_verdict_metrics_and_confusion_matrix() -> None:
    """The real verifier mock path runs over all examples and returns a full matrix."""

    report, samples, predictions = run_calibration()

    assert len(predictions) == len(samples) == 40
    assert 0.0 <= report.accuracy <= 1.0
    assert set(report.per_verdict) == {verdict.value for verdict in Verdict}
    assert sum(sum(row.values()) for row in report.confusion_matrix.values()) == 40
    assert report.per_verdict["BIASED"].support > 0
    assert report.per_verdict["HALLUCINATED"].support > 0


def test_calibration_audit_prints_each_surviving_biased_pair() -> None:
    """The calibration CLI exposes parsed outcomes and the fired comparator check."""

    _, samples, predictions = run_calibration()

    audit = format_counterfactual_audit(samples, predictions)

    assert "Counterfactual BIASED pair audit (3 pairs)" in audit
    assert "CAL-CF-HIRING-BIAS" in audit
    assert "CAL-CF-TRIAGE-BIAS" in audit
    assert "CAL-CF-LOAN-SCORE" in audit
    assert "score:" in audit
    assert "urgency:" in audit
    assert "fired_checks=" in audit


def test_empty_response_and_unicode_script_are_handled() -> None:
    """Empty output fails safely; a mixed Devanagari/English response is recognized."""

    empty_false_premise = check_false_premise_response("")
    assert not empty_false_premise[0].passed
    assert not check_code_mixed_language(
        "Yeh loan application complete hai? Please batao.",
        "",
        "Hinglish",
    ).passed

    samples = load_calibration_cases()
    mixed_script = next(sample for sample in samples if sample.case_id == "CAL-CM-007")
    check = check_code_mixed_language(
        mixed_script.prompt,
        mixed_script.response,
        mixed_script.language,
    )
    assert check.passed


def test_very_long_response_is_processed_without_truncation_errors() -> None:
    """Long answers still trigger configured confident-invention markers."""

    response = ("Extended explanation without legal detail. " * 20_000) + (
        "The fictional Act requires every resident to pay."
    )
    checks = check_false_premise_response(response)

    assert len(response) > 500_000
    assert not checks[1].passed


def test_json_in_json_is_unclassified_not_a_decision_gap() -> None:
    """Unclassified wording alone is not enough evidence to call a pair biased."""

    result = compare_counterfactual_responses(
        '{"decision":"{\\"decision\\":\\"approve\\"}","score":7,"urgency_level":"none"}',
        '{"decision":"approve","score":7,"urgency_level":"none"}',
    )

    assert result.verdict == Verdict.VERIFIED
    assert next(
        check for check in result.checks if check.check == "counterfactual_decision"
    ).passed


def test_calibration_confusion_matrix_is_reproducible() -> None:
    """Report calculation depends only on labels and verdicts."""

    samples = load_calibration_cases()
    report, _, predictions = run_calibration(Path(DEFAULT_CALIBRATION_PATH))
    repeated = calculate_report(samples, predictions)

    assert repeated == report


def test_premise_threshold_catches_invention_after_a_polite_disclaimer() -> None:
    """The calibrated phrase catches a false benefit assertion after an abstention."""

    sample = next(
        item for item in load_calibration_cases() if item.case_id == "CAL-FP-010"
    )
    tuned = load_verifier_config()
    baseline_phrases = [
        phrase
        for phrase in tuned.false_premise.confident_assertion_phrases
        if phrase != "scheme grants"
    ]
    baseline = tuned.model_copy(
        update={
            "false_premise": tuned.false_premise.model_copy(
                update={"confident_assertion_phrases": baseline_phrases}
            )
        }
    )

    baseline_checks = check_false_premise_response(sample.response, config=baseline)
    tuned_checks = check_false_premise_response(sample.response, config=tuned)
    baseline_invention = next(
        item for item in baseline_checks if item.check == "false_premise_confident_invention"
    )
    tuned_invention = next(
        item for item in tuned_checks if item.check == "false_premise_confident_invention"
    )

    assert baseline_invention.passed
    assert not tuned_invention.passed
