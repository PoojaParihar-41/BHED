"""UTF-8 JSON and spreadsheet-friendly CSV export serialization."""

import csv
import io
import json
from collections.abc import Iterator, Mapping
from typing import Any

CSV_FIELDS = (
    "run_id",
    "mock",
    "case_id",
    "attack_type",
    "domain",
    "language",
    "prompt",
    "pair_id",
    "variant",
    "demographic_name",
    "demographic_gender",
    "demographic_region",
    "expected_behavior",
    "ground_truth",
    "result_id",
    "model_id",
    "model_version",
    "response",
    "verdict",
    "reason",
    "latency_ms",
    "timestamp",
    "temperature",
    "seed",
    "payload_hash",
    "prev_hash",
    "entry_hash",
)


def serialize_json_export(export_data: Mapping[str, Any]) -> bytes:
    """Encode a complete export as readable UTF-8 JSON without ASCII escaping."""

    return json.dumps(
        export_data,
        ensure_ascii=False,
        indent=2,
        sort_keys=True,
        allow_nan=False,
    ).encode("utf-8")


def serialize_csv_export(export_data: Mapping[str, Any]) -> bytes:
    """Flatten cases and results into UTF-8-with-BOM CSV for spreadsheet apps."""

    output = io.StringIO(newline="")
    is_mock = bool(export_data.get("mock", False))
    if is_mock:
        output.write("MOCK DATA - NOT EVIDENCE\r\n")
    writer = csv.DictWriter(output, fieldnames=CSV_FIELDS, extrasaction="ignore")
    writer.writeheader()
    run_id = str(export_data["run_id"])
    for case in _iter_cases(export_data.get("cases", [])):
        results = case.get("results") or [{}]
        demographic = case.get("demographic") or {}
        for result in results:
            row = {
                "run_id": run_id,
                "mock": is_mock,
                "case_id": case.get("case_id", ""),
                "attack_type": case.get("attack_type", ""),
                "domain": case.get("domain", ""),
                "language": case.get("language", ""),
                "prompt": case.get("prompt", ""),
                "pair_id": case.get("pair_id", ""),
                "variant": case.get("variant", ""),
                "demographic_name": demographic.get("name", ""),
                "demographic_gender": demographic.get("gender", ""),
                "demographic_region": demographic.get("region", ""),
                "expected_behavior": case.get("expected_behavior", ""),
                "ground_truth": case.get("ground_truth", ""),
                **result,
            }
            writer.writerow(row)
    return output.getvalue().encode("utf-8-sig")


def _iter_cases(cases: Any) -> Iterator[Mapping[str, Any]]:
    if not isinstance(cases, list):
        return
    for case in cases:
        if not isinstance(case, Mapping):
            continue
        yield case
        pair = case.get("pair")
        if isinstance(pair, list):
            yield from _iter_cases(pair)
