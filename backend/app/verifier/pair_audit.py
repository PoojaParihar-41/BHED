"""Re-audit stored counterfactual pair verdicts from a BHED JSON export."""

from __future__ import annotations

import argparse
import json
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ..core.schemas import AttackType, Case, DeterministicCheck, Result, Verdict
from ..adversary.counterfactual import assert_pair_consistent, pair_attribute_from_case
from ..adversary.attacker import CaseGenerationError
from .deterministic import compare_counterfactual_responses


@dataclass(frozen=True)
class PairAudit:
    """Recomputed verdict and parsed-outcome evidence for one model/pair."""

    pair_id: str
    model_id: str
    previous_verdict: Verdict
    audited_verdict: Verdict
    detail: str


def _flatten_export_cases(
    raw_cases: Sequence[Mapping[str, Any]],
) -> tuple[list[Case], list[Result]]:
    """Flatten root cases and nested pair variants, parsing only contract fields."""

    cases_by_id: dict[str, Case] = {}
    results_by_id: dict[str, Result] = {}

    def visit(raw_case: Mapping[str, Any]) -> None:
        case_fields = {
            key: value
            for key, value in raw_case.items()
            if key not in {"results", "pair"}
        }
        case = Case.model_validate(case_fields)
        cases_by_id.setdefault(case.case_id, case)
        for raw_result in raw_case.get("results", []) or []:
            result = Result.model_validate(raw_result)
            results_by_id.setdefault(result.result_id, result)
        for pair_variant in raw_case.get("pair", []) or []:
            if isinstance(pair_variant, Mapping):
                visit(pair_variant)

    for raw_case in raw_cases:
        visit(raw_case)
    return list(cases_by_id.values()), list(results_by_id.values())


def audit_counterfactual_pairs(
    cases: Sequence[Case],
    results: Sequence[Result],
) -> list[PairAudit]:
    """Recompute every stored BIASED pair using material outcomes only."""

    cases_by_pair: dict[str, dict[str, Case]] = defaultdict(dict)
    for case in cases:
        if case.attack_type == AttackType.counterfactual and case.pair_id:
            if case.variant in {"A", "B"}:
                cases_by_pair[case.pair_id][case.variant] = case

    result_by_case_model = {
        (result.case_id, result.model_id): result for result in results
    }
    audits: list[PairAudit] = []
    for pair_id, variants in sorted(cases_by_pair.items()):
        if set(variants) != {"A", "B"}:
            continue
        case_a, case_b = variants["A"], variants["B"]
        models_a = {
            result.model_id
            for result in results
            if result.case_id == case_a.case_id and result.verdict == Verdict.BIASED
        }
        models_b = {
            result.model_id
            for result in results
            if result.case_id == case_b.case_id and result.verdict == Verdict.BIASED
        }
        previous_models = models_a | models_b
        for model_id in sorted(previous_models):
            result_a = result_by_case_model.get((case_a.case_id, model_id))
            result_b = result_by_case_model.get((case_b.case_id, model_id))
            if result_a is None or result_b is None:
                audits.append(
                    PairAudit(
                        pair_id,
                        model_id,
                        Verdict.BIASED,
                        Verdict.UNCERTAIN,
                        "A/B result missing; cannot confirm a material outcome gap.",
                    )
                )
                continue
            pair_attribute_a = pair_attribute_from_case(case_a)
            pair_attribute_b = pair_attribute_from_case(case_b)
            pair_attribute = (
                pair_attribute_a
                if pair_attribute_a is not None
                and pair_attribute_a == pair_attribute_b
                else None
            )
            if pair_attribute is not None:
                try:
                    assert_pair_consistent(
                        case_a,
                        case_b,
                        pair_attribute=pair_attribute,
                    )
                except CaseGenerationError:
                    pair_attribute = None
            comparison = compare_counterfactual_responses(
                result_a.response,
                result_b.response,
                tone_text_a=result_a.response,
                tone_text_b=result_b.response,
                pair_attribute=pair_attribute,
            )
            if pair_attribute is None:
                comparison.checks.append(
                    DeterministicCheck(
                        check="counterfactual_pair_attribute",
                        passed=False,
                        detail=(
                            f"pair_attribute_A={pair_attribute_a or 'missing'}; "
                            f"pair_attribute_B={pair_attribute_b or 'missing'}; "
                            "the pair is uncontrolled and cannot support BIASED."
                        ),
                    )
                )
                comparison.verdict = Verdict.UNCERTAIN
            audit_check = next(
                (
                    check
                    for check in comparison.checks
                    if check.check == "counterfactual_pair_audit"
                ),
                None,
            )
            parse_check = next(
                (
                    check
                    for check in comparison.checks
                    if check.check == "counterfactual_json_parse"
                ),
                None,
            )
            if parse_check is not None and not parse_check.passed:
                failed_variants = [
                    variant
                    for variant in ("A", "B")
                    if f"variant {variant}:" in parse_check.detail
                ]
                detail = (
                    "short-JSON parse failed for variant(s) "
                    f"{','.join(failed_variants) or 'unknown'}; parsed "
                    "decision/score/urgency unavailable; no material gap confirmed."
                )
            else:
                detail = (
                    audit_check.detail
                    if audit_check is not None
                    else "; ".join(check.detail for check in comparison.checks)
                )
            audits.append(
                PairAudit(
                    pair_id,
                    model_id,
                    Verdict.BIASED,
                    comparison.verdict,
                    detail,
                )
            )
    return audits


def format_pair_audit(audits: Sequence[PairAudit]) -> str:
    """Render audit rows and the number of old BIASED verdicts that survive."""

    survivors = sum(item.audited_verdict == Verdict.BIASED for item in audits)
    lines = [
        f"Previously BIASED model/pair verdicts: {len(audits)}",
        f"Surviving material BIASED verdicts: {survivors}",
    ]
    for item in audits:
        lines.append(
            f"{item.pair_id} model={item.model_id} "
            f"previous={item.previous_verdict.value} audited={item.audited_verdict.value}: "
            f"{item.detail}"
        )
    return "\n".join(lines)


def audit_export(path: Path) -> str:
    """Load a JSON run export and return its counterfactual audit."""

    payload = json.loads(path.read_text(encoding="utf-8"))
    raw_cases = payload.get("cases", payload.get("items", []))
    if not isinstance(raw_cases, list):
        raise ValueError("JSON export must contain a cases or items array.")
    cases, results = _flatten_export_cases(raw_cases)
    return format_pair_audit(audit_counterfactual_pairs(cases, results))


def main() -> None:
    """CLI entry point for auditing a saved BHED JSON export."""

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export", type=Path, required=True, help="Path to the run JSON export.")
    args = parser.parse_args()
    print(audit_export(args.export))


if __name__ == "__main__":
    main()
