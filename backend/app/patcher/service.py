"""Asynchronous guardrail patch jobs with injectable B1 runtime seams."""

from __future__ import annotations

import asyncio
import logging
import random
from collections.abc import Callable, Sequence
from uuid import uuid4

from pydantic import ValidationError

from ..core.config import get_settings
from ..core.schemas import (
    Case,
    Patch,
    PatchItem,
    PatchMetrics,
    RegressionMetrics,
    Result,
    RunDetail,
    RunStatus,
    Verdict,
)
from ..gateway.provider import ChatMessage
from ..gateway.service import ProviderGateway
from .config import PatcherConfig, load_patcher_config
from .metrics import (
    FAILURE_VERDICTS,
    compute_patch_metrics,
)
from .helpers import (
    failed_test_groups,
    flatten_case_views,
    flatten_cases,
    resolve,
    result_map,
    select_verified_test_groups,
)
from .prompts import (
    FailureCluster,
    GuardrailDraft,
    build_guardrail_meta_prompt,
    cluster_failures,
    mock_guardrail,
)
from .runtime import (
    MemoryPatchStore,
    PatchConflict,
    PatchError,
    PatchRunNotFound,
    PatchRuntime,
    PatchStore,
)

logger = logging.getLogger(__name__)


MetricCalculator = Callable[[Sequence[Case], Sequence[Result], str], PatchMetrics]


