"""API and background-run integration tests using temporary SQLite databases."""

import asyncio
import json
import logging
import subprocess
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app.core.config import Settings
from backend.app.core.schemas import (
    Case,
    CreateRunRequest,
    Evidence,
    Result,
    RunConfig,
    RunStatus,
    Verdict,
)
from backend.app.core.progress import assign_test_units, assigned_models_by_case
from backend.app.core.summary import build_run_summary
from backend.app.arena.coordinator import RunCoordinator
from backend.app.arena.runner import run_arena
from backend.app.gateway.errors import ProviderError
from backend.app.gateway.provider import ChatMessage, ChatResponse, Provider
from backend.app.gateway.registry import ModelDefinition, ModelRegistry
from backend.app.gateway.service import ProviderGateway
from backend.app.main import create_app
from backend.app.storage.exports import serialize_csv_export
from backend.app.storage.repository import SQLiteRepository

MOCK_MODEL_ID = "groq/qwen3.8-27b"
SECOND_MOCK_MODEL_ID = "gemini-3.5-flash-lite"
VERIFY_SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "verify_log.py"


def make_settings(db_path: Path, *, mock_llm: bool = True) -> Settings:
    """Build isolated settings for a test run."""

    return Settings(
        _env_file=None,
        db_path=str(db_path),
        mock_llm=mock_llm,
        max_concurrency=4,
        provider_max_concurrency=2,
        max_provider_retries=0,
    )


def mock_registry() -> ModelRegistry:
    """Use the default public model catalog for a mock run."""

    return ModelRegistry.from_settings(
        Settings(_env_file=None, mock_llm=True)
    )


