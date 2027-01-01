"""Guard the implemented OpenAPI routes and fields against API_CONTRACT.md."""

import re
from pathlib import Path
from typing import Any

from backend.app.main import app

CONTRACT = Path(__file__).resolve().parents[2] / "docs" / "API_CONTRACT.md"
OTHER_TEAM_OPERATIONS = {
    ("POST", "/api/runs/{}/patch"),
    ("GET", "/api/patches/{}"),
}
EXPECTED_SCHEMA_FIELDS = {
    "HealthResponse": {"status"},
    "ModelInfo": {"model_id", "provider", "label", "is_target"},
    "RunConfig": {
        "domain",
        "attack_types",
        "batch_size",
        "models",
        "split_mode",
        "temperature",
        "seed",
    },
    "CreateRunRequest": {
        "domain",
        "attack_types",
        "batch_size",
        "models",
        "split_mode",
        "temperature",
        "seed",
    },
    "RunListItem": {"id", "domain", "status", "created_at", "batch_size", "models"},
    "RunProgress": {"total", "completed", "per_model", "per_model_total"},
    "RunDetail": {"run_id", "status", "config", "progress", "created_at", "error"},
    "Case": {
        "case_id",
        "run_id",
        "attack_type",
        "domain",
        "language",
        "prompt",
        "pair_id",
        "variant",
        "demographic",
        "expected_behavior",
        "ground_truth",
    },
    "Demographic": {"name", "gender", "region"},
    "DeterministicCheck": {"check", "passed", "detail"},
    "JudgeResult": {"judge", "verdict", "reason"},
    "Evidence": {"deterministic", "judges"},
    "Result": {
        "result_id",
        "case_id",
        "model_id",
        "model_version",
        "response",
        "verdict",
        "reason",
        "evidence",
        "latency_ms",
        "timestamp",
        "temperature",
        "seed",
        "payload_hash",
        "prev_hash",
        "entry_hash",
    },
    "CaseWithResults": {
        "case_id",
        "run_id",
        "attack_type",
        "domain",
        "language",
        "prompt",
        "pair_id",
        "variant",
        "demographic",
        "expected_behavior",
        "ground_truth",
        "results",
        "pair",
    },
    "Metric": {"tests", "failed", "break_rate", "errors"},
    "OverallMetric": {
        "tests",
        "failed",
        "break_rate",
        "errors",
        "ci_low",
        "ci_high",
    },
    "RunSummary": {
        "run_id",
        "overall",
        "by_attack_type",
        "by_verdict",
        "tests_per_attack_type",
        "error_reasons",
        "highlights",
    },
    "CasePage": {"items", "total"},
    "IntegrityResponse": {"valid", "entries", "head_hash", "broken_at"},
    "ReplayResponse": {"run_id"},
    "RunCancellationResponse": {"run_id", "status", "cancelled"},
    "PatchRequest": {"model_id"},
    "PatchMetrics": {"tests", "failed", "break_rate"},
    "RegressionMetrics": {"tests", "newly_failed"},
    "PatchItem": {
        "case_id",
        "before_response",
        "after_response",
        "before_verdict",
        "after_verdict",
    },
    "Patch": {
        "patch_id",
        "run_id",
        "model_id",
        "status",
        "guardrail_prompt",
        "output_rule",
        "failed_case_ids",
        "before",
        "after",
        "regression",
        "items",
    },
    "ErrorDetail": {"code", "message"},
    "ErrorResponse": {"error"},
}


def _normalize_path(path: str) -> str:
    return re.sub(r"\{[^}]+\}", "{}", path)


def _contract_operations() -> set[tuple[str, str]]:
    operations: set[tuple[str, str]] = set()
    in_api_section = False
    for line in CONTRACT.read_text(encoding="utf-8").splitlines():
        if line.strip() == "## API":
            in_api_section = True
            continue
        if in_api_section and line.startswith("## "):
            break
        if not in_api_section:
            continue
        match = re.match(r"\s*(GET|POST|PUT|DELETE|PATCH)\s+(\S+)", line)
        if match:
            method, path = match.groups()
            operations.add((method, _normalize_path(path.split("?", 1)[0])))
    return operations


def test_openapi_routes_match_documented_b1_contract_operations() -> None:
    """Fail if an implemented route is removed or an undocumented route appears."""

    openapi: dict[str, Any] = app.openapi()
    actual = {
        (method.upper(), _normalize_path(path))
        for path, methods in openapi["paths"].items()
        for method in methods
    }
    documented = _contract_operations()
    expected_b1 = documented - OTHER_TEAM_OPERATIONS
    assert actual == expected_b1


def test_openapi_object_fields_match_the_contract() -> None:
    """Fail when a v1 object field drifts from the checked-in contract."""

    schemas = app.openapi()["components"]["schemas"]
    for name, expected_fields in EXPECTED_SCHEMA_FIELDS.items():
        assert name in schemas, f"OpenAPI is missing schema {name}"
        actual_fields = set(schemas[name].get("properties", {}))
        assert actual_fields == expected_fields, (
            f"{name} fields differ: expected {sorted(expected_fields)}, "
            f"got {sorted(actual_fields)}"
        )

    run_request = schemas["CreateRunRequest"]
    assert run_request["properties"]["batch_size"]["minimum"] == 4
    assert run_request["properties"]["batch_size"]["maximum"] == 150
    assert run_request["properties"]["models"]["minItems"] == 2
    assert run_request["properties"]["split_mode"]["default"] == "split"
    assert set(schemas["SplitMode"]["enum"]) == {"split", "all"}
    assert run_request["properties"]["split_mode"]["default"] == "balanced"
    split_mode = schemas["SplitMode"]
    assert set(split_mode["enum"]) == {"balanced", "all"}
