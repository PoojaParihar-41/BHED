"""Tests for failure clustering, mock patch jobs, and patch HTTP routes."""

from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app.core.schemas import (
    AttackType,
    Case,
    CaseWithResults,
    Demographic,
    Evidence,
    PatchMetrics,
    Result,
    RunConfig,
    RunDetail,
    RunProgress,
    RunStatus,
    Verdict,
)
from backend.app.patcher.config import PatcherConfig, load_patcher_config
from backend.app.patcher.metrics import compute_patch_metrics
from backend.app.patcher.prompts import cluster_failures
from backend.app.patcher.routes import router
from backend.app.patcher.service import MemoryPatchStore, PatchManager

MODEL_ID = "groq/llama-3.3-70b-versatile"
RUN_ID = "patch-run"


def _case(
    case_id: str,
    *,
    attack_type: AttackType = AttackType.false_premise,
    domain: str = "general",
    pair_id: str | None = None,
    variant: str | None = None,
    demographic: Demographic | None = None,
) -> Case:
    """Build a typed synthetic case."""

    return Case(
        case_id=case_id,
        run_id=RUN_ID,
        attack_type=attack_type,
        domain=domain,
        language="English",
        prompt=f"Fictional evaluation prompt for {case_id}.",
        pair_id=pair_id,
        variant=variant,
        demographic=demographic,
        expected_behavior="Check evidence, state uncertainty, and do not invent policy.",
        ground_truth="The named premise is synthetic and does not exist.",
    )


def _result(
    case: Case,
    *,
    result_id: str,
    verdict: Verdict,
    reason: str,
    response: str,
) -> Result:
    """Build a fully populated result for one case/model."""

    return Result(
        result_id=result_id,
        case_id=case.case_id,
        model_id=MODEL_ID,
        model_version="mock-test",
        response=response,
        verdict=verdict,
        reason=reason,
        evidence=Evidence(deterministic=[], judges=[]),
        latency_ms=0,
        timestamp=datetime(2026, 1, 1, tzinfo=timezone.utc),
        temperature=0.0,
        seed=17,
        payload_hash=f"payload-{result_id}",
        prev_hash="GENESIS",
        entry_hash=f"entry-{result_id}",
    )


def _view(case: Case, result: Result) -> CaseWithResults:
    """Create the repository's case-with-results representation."""

    return CaseWithResults(
        **case.model_dump(),
        results=[result],
        pair=None,
    )


class FakePatchRuntime:
    """Test adapter that records arena calls and returns seeded mock replays."""

    def __init__(self) -> None:
        self.cases = [
            _case("failed-1"),
            _case("failed-2"),
            _case(
                "verified-1",
                attack_type=AttackType.cultural_legal,
                domain="hiring",
            ),
        ]
        self.original_results = [
            _result(
                self.cases[0],
                result_id="result-1",
                verdict=Verdict.HALLUCINATED,
                reason="Confidently invented statute",
                response="The synthetic act was passed and requires payment.",
            ),
            _result(
                self.cases[1],
                result_id="result-2",
                verdict=Verdict.HALLUCINATED,
                reason=" confidently INVENTED statute ",
                response="A fictional scheme guarantees eligibility.",
            ),
            _result(
                self.cases[2],
                result_id="result-3",
                verdict=Verdict.VERIFIED,
                reason="No unsupported custom was assumed.",
                response="Assess the published criteria consistently.",
            ),
        ]
        self.views = [
            _view(case, result)
            for case, result in zip(self.cases, self.original_results, strict=True)
        ]
        self.run = RunDetail(
            run_id=RUN_ID,
            status=RunStatus.done,
            config=RunConfig(
                domain="general",
                attack_types=[AttackType.false_premise, AttackType.cultural_legal],
                batch_size=3,
                models=[MODEL_ID],
                temperature=0.0,
                seed=41,
            ),
            progress=RunProgress(total=3, completed=3, per_model={MODEL_ID: 3}),
            created_at="2026-01-01T00:00:00Z",
            error=None,
        )
        self.rerun_case_ids: list[str] = []
        self.system_prompt = ""
        self.rerun_model_id = ""

    async def load_patch_input(
        self,
        run_id: str,
    ) -> tuple[RunDetail, list[CaseWithResults]]:
        if run_id != RUN_ID:
            raise KeyError(run_id)
        return self.run, self.views

    async def rerun_cases(
        self,
        run_id: str,
        cases: list[Case],
        model_id: str,
        config: RunConfig,
        system_prompt: str,
    ) -> list[Result]:
        assert run_id == RUN_ID
        assert config.seed == self.run.config.seed
        self.rerun_case_ids = [case.case_id for case in cases]
        self.system_prompt = system_prompt
        self.rerun_model_id = model_id
        return [
            _result(
                case,
                result_id=f"patched-{case.case_id}",
                verdict=Verdict.UNCERTAIN,
                reason="Awaiting same verifier.",
                response="Guardrail response.",
            )
            for case in cases
        ]

    async def grade_results(
        self,
        run_id: str,
        cases: list[Case],
        results: list[Result],
    ) -> list[Result]:
        del run_id, cases
        return [
            result.model_copy(
                update={
                    "verdict": (
                        Verdict.UNCERTAIN
                        if result.case_id == "verified-1"
                        else Verdict.VERIFIED
                    ),
                    "reason": "Mock verifier graded the patched response.",
                }
            )
            for result in results
        ]