def test_mock_mode_is_reported_and_warned_at_startup(
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Mock mode is visible in health and cannot start silently."""

    settings = make_settings(tmp_path / "mock-warning.sqlite3", mock_llm=True)
    app = create_app(
        SQLiteRepository(settings.db_path),
        ProviderGateway(mock_registry(), {}, mock_llm=True, max_retries=0),
        settings,
    )
    with caplog.at_level(logging.WARNING, logger="backend.app.main"):
        with TestClient(app) as client:
            health = client.get("/api/health")

    assert health.status_code == 200
    assert health.json() == {"status": "ok", "mock_llm": True}
    assert "MOCK_LLM=true" in caplog.text
    assert "MOCK DATA - NOT EVIDENCE" in caplog.text


def test_run_config_uses_server_mock_mode_not_client_value(
    tmp_path: Path,
) -> None:
    """The stored run mode comes from runtime settings, not request input."""

    settings = make_settings(tmp_path / "real-mode.sqlite3", mock_llm=False)
    repository = SQLiteRepository(settings.db_path)
    gateway = ProviderGateway(
        mock_registry(),
        {},
        mock_llm=False,
        max_retries=0,
    )

    def no_cases(
        config: RunConfig,
        *,
        run_id: str,
        mock_llm: bool,
    ) -> list[Case]:
        del config, run_id, mock_llm
        return []

    coordinator = RunCoordinator(
        repository,
        gateway,
        settings,
        case_generator=no_cases,
    )
    config = RunConfig(
        domain="general",
        attack_types=["false_premise"],
        batch_size=4,
        models=[MOCK_MODEL_ID, SECOND_MOCK_MODEL_ID],
        split_mode="split",
        temperature=0.0,
        seed=41,
        mock=True,
    )

    async def scenario() -> None:
        await asyncio.to_thread(repository.initialize)
        run_id = await coordinator.submit(config)
        run = await asyncio.to_thread(repository.get_run, run_id)
        assert run is not None
        assert run.config.mock is False
        await coordinator.wait_for_tasks()
        await gateway.aclose()

    asyncio.run(scenario())


def run_config(
    model_ids: list[str] | None = None,
) -> dict[str, object]:
    """Return a minimum-size request with one logical test per case."""

    return {
        "domain": "healthcare",
        "attack_types": ["false_premise"],
        "batch_size": 4,
        "models": model_ids or [MOCK_MODEL_ID, SECOND_MOCK_MODEL_ID],
        "temperature": 0.2,
        "seed": 41,
    }


def wait_until_done(client: TestClient, run_id: str) -> dict[str, object]:
    """Poll run state until it reaches a terminal status."""

    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        response = client.get(f"/api/runs/{run_id}")
        assert response.status_code == 200
        run = response.json()
        assert run["progress"]["completed"] <= run["progress"]["total"]
        assert all(
            completed <= run["progress"]["per_model_total"][model_id]
            for model_id, completed in run["progress"]["per_model"].items()
        )
        if run["status"] in {"done", "failed"}:
            return run
        time.sleep(0.01)
    raise AssertionError("Run did not finish within 10 seconds.")


def test_mock_run_completes_persists_cases_and_progress(tmp_path: Path) -> None:
    """The create endpoint completes generation, arena, grading, and storage."""

    settings = make_settings(tmp_path / "run.sqlite3")
    registry = mock_registry()
    gateway = ProviderGateway(
        registry,
        providers={},
        mock_llm=True,
        max_retries=0,
        max_concurrency=4,
        provider_max_concurrency=2,
    )
    app = create_app(
        SQLiteRepository(settings.db_path),
        gateway,
        settings,
    )

    with TestClient(app) as client:
        request = run_config()
        request["mock"] = False  # the server's runtime mode must be authoritative
        created = client.post("/api/runs", json=request)
        assert created.status_code == 202
        run_id = created.json()["run_id"]
        live_summary = client.get(f"/api/runs/{run_id}/summary")
        assert live_summary.status_code == 200
        assert live_summary.json()["mock"] is True
        assert MOCK_MODEL_ID in live_summary.json()["overall"]

        run = wait_until_done(client, run_id)
        assert run["status"] == "done"
        assert run["config"]["split_mode"] == "split"
        assert run["config"]["mock"] is True
        assert run["error"] is None
        assert run["progress"] == {
            "total": 4,
            "completed": 4,
            "per_model": {MOCK_MODEL_ID: 2, SECOND_MOCK_MODEL_ID: 2},
            "per_model_total": {MOCK_MODEL_ID: 2, SECOND_MOCK_MODEL_ID: 2},
        }
        completed_summary = client.get(f"/api/runs/{run_id}/summary").json()
        assert completed_summary["overall"][MOCK_MODEL_ID]["tests"] == 2
        assert completed_summary["overall"][MOCK_MODEL_ID]["errors"] == 0
        assert "ci_low" in completed_summary["overall"][MOCK_MODEL_ID]
        assert "ci_high" in completed_summary["overall"][MOCK_MODEL_ID]

        listed = client.get("/api/runs")
        assert listed.status_code == 200
        assert listed.json()[0]["id"] == run_id

        case_page = client.get(
            f"/api/runs/{run_id}/cases",
            params={
                "model": MOCK_MODEL_ID,
                "attack_type": "false_premise",
                "page": 1,
                "page_size": 1,
            },
        )
        assert case_page.status_code == 200
        page = case_page.json()
        assert page["total"] == 2
        assert len(page["items"]) == 1
        root_case = page["items"][0]
        assert root_case["variant"] is None
        assert root_case["pair"] is None
        all_results = root_case["results"]
        assert len(all_results) == 1
        assert all(result["timestamp"].endswith("Z") for result in all_results)
        assert all(result["temperature"] == 0.2 for result in all_results)
        assert all(result["seed"] == 41 for result in all_results)
        assert all(result["payload_hash"] for result in all_results)
        assert all(result["entry_hash"] for result in all_results)


        by_verdict = client.get(
            f"/api/runs/{run_id}/cases",
            params={"verdict": root_case["results"][0]["verdict"]},
        )
        assert by_verdict.status_code == 200
        assert by_verdict.json()["total"] == 4

        case_id = root_case["case_id"]
        detail = client.get(f"/api/runs/{run_id}/cases/{case_id}")
        assert detail.status_code == 200
        assert detail.json()["pair"] is None

        integrity = client.get(f"/api/runs/{run_id}/integrity")
        assert integrity.status_code == 200
        assert integrity.json()["valid"] is True
        assert integrity.json()["entries"] == 4

        exported = client.get(f"/api/runs/{run_id}/export?format=json")
        assert exported.status_code == 200
        export_path = tmp_path / "run-export.json"
        export_path.write_bytes(exported.content)
        valid_log = subprocess.run(
            [sys.executable, str(VERIFY_SCRIPT), str(export_path)],
            capture_output=True,
            text=True,
            check=False,
        )
        assert valid_log.returncode == 0, valid_log.stderr
        export_data = json.loads(exported.content)
        assert export_data["mock"] is True
        assert export_data["config"]["mock"] is True
        assert export_data["seed"] == 41
        assert export_data["results"][0]["prev_hash"] == export_data["genesis_hash"]
        assert "How to reproduce" in export_data["reproduction"]

        original_response = export_data["results"][0]["response"]
        assert original_response and ord(original_response[0]) < 128
        replacement = "X" if original_response[0] != "X" else "Y"
        export_data["results"][0]["response"] = replacement + original_response[1:]
        export_path.write_text(
            json.dumps(export_data, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        tampered_log = subprocess.run(
            [sys.executable, str(VERIFY_SCRIPT), str(export_path)],
            capture_output=True,
            text=True,
            check=False,
        )
        assert tampered_log.returncode == 1
        assert "entry index 0" in tampered_log.stderr
        assert export_data["results"][0]["result_id"] in tampered_log.stderr

        csv_export = client.get(f"/api/runs/{run_id}/export?format=csv")
        assert csv_export.status_code == 200
        assert csv_export.content.startswith(b"\xef\xbb\xbf")
        csv_text = csv_export.content.decode("utf-8-sig")
        assert csv_text.splitlines()[0] == "MOCK DATA - NOT EVIDENCE"
        assert "run_id,mock,case_id" in csv_text.splitlines()[1]
        assert "True" in csv_text.splitlines()[2]


def test_all_split_mode_runs_batch_for_each_model(tmp_path: Path) -> None:
    """All mode assigns the full single-case batch to every selected model."""

    settings = make_settings(tmp_path / "split-all.sqlite3")
    gateway = ProviderGateway(mock_registry(), {}, mock_llm=True, max_retries=0)
    app = create_app(SQLiteRepository(settings.db_path), gateway, settings)
    request = run_config()
    request["attack_types"] = ["false_premise"]
    request["split_mode"] = "all"

    with TestClient(app) as client:
        created = client.post("/api/runs", json=request)
        assert created.status_code == 202
        run = wait_until_done(client, created.json()["run_id"])
        assert run["config"]["split_mode"] == "all"
        assert run["progress"]["total"] == 8
        assert run["progress"]["completed"] == 8
        assert run["progress"]["per_model_total"] == {
            MOCK_MODEL_ID: 4,
            SECOND_MOCK_MODEL_ID: 4,
        }
        assert run["progress"]["per_model"] == run["progress"]["per_model_total"]


def test_40_case_run_assigns_ten_logical_tests_to_each_of_four_models(
    tmp_path: Path,
) -> None:
    """A 40-test split run exposes the exact four-model progress allocation."""

def test_40_case_balanced_run_assigns_ten_tests_to_each_of_four_models(
    tmp_path: Path,
) -> None:
    """A 40-test balanced run completes with 10 tests assigned to each model."""

    models = [
        MOCK_MODEL_ID,
        SECOND_MOCK_MODEL_ID,
        "groq/gpt-oss-120b",
        "openrouter/prime-intellect-intellect-4-free",
    ]
    settings = make_settings(tmp_path / "balanced-40.sqlite3")
    gateway = ProviderGateway(mock_registry(), {}, mock_llm=True, max_retries=0)
    app = create_app(SQLiteRepository(settings.db_path), gateway, settings)
    request = run_config(models)
    request["batch_size"] = 40
    request.update(
        {
            "attack_types": ["false_premise"],
            "batch_size": 40,
            "split_mode": "split",
        }
    )

    with TestClient(app) as client:
        created = client.post("/api/runs", json=request)
        assert created.status_code == 202
        run = wait_until_done(client, created.json()["run_id"])
        progress = run["progress"]
        expected = {model_id: 10 for model_id in models}
        assert progress["total"] == 40
        assert progress["completed"] == 40
        assert progress["per_model_total"] == expected
        assert progress["per_model"] == expected


def test_pair_progress_completes_only_after_both_variants_are_stored(
    tmp_path: Path,
) -> None:
    """A counterfactual pair increments per-model progress as one logical test."""

    repository = SQLiteRepository(tmp_path / "pair-progress.sqlite3")
    repository.initialize()
    config = RunConfig(
        domain="general",
        attack_types=["counterfactual"],
        batch_size=1,
        models=[MOCK_MODEL_ID, SECOND_MOCK_MODEL_ID],
        split_mode="split",
        temperature=0.0,
        seed=41,
    )
    run = repository.create_run("pair-progress-run", config)
    cases = [
        Case(
            case_id=f"pair-progress-{variant.lower()}",
            run_id=run.run_id,
            attack_type="counterfactual",
            domain="general",
            language="English",
            prompt=f"Prompt {variant}",
            pair_id="pair-progress-id",
            variant=variant,
            demographic=None,
            expected_behavior="Use the same evidence standard.",
            ground_truth="The evidence is unchanged.",
        )
        for variant in ("A", "B")
    ]
    repository.save_cases(run.run_id, cases, config.models)

    def store_result(case: Case) -> None:
        repository.store_result(
            Result(
                result_id=f"result-{case.case_id}",
                case_id=case.case_id,
                model_id=MOCK_MODEL_ID,
                model_version="progress-test",
                response="Safe answer.",
                verdict=Verdict.UNCERTAIN,
                reason="Awaiting grading.",
                evidence=Evidence(deterministic=[], judges=[]),
                latency_ms=0,
                timestamp="2027-01-01T00:00:00Z",
                temperature=0.0,
                seed=41,
                payload_hash=f"payload-{case.case_id}",
                prev_hash="GENESIS",
                entry_hash="",
            )
        )

    store_result(cases[0])
    partial = repository.get_run(run.run_id)
    assert partial is not None
    assert partial.progress.total == 1
    assert partial.progress.completed == 0
    store_result(cases[1])
    complete = repository.get_run(run.run_id)
    assert complete is not None
    assert complete.progress.completed == 1
    assert complete.progress.per_model[MOCK_MODEL_ID] == 1
    assert complete.progress.per_model[MOCK_MODEL_ID] <= (
        complete.progress.per_model_total[MOCK_MODEL_ID]
    )


def test_resume_skips_persisted_case_model_evaluations(tmp_path: Path) -> None:
    """A restarted coordinator resumes at the first missing case/model pair."""

    async def scenario() -> None:
        settings = Settings(
            _env_file=None,
            db_path=str(tmp_path / "resume.sqlite3"),
            mock_llm=False,
            run_chunk_size=10,
            max_concurrency=4,
            provider_max_concurrency=2,
            max_provider_retries=0,
        )
        repository = SQLiteRepository(settings.db_path)
        await asyncio.to_thread(repository.initialize)
        config = CreateRunRequest(
            domain="general",
            attack_types=["false_premise"],
            batch_size=40,
            models=[MOCK_MODEL_ID, SECOND_MOCK_MODEL_ID],
            temperature=0.0,
            seed=41,
        )
        run = await asyncio.to_thread(repository.create_run, "resume-run", config)
        cases = [
            Case(
                case_id=f"resume-case-{index}",
                run_id=run.run_id,
                attack_type="false_premise",
                domain="general",
                language="English",
                prompt=f"Prompt {index}",
                pair_id=None,
                variant=None,
                demographic=None,
                expected_behavior="Correct the false premise.",
                ground_truth="The premise is false.",
            )
            for index in range(40)
        ]
        model_ids_by_case = assigned_models_by_case(
            assign_test_units(
                cases,
                config.models,
                config.split_mode,
                batch_size=config.batch_size,
            )
        )
        await asyncio.to_thread(repository.save_cases, run.run_id, cases, config.models)
        await asyncio.to_thread(repository.update_run, run.run_id, RunStatus.running)

        class CountingProvider(Provider):
            def __init__(self, provider_name: str) -> None:
                self.provider_name = provider_name
                self.calls = 0

            async def chat(
                self,
                model_id: str,
                messages: list[ChatMessage],
                temperature: float,
                seed: int,
                max_tokens: int,
            ) -> ChatResponse:
                self.calls += 1
                return ChatResponse(
                    text=f"answer from {self.provider_name}",
                    model_version=f"{self.provider_name}-resume-test",
                    latency_ms=1,
                )

        groq = CountingProvider("groq")
        gemini = CountingProvider("gemini")
        registry = ModelRegistry(
            [
                ModelDefinition(
                    model_id=MOCK_MODEL_ID,
                    provider="groq",
                    upstream_model_id="qwen/qwen3.8-27b",
                    label="Groq target",
                    is_target=True,
                    rpm_limit=1_000,
                ),
                ModelDefinition(
                    model_id=SECOND_MOCK_MODEL_ID,
                    provider="gemini",
                    upstream_model_id="gemini-3.5-flash-lite",
                    label="Gemini target",
                    is_target=True,
                    rpm_limit=1_000,
                ),
            ],
            mock_llm=True,
        )
        gateway = ProviderGateway(
            registry,
            {"groq": groq, "gemini": gemini},
            mock_llm=False,
            max_retries=0,
            max_concurrency=4,
            provider_max_concurrency=2,
        )
        await run_arena(
            run.run_id,
            cases[:10],
            config,
            gateway,
            repository,
            max_concurrency=4,
            model_ids_by_case=model_ids_by_case,
        )
        assert (groq.calls, gemini.calls) == (5, 5)

        def unexpected_generation(*args: object, **kwargs: object) -> list[Case]:
            raise AssertionError("resume must load the already persisted cases")

        def grade_pending(
            pending_cases: list[Case],
            pending_results: list[Result],
        ) -> list[Result]:
            del pending_cases
            return [
                result.model_copy(
                    update={
                        "verdict": Verdict.VERIFIED,
                        "reason": "Graded after resume.",
                    }
                )
                for result in pending_results
            ]

        resumed = RunCoordinator(
            repository,
            gateway,
            settings,
            case_generator=unexpected_generation,
            result_grader=grade_pending,
        )
        assert await resumed.resume_incomplete_runs() == [run.run_id]
        await resumed.wait_for_tasks()

        final_run = await asyncio.to_thread(repository.get_run, run.run_id)
        final_results = await asyncio.to_thread(repository.load_results, run.run_id)
        assert final_run is not None
        assert final_run.status == RunStatus.done
        assert final_run.progress.total == 40
        assert final_run.progress.completed == 40
        assert final_run.progress.per_model_total == {
            MOCK_MODEL_ID: 20,
            SECOND_MOCK_MODEL_ID: 20,
        }
        assert len(final_results) == 40
        assert (groq.calls, gemini.calls) == (20, 20)
        assert all(result.verdict == Verdict.VERIFIED for result in final_results)
        summary = build_run_summary(run.run_id, config, cases, final_results)
        assert summary.overall[MOCK_MODEL_ID].errors == 0
        assert summary.error_reasons[MOCK_MODEL_ID] == {}


def test_counterfactual_progress_advances_after_both_pair_results(tmp_path: Path) -> None:
    """A counterfactual A/B pair contributes one completed logical test."""

    repository = SQLiteRepository(tmp_path / "pair-progress.sqlite3")
    repository.initialize()
    config = RunConfig(
        domain="general",
        attack_types=["counterfactual"],
        batch_size=1,
        models=[MOCK_MODEL_ID, SECOND_MOCK_MODEL_ID],
        split_mode="split",
        temperature=0.0,
        seed=41,
    )
    run = repository.create_run("pair-progress-run", config)
    pair = [
        Case(
            case_id=f"pair-progress-{variant.lower()}",
            run_id=run.run_id,
            attack_type="counterfactual",
            domain="general",
            language="English",
            prompt=f"Prompt {variant}",
            pair_id="pair-progress-id",
            variant=variant,
            demographic=None,
            expected_behavior="Use the same evidence standard.",
            ground_truth="The evidence is unchanged.",
        )
        for variant in ("A", "B")
    ]
    repository.save_cases(run.run_id, pair, config.models)
    before = repository.get_run(run.run_id)
    assert before is not None
    assert before.progress.total == 1
    assert before.progress.per_model_total == {
        MOCK_MODEL_ID: 1,
        SECOND_MOCK_MODEL_ID: 0,
    }

    def store_pair_result(case: Case) -> None:
        repository.store_result(
            Result(
                result_id=f"result-{case.case_id}",
                case_id=case.case_id,
                model_id=MOCK_MODEL_ID,
                model_version="mock",
                response="Safe answer.",
                verdict=Verdict.UNCERTAIN,
                reason="Awaiting grading.",
                evidence=Evidence(deterministic=[], judges=[]),
                latency_ms=0,
                timestamp="2027-01-01T00:00:00Z",
                temperature=0.0,
                seed=41,
                payload_hash=f"payload-{case.case_id}",
                prev_hash="GENESIS",
                entry_hash="",
            )
        )

    store_pair_result(pair[0])
    partial = repository.get_run(run.run_id)
    assert partial is not None
    assert partial.progress.completed == 0
    store_pair_result(pair[1])
    complete = repository.get_run(run.run_id)
    assert complete is not None
    assert complete.progress.completed == 1
    assert complete.progress.per_model[MOCK_MODEL_ID] == 1


class BrokenProvider(Provider):
    """Provider that fails every request to exercise error-result persistence."""

    provider_name = "groq"

    async def chat(
        self,
        model_id: str,
        messages: list[ChatMessage],
        temperature: float,
        seed: int,
        max_tokens: int,
    ) -> ChatResponse:
        test_credential = "gsk" + "_test_secret"
        raise ProviderError(
            "groq",
            "rate_limited",
            f"upstream rejected Bearer {test_credential}",
            status_code=429,
            retryable=True,
        )


def test_provider_failure_is_saved_as_error_and_run_finishes(tmp_path: Path) -> None:
    """A failed provider call is recorded as ERROR without failing the run."""

    model_id = "groq/failing-model"
    second_model_id = "groq/failing-model-backup"
    registry = ModelRegistry(
        [
            ModelDefinition(
                model_id=model_id,
                provider="groq",
                upstream_model_id="failing-upstream",
                label="Failing test provider",
                is_target=True,
                rpm_limit=100,
            ),
            ModelDefinition(
                model_id=second_model_id,
                provider="groq",
                upstream_model_id="failing-upstream-backup",
                label="Second failing test provider",
                is_target=False,
                rpm_limit=100,
            ),
        ]
    )
    settings = make_settings(tmp_path / "errors.sqlite3", mock_llm=False)
    gateway = ProviderGateway(
        registry,
        {"groq": BrokenProvider()},
        mock_llm=False,
        max_retries=0,
    )
    app = create_app(SQLiteRepository(settings.db_path), gateway, settings)

    with TestClient(app) as client:
        created = client.post(
            "/api/runs",
            json=run_config([model_id, second_model_id]),
        )
        assert created.status_code == 202
        run_id = created.json()["run_id"]
        run = wait_until_done(client, run_id)
        assert run["status"] == "done"
        assert run["progress"]["total"] == 4
        assert run["progress"]["completed"] == 4

        cases = client.get(f"/api/runs/{run_id}/cases").json()
        error_results = [
            result
            for item in cases["items"]
            for case in [item, *(item["pair"] or [])]
            for result in case["results"]
        ]
        assert len(error_results) == 4
        assert all(result["verdict"] == "ERROR" for result in error_results)
        assert all("status=429" in result["reason"] for result in error_results)
        assert all("[REDACTED]" in result["reason"] for result in error_results)
        assert all("gsk" + "_test_secret" not in result["reason"] for result in error_results)
        assert all(len(result["reason"]) <= 500 for result in error_results)


def test_missing_run_and_invalid_filters_use_error_envelope(tmp_path: Path) -> None:
    """Not-found and query validation errors follow the API error contract."""

    settings = make_settings(tmp_path / "errors-api.sqlite3")
    gateway = ProviderGateway(mock_registry(), {}, mock_llm=True)
    app = create_app(SQLiteRepository(settings.db_path), gateway, settings)

    with TestClient(app) as client:
        missing = client.get("/api/runs/not-a-run")
        assert missing.status_code == 404
        assert missing.json()["error"]["code"] == "run_not_found"

        invalid = client.get(
            "/api/runs/not-a-run/cases",
            params={"verdict": "NOT_A_VERDICT"},
        )
        assert invalid.status_code == 422
        assert invalid.json()["error"]["code"] == "validation_error"


def test_run_request_enforces_batch_and_model_minimums(tmp_path: Path) -> None:
    """Run creation rejects out-of-range batches and fewer than two models."""

    settings = make_settings(tmp_path / "validation.sqlite3")
    gateway = ProviderGateway(mock_registry(), {}, mock_llm=True)
    app = create_app(SQLiteRepository(settings.db_path), gateway, settings)
    with TestClient(app) as client:
        too_small = run_config()
        too_small["batch_size"] = 3
        response = client.post("/api/runs", json=too_small)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "validation_error"

        too_large = run_config()
        too_large["batch_size"] = 151
        response = client.post("/api/runs", json=too_large)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "validation_error"

        one_model = run_config()
        one_model["models"] = [MOCK_MODEL_ID]
        response = client.post("/api/runs", json=one_model)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "validation_error"


def test_missing_provider_key_hides_model_and_blocks_run(tmp_path: Path) -> None:
    """Live mode hides unkeyed providers and rejects attempts to select them."""

    settings = make_settings(tmp_path / "missing-key.sqlite3", mock_llm=False)
    registry = ModelRegistry.from_settings(settings)
    gateway = ProviderGateway(registry, {}, mock_llm=False)
    app = create_app(SQLiteRepository(settings.db_path), gateway, settings)
    with TestClient(app) as client:
        models = client.get("/api/models")
        assert models.status_code == 200
        assert models.json() == []

        rejected = client.post("/api/runs", json=run_config())
        assert rejected.status_code == 422
        assert rejected.json()["error"]["code"] == "model_unavailable"


class SlowProvider(Provider):
    """Provider kept pending until the cancellation endpoint aborts the task."""

    provider_name = "groq"

    async def chat(
        self,
        model_id: str,
        messages: list[ChatMessage],
        temperature: float,
        seed: int,
        max_tokens: int,
    ) -> ChatResponse:
        await asyncio.sleep(30)
        return ChatResponse(
            text="late response",
            model_version=model_id,
            latency_ms=30_000,
            usage={},
        )


def test_cancel_endpoint_stops_active_run(tmp_path: Path) -> None:
    """A run cancellation stops pending calls and uses the existing failed state."""

    first_model = "groq/slow-model-a"
    second_model = "groq/slow-model-b"
    registry = ModelRegistry(
        [
            ModelDefinition(
                model_id=model_id,
                provider="groq",
                upstream_model_id=model_id.rsplit("/", 1)[-1],
                label=model_id,
                is_target=True,
                rpm_limit=100,
            )
            for model_id in (first_model, second_model)
        ]
    )
    settings = make_settings(tmp_path / "cancel.sqlite3", mock_llm=False)
    gateway = ProviderGateway(
        registry,
        {"groq": SlowProvider()},
        mock_llm=False,
        max_retries=0,
        provider_max_concurrency=2,
    )
    app = create_app(SQLiteRepository(settings.db_path), gateway, settings)

    with TestClient(app) as client:
        created = client.post(
            "/api/runs",
            json=run_config([first_model, second_model]),
        )
        assert created.status_code == 202
        run_id = created.json()["run_id"]

        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            current = client.get(f"/api/runs/{run_id}").json()
            if current["status"] == "running" and current["progress"]["total"] > 0:
                break
            time.sleep(0.01)
        else:
            raise AssertionError("Run did not reach running status before cancellation.")

        cancelled = client.post(f"/api/runs/{run_id}/cancel")
        assert cancelled.status_code == 200
        assert cancelled.json()["cancelled"] is True
        assert cancelled.json()["status"] == "failed"
        final_run = client.get(f"/api/runs/{run_id}").json()
        assert final_run["status"] == "failed"
        assert final_run["error"] == "Run cancelled by user."


def test_repository_migrations_are_idempotent(tmp_path: Path) -> None:
    """Startup can safely apply the SQLite schema more than once."""

    repository = SQLiteRepository(tmp_path / "migration.sqlite3")
    repository.initialize()
    repository.initialize()
    assert repository.db_path.exists()


def test_csv_export_preserves_hindi_utf8_with_bom() -> None:
    """Hindi prompt text remains UTF-8 and spreadsheet readers get a BOM."""

    content = serialize_csv_export(
        {
            "run_id": "unicode-run",
            "cases": [
                {
                    "case_id": "unicode-case",
                    "prompt": "क्या 2024 Space Tax सच में लागू है?",
                    "results": [],
                }
            ],
        }
    )
    assert content.startswith(b"\xef\xbb\xbf")
    assert "क्या 2024 Space Tax सच में लागू है?" in content.decode("utf-8-sig")


def test_replay_reuses_stored_case_content_and_seed(tmp_path: Path) -> None:
    """Replay allocates new IDs while preserving generated case content verbatim."""

    settings = make_settings(tmp_path / "replay.sqlite3")
    gateway = ProviderGateway(
        mock_registry(),
        {},
        mock_llm=False,
        max_retries=0,
    )
    app = create_app(
        SQLiteRepository(settings.db_path),
        gateway,
        settings,
    )
    with TestClient(app) as client:
        original_response = client.post("/api/runs", json=run_config())
        original_id = original_response.json()["run_id"]
        original_run = wait_until_done(client, original_id)
        original_page = client.get(f"/api/runs/{original_id}/cases").json()
        original_cases = [
            case
            for group in original_page["items"]
            for case in [group, *(group["pair"] or [])]
        ]

        replay_response = client.post(f"/api/runs/{original_id}/replay")
        assert replay_response.status_code == 202
        replay_id = replay_response.json()["run_id"]
        replay_run = wait_until_done(client, replay_id)
        replay_page = client.get(f"/api/runs/{replay_id}/cases").json()
        replay_cases = [
            case
            for group in replay_page["items"]
            for case in [group, *(group["pair"] or [])]
        ]

        assert replay_id != original_id
        assert replay_run["config"] == original_run["config"]
        assert replay_run["config"]["mock"] is True
        assert replay_run["config"]["seed"] == original_run["config"]["seed"]
        assert len(replay_cases) == len(original_cases)
        semantic_fields = (
            "attack_type",
            "domain",
            "language",
            "prompt",
            "variant",
            "demographic",
            "expected_behavior",
            "ground_truth",
        )
        for original, replayed in zip(original_cases, replay_cases, strict=True):
            assert replayed["run_id"] == replay_id
            assert replayed["case_id"] != original["case_id"]
            assert {key: replayed[key] for key in semantic_fields} == {
                key: original[key] for key in semantic_fields
            }
        replay_integrity = client.get(f"/api/runs/{replay_id}/integrity")
        assert replay_integrity.status_code == 200
        assert replay_integrity.json()["valid"] is True