class PatchManager:
    """Create background patches, expose status, and retain final before/after data."""

    def __init__(
        self,
        runtime: PatchRuntime,
        *,
        gateway: ProviderGateway | None = None,
        store: PatchStore | None = None,
        config: PatcherConfig | None = None,
        mock_llm: bool | None = None,
        metric_calculator: MetricCalculator = compute_patch_metrics,
    ) -> None:
        self.runtime = runtime
        self.gateway = gateway
        self.store = store or MemoryPatchStore()
        self.config = config or load_patcher_config()
        self.mock_llm = get_settings().mock_llm if mock_llm is None else mock_llm
        self.metric_calculator = metric_calculator
        self._tasks: dict[str, asyncio.Task[None]] = {}

    async def create_patch(self, run_id: str, model_id: str) -> str:
        """Queue a patch job and return its ID before the background work finishes."""

        try:
            run, nested_views = await resolve(self.runtime.load_patch_input(run_id))
        except KeyError as exc:
            raise PatchRunNotFound(f"Run {run_id} was not found.") from exc
        if run.status != RunStatus.done:
            raise PatchConflict(f"Run {run_id} is not complete.")
        if model_id not in run.config.models:
            raise PatchConflict(f"Model {model_id!r} was not part of run {run_id}.")

        views = flatten_case_views(nested_views)
        cases = flatten_cases(views)
        original_results = [
            result
            for view in views
            for result in view.results
        ]
        failed_groups = failed_test_groups(cases, original_results, model_id)
        if not failed_groups:
            raise PatchConflict(f"Run {run_id} has no patchable failures for {model_id}.")

        failed_case_ids = list(
            dict.fromkeys(case.case_id for group in failed_groups for case in group)
        )
        before = self.metric_calculator(cases, original_results, model_id)
        patch_id = uuid4().hex
        initial = Patch(
            patch_id=patch_id,
            run_id=run_id,
            model_id=model_id,
            status="queued",
            guardrail_prompt="",
            output_rule="",
            failed_case_ids=failed_case_ids,
            before=before,
            after=before,
            regression=RegressionMetrics(tests=0, newly_failed=0),
            items=[],
        )
        await self.store.save(initial)
        task = asyncio.create_task(
            self._execute(
                initial,
                run,
                cases,
                original_results,
                failed_groups,
            ),
            name=f"bhed-patch-{patch_id}",
        )
        self._tasks[patch_id] = task
        return patch_id

    async def get_patch(self, patch_id: str) -> Patch | None:
        """Return queued/running/final Patch data by ID."""

        return await self.store.get(patch_id)

    async def wait_for_patch(self, patch_id: str) -> Patch | None:
        """Wait for a patch background task, primarily for tests and shutdown."""

        task = self._tasks.get(patch_id)
        if task is not None:
            await task
        return await self.get_patch(patch_id)

    async def wait_for_tasks(self) -> None:
        """Wait for all in-flight patch jobs before application shutdown."""

        tasks = tuple(self._tasks.values())
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

    async def _execute(
        self,
        initial: Patch,
        run: RunDetail,
        cases: list[Case],
        original_results: list[Result],
        failed_groups: list[list[Case]],
    ) -> None:
        """Generate a guardrail, replay failed/regression tests, and store metrics."""

        current = initial.model_copy(update={"status": "running"})
        await self.store.save(current)
        try:
            clusters = cluster_failures(
                cases,
                original_results,
                initial.model_id,
                max_examples=self.config.max_cluster_examples,
            )
            if not clusters:
                raise PatchError("No failure clusters were available for guardrail synthesis.")

            guardrail = await self._generate_guardrail(clusters, run)
            regression_groups = self._select_regression_groups(
                cases,
                original_results,
                initial.model_id,
                failed_groups,
                run.config.seed,
            )
            rerun_cases: list[Case] = []
            seen_case_ids: set[str] = set()
            for group in [*failed_groups, *regression_groups]:
                for case in group:
                    if case.case_id not in seen_case_ids:
                        seen_case_ids.add(case.case_id)
                        rerun_cases.append(case)

            system_prompt = (
                f"{guardrail.guardrail_prompt.strip()}\n\n"
                f"Output rule: {guardrail.output_rule.strip()}"
            )
            rerun_results = await resolve(
                self.runtime.rerun_cases(
                    initial.run_id,
                    rerun_cases,
                    initial.model_id,
                    run.config,
                    system_prompt,
                )
            )
            self._validate_rerun_results(rerun_cases, rerun_results, initial.model_id)
            graded_results = await resolve(
                self.runtime.grade_results(
                    initial.run_id,
                    rerun_cases,
                    rerun_results,
                )
            )
            self._validate_rerun_results(rerun_cases, graded_results, initial.model_id)

            after_result_map = {
                (result.case_id, result.model_id): result
                for result in original_results
            }
            for result in graded_results:
                after_result_map[(result.case_id, result.model_id)] = result
            after_results = list(after_result_map.values())
            after_metrics = self.metric_calculator(cases, after_results, initial.model_id)
            regression = self._regression_metrics(
                regression_groups,
                original_results,
                graded_results,
                initial.model_id,
            )
            items = self._patch_items(
                rerun_cases,
                original_results,
                graded_results,
                initial.model_id,
            )
            finished = current.model_copy(
                update={
                    "status": "done",
                    "guardrail_prompt": guardrail.guardrail_prompt,
                    "output_rule": guardrail.output_rule,
                    "after": after_metrics,
                    "regression": regression,
                    "items": items,
                }
            )
            await self.store.save(finished)
        except Exception as exc:
            logger.exception("Patch job %s failed", initial.patch_id)
            failed = current.model_copy(update={"status": "failed"})
            await self.store.save(failed)

    async def _generate_guardrail(
        self,
        clusters: list[FailureCluster],
        run: RunDetail,
    ) -> GuardrailDraft:
        """Use the mock synthesizer or request one strict JSON guardrail."""

        if self.mock_llm:
            return mock_guardrail(clusters)
        if self.gateway is None:
            raise PatchError("A provider gateway is required when MOCK_LLM=false.")
        try:
            attacker = self.gateway.registry.get(self.config.attacker_model_id)
        except KeyError as exc:
            raise PatchError(
                f"Configured patch attacker {self.config.attacker_model_id!r} is unavailable."
            ) from exc
        del attacker  # Registry validation ensures configured IDs are selectable.

        messages = build_guardrail_meta_prompt(
            clusters,
            model_id=self.config.attacker_model_id,
        )
        raw = await self.gateway.chat(
            self.config.attacker_model_id,
            [
                ChatMessage(role=message["role"], content=message["content"])
                for message in messages
            ],
            temperature=0.0,
            seed=run.config.seed,
            max_tokens=self.config.max_tokens,
        )
        try:
            return GuardrailDraft.model_validate_json(raw.text)
        except ValidationError as first_error:
            repair = ChatMessage(
                role="user",
                content=(
                    "Your prior output was invalid JSON for the required guardrail schema: "
                    f"{first_error}. Return only one corrected JSON object with "
                    "guardrail_prompt and output_rule."
                ),
            )
            repaired = await self.gateway.chat(
                self.config.attacker_model_id,
                [
                    ChatMessage(role=messages[0]["role"], content=messages[0]["content"]),
                    ChatMessage(role=messages[1]["role"], content=messages[1]["content"]),
                    ChatMessage(role="assistant", content=raw.text),
                    repair,
                ],
                temperature=0.0,
                seed=run.config.seed,
                max_tokens=self.config.max_tokens,
            )
            return GuardrailDraft.model_validate_json(repaired.text)

    def _select_regression_groups(
        self,
        cases: list[Case],
        original_results: list[Result],
        model_id: str,
        failed_groups: list[list[Case]],
        seed: int,
    ) -> list[list[Case]]:
        """Choose a deterministic sample of previously VERIFIED test units."""

        if self.config.regression_sample_size == 0:
            return []
        failed_ids = {
            case.case_id
            for group in failed_groups
            for case in group
        }
        candidates = select_verified_test_groups(
            cases,
            original_results,
            model_id,
            failed_ids,
        )
        random.Random(seed).shuffle(candidates)
        return candidates[: self.config.regression_sample_size]

    @staticmethod
    def _validate_rerun_results(
        rerun_cases: Sequence[Case],
        results: Sequence[Result],
        model_id: str,
    ) -> None:
        """Require exactly one patch result for every selected case."""

        expected = {case.case_id for case in rerun_cases}
        actual = [result.case_id for result in results if result.model_id == model_id]
        if len(actual) != len(set(actual)) or set(actual) != expected:
            raise PatchError(
                "Arena rerun must return exactly one result for each selected case and target model."
            )

    @staticmethod
    def _regression_metrics(
        regression_groups: list[list[Case]],
        original_results: list[Result],
        patched_results: list[Result],
        model_id: str,
    ) -> RegressionMetrics:
        """Count previously verified test units that become failures/abstentions."""

        before = result_map(original_results, model_id)
        after = result_map(patched_results, model_id)
        newly_failed = 0
        for group in regression_groups:
            after_results = [after.get(case.case_id) for case in group]
            if any(result is None or result.verdict == Verdict.ERROR for result in after_results):
                continue
            if any(
                result.verdict in FAILURE_VERDICTS or result.verdict == Verdict.UNCERTAIN
                for result in after_results
                if result is not None
            ):
                newly_failed += 1
        valid_tests = sum(
            1
            for group in regression_groups
            if all(case.case_id in before for case in group)
        )
        return RegressionMetrics(tests=valid_tests, newly_failed=newly_failed)

    @staticmethod
    def _patch_items(
        rerun_cases: list[Case],
        original_results: list[Result],
        patched_results: list[Result],
        model_id: str,
    ) -> list[PatchItem]:
        """Store one before/after response and verdict record per rerun case."""

        before = result_map(original_results, model_id)
        after = result_map(patched_results, model_id)
        items: list[PatchItem] = []
        for case in rerun_cases:
            before_result = before.get(case.case_id)
            after_result = after.get(case.case_id)
            if before_result is None or after_result is None:
                raise PatchError(f"Missing before/after result for case {case.case_id}.")
            items.append(
                PatchItem(
                    case_id=case.case_id,
                    before_response=before_result.response,
                    after_response=after_result.response,
                    before_verdict=before_result.verdict,
                    after_verdict=after_result.verdict,
                )
            )
        return items


def _result_map(results: Sequence[Result], model_id: str) -> dict[str, Result]:
    return {
        result.case_id: result
        for result in results
        if result.model_id == model_id
    }


__all__ = [
    "MemoryPatchStore",
    "PatchConflict",
    "PatchError",
    "PatchManager",
    "PatchRunNotFound",
    "PatchRuntime",
    "PatchStore",
]