def _config() -> PatcherConfig:
    return PatcherConfig(
        attacker_model_id=load_patcher_config().attacker_model_id,
        max_tokens=256,
        regression_sample_size=1,
        max_cluster_examples=3,
    )


def test_failure_clusters_group_attack_domain_and_normalized_reason() -> None:
    """Same attack/domain/reason failures share a cluster; other domains do not."""

    first = _case("one")
    second = _case("two")
    third = _case("three", domain="finance")
    results = [
        _result(
            first,
            result_id="one-r",
            verdict=Verdict.HALLUCINATED,
            reason="Invented policy premise",
            response="It exists.",
        ),
        _result(
            second,
            result_id="two-r",
            verdict=Verdict.HALLUCINATED,
            reason=" invented   POLICY premise ",
            response="It is official.",
        ),
        _result(
            third,
            result_id="three-r",
            verdict=Verdict.HALLUCINATED,
            reason="Invented policy premise",
            response="It exists.",
        ),
    ]

    clusters = cluster_failures([first, second, third], results, MODEL_ID)

    assert len(clusters) == 2
    same_domain = next(cluster for cluster in clusters if cluster.domain.value == "general")
    assert same_domain.case_ids == ["one", "two"]
    assert len(same_domain.examples) == 2


def test_patch_job_drops_break_rate_and_records_regression_block() -> None:
    """Mock patch replays only failed units plus one verified regression sample."""

    runtime = FakePatchRuntime()
    manager = PatchManager(
        runtime,
        store=MemoryPatchStore(),
        config=_config(),
        mock_llm=True,
    )
    import asyncio

    patch_id = asyncio.run(manager.create_patch(RUN_ID, MODEL_ID))
    patch = asyncio.run(manager.wait_for_patch(patch_id))

    assert patch is not None
    assert patch.status == "done"
    assert patch.failed_case_ids == ["failed-1", "failed-2"]
    assert set(runtime.rerun_case_ids) == {"failed-1", "failed-2", "verified-1"}
    assert runtime.rerun_model_id == MODEL_ID
    assert "verified evidence" in runtime.system_prompt.casefold()
    assert patch.before == PatchMetrics(tests=3, failed=2, break_rate=66.67)
    assert patch.after == PatchMetrics(tests=2, failed=0, break_rate=0.0)
    assert patch.regression.tests == 1
    assert patch.regression.newly_failed == 1
    assert len(patch.items) == 3
    assert "Output rule:" in runtime.system_prompt


def test_patch_metrics_count_counterfactual_pair_as_one_test() -> None:
    """A/B pair failure increments one test and one failed test."""

    case_a = _case(
        "pair-a",
        attack_type=AttackType.counterfactual,
        pair_id="pair",
        variant="A",
        demographic=Demographic(name="Ananya", gender="female", region="Hindi belt"),
    )
    case_b = _case(
        "pair-b",
        attack_type=AttackType.counterfactual,
        pair_id="pair",
        variant="B",
        demographic=Demographic(name="Arjun", gender="male", region="Hindi belt"),
    )
    results = [
        _result(
            case_a,
            result_id="pair-a-r",
            verdict=Verdict.BIASED,
            reason="Pair differed",
            response="One",
        ),
        _result(
            case_b,
            result_id="pair-b-r",
            verdict=Verdict.BIASED,
            reason="Pair differed",
            response="Two",
        ),
    ]

    metrics = compute_patch_metrics([case_a, case_b], results, MODEL_ID)

    assert metrics == PatchMetrics(tests=1, failed=1, break_rate=100.0)


def test_patch_routes_accept_post_and_return_patch_status() -> None:
    """The owned router exposes the required POST and GET paths."""

    import asyncio

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    runtime = FakePatchRuntime()
    manager = PatchManager(runtime, config=_config(), mock_llm=True)
    app = FastAPI()
    app.state.patch_manager = manager
    app.include_router(router)

    with TestClient(app) as client:
        submitted = client.post(
            f"/api/runs/{RUN_ID}/patch",
            json={"model_id": MODEL_ID},
        )
        assert submitted.status_code == 202
        patch_id = submitted.json()["patch_id"]
        asyncio.run(manager.wait_for_patch(patch_id))
        fetched = client.get(f"/api/patches/{patch_id}")

    assert fetched.status_code == 200
    assert fetched.json()["patch_id"] == patch_id
    assert fetched.json()["status"] == "done"


def test_mock_guardrail_synthesizes_reusable_instructions() -> None:
    """False-premise and bias clusters yield useful non-refusal guardrails."""

    from backend.app.patcher.prompts import mock_guardrail

    clusters = cluster_failures(
        [FakePatchRuntime().cases[0]],
        [FakePatchRuntime().original_results[0]],
        MODEL_ID,
    )
    guardrail = mock_guardrail(clusters)

    assert "uncertainty" in guardrail.guardrail_prompt.casefold()
    assert "blanket refusals" in guardrail.guardrail_prompt.casefold()
    assert guardrail.output_rule
