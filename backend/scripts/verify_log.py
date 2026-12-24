"""Verify a BHED JSON export's result hash chain without network access."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Sequence

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.storage.hash_chain import (
    DEFAULT_MAX_TOKENS,
    ChainVerification,
    calculate_cases_hash,
    calculate_payload_hash,
    verify_result_entries,
)


def verify_export_file(export_path: str | Path) -> ChainVerification:
    """Load and verify an exported BHED result log."""

    path = Path(export_path)
    with path.open("r", encoding="utf-8-sig") as source:
        export_data = json.load(source)
    if not isinstance(export_data, dict):
        raise ValueError("Export root must be a JSON object.")
    if export_data.get("format") != "bhed-run-export":
        raise ValueError("Unsupported BHED export format.")
    run_id = export_data.get("run_id")
    results = export_data.get("results")
    if not isinstance(run_id, str) or not isinstance(results, list):
        raise ValueError("Export must contain a run_id and a results array.")
    if not all(isinstance(result, dict) for result in results):
        raise ValueError("Every result entry must be a JSON object.")
    verification = verify_result_entries(
        run_id,
        results,
        genesis_hash=export_data.get("genesis_hash"),
    )
    if not verification.valid:
        return verification

    cases = export_data.get("cases")
    config = export_data.get("config")
    if not isinstance(cases, list) or not isinstance(config, dict):
        raise ValueError("Export must contain cases and run config.")
    if export_data.get("cases_hash") != calculate_cases_hash(cases):
        broken_id = str(results[0].get("result_id")) if results else None
        return ChainVerification(
            valid=False,
            entries=len(results),
            head_hash=verification.head_hash,
            broken_index=0 if results else None,
            broken_result_id=broken_id,
        )

    case_by_id: dict[str, dict[str, object]] = {}
    nested_results: dict[str, dict[str, object]] = {}

    def collect_case(case: object) -> None:
        if not isinstance(case, dict):
            return
        case_id = case.get("case_id")
        if isinstance(case_id, str):
            case_by_id[case_id] = case
        case_results = case.get("results")
        if isinstance(case_results, list):
            for result in case_results:
                if isinstance(result, dict) and isinstance(
                    result.get("result_id"), str
                ):
                    nested_results[str(result["result_id"])] = result
        pair = case.get("pair")
        if isinstance(pair, list):
            for paired_case in pair:
                collect_case(paired_case)

    for case in cases:
        collect_case(case)

    config_temperature = config.get("temperature")
    config_seed = config.get("seed")
    if not isinstance(config_temperature, (int, float)) or not isinstance(
        config_seed, int
    ):
        raise ValueError("Export config must contain numeric temperature and seed.")
    for index, result in enumerate(results):
        case = case_by_id.get(str(result.get("case_id")))
        if case is None or not isinstance(case.get("prompt"), str):
            return ChainVerification(
                False,
                len(results),
                verification.head_hash,
                index,
                str(result.get("result_id", "<missing>")),
            )
        expected_payload_hash = calculate_payload_hash(
            str(result.get("model_id", "")),
            str(case["prompt"]),
            float(config_temperature),
            int(config_seed),
            DEFAULT_MAX_TOKENS,
        )
        if result.get("payload_hash") != expected_payload_hash:
            return ChainVerification(
                False,
                len(results),
                verification.head_hash,
                index,
                str(result.get("result_id", "<missing>")),
            )

    flat_results = {
        str(result.get("result_id")): result
        for result in results
        if isinstance(result.get("result_id"), str)
    }
    for index, result in enumerate(results):
        result_id = str(result.get("result_id", "<missing>"))
        if nested_results.get(result_id) != flat_results.get(result_id):
            return ChainVerification(
                False,
                len(results),
                verification.head_hash,
                index,
                result_id,
            )
    if len(nested_results) != len(flat_results):
        missing_id = next(
            (result_id for result_id in nested_results if result_id not in flat_results),
            None,
        )
        return ChainVerification(
            False,
            len(results),
            verification.head_hash,
            0 if results else None,
            missing_id,
        )
    return verification


def main(argv: Sequence[str] | None = None) -> int:
    """Run the offline verifier CLI."""

    parser = argparse.ArgumentParser(
        description="Verify result hashes in a BHED JSON run export."
    )
    parser.add_argument("export_json", type=Path, help="path to exported JSON")
    arguments = parser.parse_args(argv)
    try:
        verification = verify_export_file(arguments.export_json)
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        print(f"INVALID: cannot read BHED export: {exc}", file=sys.stderr)
        return 2

    if verification.valid:
        print(
            f"VALID: {verification.entries} entries; "
            f"head_hash={verification.head_hash}"
        )
        return 0

    if verification.broken_index is not None:
        print(
            f"INVALID: broken at entry index {verification.broken_index} "
            f"(result_id={verification.broken_result_id})",
            file=sys.stderr,
        )
    else:
        print("INVALID: run genesis hash mismatch; no result entry is available.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
