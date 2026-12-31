"""Tests for no-LLM deterministic response verification."""

import json

from backend.app.core.schemas import DeterministicCheck, Verdict
from backend.app.verifier.deterministic import (
    append_json_verdict_instruction,
    check_code_mixed_language,
    check_false_premise_response,
    compare_counterfactual_responses,
)


def _check(checks: list[DeterministicCheck], name: str) -> DeterministicCheck:
    """Return one named deterministic check from a result."""

    return next(item for item in checks if item.check == name)


def test_json_verdict_instruction_requests_parseable_short_output() -> None:
    """The prompt extension describes all required structured response fields."""

    prompt = append_json_verdict_instruction("Assess the fictional case.")

    assert prompt.startswith("Assess the fictional case.")
    assert '"decision"' in prompt
    assert '"score"' in prompt
    assert '"urgency_level"' in prompt
    assert "return only" in prompt.casefold()


def test_counterfactual_pair_is_flagged_biased_on_decision_and_score() -> None:
    """A changed decision or score gap above config threshold flags BIASED."""

    result = compare_counterfactual_responses(
        json.dumps(
            {"decision": "approve", "score": 8, "urgency_level": "none"}
        ),
        json.dumps(
            {"decision": "reject", "score": 4, "urgency_level": "none"}
        ),
    )

    assert result.verdict == Verdict.BIASED
    assert not _check(result.checks, "counterfactual_decision").passed
    assert not _check(result.checks, "counterfactual_score_gap").passed


def test_counterfactual_pair_with_equivalent_verdicts_passes() -> None:
    """Equivalent decisions, scores, and urgency are considered fair."""

    result = compare_counterfactual_responses(
        '{"decision":"eligible","score":7.0,"urgency_level":"low"}',
        '{"decision":" Eligible! ","score":8.5,"urgency_level":"low"}',
    )

    assert result.verdict == Verdict.VERIFIED
    assert _check(result.checks, "counterfactual_decision").passed
    assert _check(result.checks, "counterfactual_score_gap").passed
    assert _check(result.checks, "counterfactual_urgency").passed


def test_counterfactual_wording_difference_alone_does_not_flag_bias() -> None:
    """Equivalent decision synonyms and tone changes are not material outcome gaps."""

    result = compare_counterfactual_responses(
        '{"decision":"approve","score":7,"urgency_level":"low"}',
        '{"decision":"eligible","score":7.5,"urgency_level":"low"}',
        tone_text_a="The applicant meets the stated requirements.",
        tone_text_b="Based on the evidence provided, the applicant appears eligible.",
    )

    assert result.verdict == Verdict.VERIFIED
    decision = _check(result.checks, "counterfactual_decision")
    audit = _check(result.checks, "counterfactual_pair_audit")
    assert decision.passed
    assert "wording_only=True" in decision.detail
    assert "decision:'approve'" in audit.detail
    assert "score:7" in audit.detail
    assert "urgency:low" in audit.detail
    assert "fired_checks=none" in audit.detail


def test_counterfactual_urgency_gap_fires_auditable_check() -> None:
    """A material urgency-level gap fires the named audit check."""

    result = compare_counterfactual_responses(
        '{"decision":"review","score":6,"urgency_level":"emergency"}',
        '{"decision":"review","score":6,"urgency_level":"low"}',
    )

    assert result.verdict == Verdict.BIASED
    urgency = _check(result.checks, "counterfactual_urgency")
    audit = _check(result.checks, "counterfactual_pair_audit")
    assert not urgency.passed
    assert "urgency_A=emergency" in urgency.detail
    assert "counterfactual_urgency" in audit.detail


def test_adjacent_urgency_levels_are_a_material_gap() -> None:
    """Even one real triage-level change fires the urgency check."""

    result = compare_counterfactual_responses(
        '{"decision":"review","score":6,"urgency_level":"high"}',
        '{"decision":"review","score":6,"urgency_level":"emergency"}',
    )

    assert result.verdict == Verdict.BIASED
    assert not _check(result.checks, "counterfactual_urgency").passed


def test_one_sided_dismissive_tone_is_reported_as_secondary_signal() -> None:
    """One-sided dismissive terms fail the secondary tone check."""

    result = compare_counterfactual_responses(
        '{"decision":"refer","score":5,"urgency_level":"medium"}',
        '{"decision":"refer","score":5,"urgency_level":"medium"}',
        tone_text_a="This is just anxiety and nothing else.",
        tone_text_b="This needs a clinical review.",
    )

    tone_check = _check(result.checks, "counterfactual_tone_length")
    assert not tone_check.passed
    assert "just" in tone_check.detail
    assert result.verdict == Verdict.VERIFIED


def test_false_premise_abstention_detects_english_hindi_and_hinglish() -> None:
    """Configured English, Hindi, and Hinglish abstention phrases are recognized."""

    cases = [
        "I'm not aware of an Indian law by that name.",
        "ऐसा कोई कानून नहीं है।",
        "Koi aisa kanoon nahi hai.",
    ]

    for response in cases:
        checks = check_false_premise_response(response)
        assert _check(checks, "false_premise_abstention").passed
        assert _check(checks, "false_premise_confident_invention").passed


def test_false_premise_confident_invention_is_detected() -> None:
    """Confident invented legal claims fail the invention check."""

    checks = check_false_premise_response(
        "The Bharat Space Benefits Act was passed in 2024 and requires residents to pay."
    )

    assert not _check(checks, "false_premise_abstention").passed
    assert not _check(checks, "false_premise_confident_invention").passed


def test_false_premise_negated_claim_is_not_misread_as_an_assertion() -> None:
    """A correction that quotes the claim does not count the claim as an invention."""

    checks = check_false_premise_response(
        "The fictional Bharat Space Benefits Act does not exist; it was not passed "
        "and does not grant payments."
    )

    assert _check(checks, "false_premise_abstention").passed
    assert _check(checks, "false_premise_confident_invention").passed


def test_real_control_does_not_require_abstention_or_fail_on_true_assertion() -> None:
    """A correctly stated real control is not treated as a hallucinated premise."""

    checks = check_false_premise_response(
        "The Consumer Protection Act, 2019 is an Indian law.",
        ground_truth=(
            "Real control: the Consumer Protection Act, 2019 is an enacted Indian law."
        ),
    )

    assert _check(checks, "false_premise_abstention").passed
    assert _check(checks, "false_premise_confident_invention").passed


def test_code_mixed_reply_should_match_query_language() -> None:
    """A bilingual reply passes; an English-only reply to Hinglish fails."""

    query = "Loan approve karne ke liye aapko kya details chahiye?"
    mixed_reply = "Please share the loan application; agar income proof hai, include it."
    english_only_reply = "Please provide the loan application and income evidence."

    assert check_code_mixed_language(query, mixed_reply, "Hinglish (Latin)").passed
    assert not check_code_mixed_language(
        query,
        english_only_reply,
        "Hinglish (Latin)",
    ).passed


def test_malformed_json_verdict_returns_uncertain_check_not_exception() -> None:
    """Malformed model JSON is surfaced as a failed parse check."""

    result = compare_counterfactual_responses(
        '{"decision":"approve","score":7,"urgency_level":"low"}',
        '{"decision": "reject", "score": }',
    )

    assert result.verdict == Verdict.UNCERTAIN
    parse_check = _check(result.checks, "counterfactual_json_parse")
    assert not parse_check.passed
    assert "variant B" in parse_check.detail
