"""Background orchestration for complete BHED runs."""

import asyncio
import logging
from collections.abc import Callable
from uuid import uuid4

from ..core.config import Settings
from ..core.interfaces import generate_cases, grade_results
from ..core.progress import assign_test_units, assigned_models_by_case, logical_test_units
from ..core.schemas import (
    Case,
    Result,
    RunConfig,
    RunCancellationResponse,
    RunStatus,
    SplitMode,
    Verdict,
)
from ..core.structured_logging import reset_run_id, set_run_id
from ..gateway.errors import sanitize_provider_message
from ..gateway.service import ProviderGateway
from ..storage.repository import SQLiteRepository
from .runner import run_arena

logger = logging.getLogger(__name__)
CaseGenerator = Callable[..., list[Case]]
ResultGrader = Callable[..., list[Result]]


class RunCoordinator:
    """Own queued background tasks and persist each run lifecycle transition."""

    def __init__(
        self,
        repository: SQLiteRepository,
        gateway: ProviderGateway,
        settings: Settings,
        *,
        case_generator: CaseGenerator = generate_cases,
        result_grader: ResultGrader = grade_results,
    ) -> None:
        self.repository = repository
        self.gateway = gateway
        self.settings = settings
        self.case_generator = case_generator
        self.result_grader = result_grader
        self._tasks: dict[str, asyncio.Task[None]] = {}

    async def submit(
        self,
        config: RunConfig,
        *,
        cases_override: list[Case] | None = None,
        mock_override: bool | None = None,
    ) -> str:
        """Persist a queued run, schedule its lifecycle, and return its ID."""

        run_config = config.model_copy(
            update={
                "mock": (
                    self.settings.mock_llm
                    if mock_override is None
                    else mock_override
                )
            }
        )
        for model_id in run_config.models:
            try:
                self.gateway.registry.get(model_id)
            except KeyError as exc:
                raise ValueError(str(exc)) from exc
            unavailable_reason = (
                None
                if run_config.mock
                else self.gateway.registry.availability_reason(model_id)
            )
            if unavailable_reason:
                raise ValueError(
                    f"Model {model_id} is unavailable: {unavailable_reason}."
                )

        run_id = str(uuid4())
        await asyncio.to_thread(self.repository.create_run, run_id, run_config)
        self._schedule(run_id, cases_override=cases_override)
        return run_id

    async def resume_incomplete_runs(self) -> list[str]:
        """Resume persisted non-terminal runs after an interrupted process."""

        runs = await asyncio.to_thread(self.repository.list_incomplete_runs)
        resumed: list[str] = []
        for run in runs:
            if run.run_id not in self._tasks:
                self._schedule(run.run_id)
                resumed.append(run.run_id)
        return resumed

    def _schedule(
        self,
        run_id: str,
        *,
        cases_override: list[Case] | None = None,
    ) -> None:
        """Create the sole in-process worker for a persisted run."""

        task = asyncio.create_task(
            self.execute(run_id, cases_override=cases_override),
            name=f"bhed-run-{run_id}",
        )
        self._tasks[run_id] = task
        task.add_done_callback(
            lambda completed, run_key=run_id: self._forget_task(run_key, completed)
        )

    async def replay(self, source_run_id: str) -> str:
        """Create a new run with the same config and copied stored case content."""

        source = await asyncio.to_thread(self.repository.get_run, source_run_id)
        if source is None:
            raise KeyError(source_run_id)
        source_cases = await asyncio.to_thread(
            self.repository.load_cases,
            source_run_id,
        )
        replay_config = source.config
        if "split_mode" not in source.config.model_fields_set and source_cases:
            replay_config = source.config.model_copy(
                update={
                    "batch_size": len(logical_test_units(source_cases)),
                    "split_mode": SplitMode.all,
                }
            )
        replay_run_id = str(uuid4())
        pair_ids: dict[str, str] = {}
        replay_cases: list[Case] = []
        for index, case in enumerate(source_cases, start=1):
            pair_id = case.pair_id
            if pair_id:
                pair_id = pair_ids.setdefault(
                    pair_id,
                    f"{replay_run_id}-pair-{len(pair_ids) + 1:03d}",
                )
            replay_cases.append(
                case.model_copy(
                    update={
                        "case_id": f"{replay_run_id}-case-{index:03d}",
                        "run_id": replay_run_id,
                        "pair_id": pair_id,
                    }
                )
            )
        return await self.submit(
            replay_config,
            cases_override=replay_cases,
            mock_override=source.config.mock,
        )

    async def cancel(self, run_id: str) -> RunCancellationResponse | None:
        """Cancel active work using the existing terminal ``failed`` status."""

        run = await asyncio.to_thread(self.repository.get_run, run_id)
        if run is None:
            return None
        if run.status in {RunStatus.done, RunStatus.failed}:
            return RunCancellationResponse(
                run_id=run_id,
                status=run.status,
                cancelled=False,
            )
        task = self._tasks.get(run_id)
        cancellation_requested = task is None or not task.done()
        if task is not None and not task.done():
            logger.info(
                "run_cancel_requested",
                extra={"event": "run_cancel_requested", "run_id": run_id},
            )
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        current = await asyncio.to_thread(self.repository.get_run, run_id)
        if current is not None and current.status not in {
            RunStatus.done,
            RunStatus.failed,
        }:
            await asyncio.to_thread(
                self.repository.update_run,
                run_id,
                RunStatus.failed,
                error="Run cancelled by user.",
            )
            current = await asyncio.to_thread(self.repository.get_run, run_id)
        was_cancelled = (
            cancellation_requested
            and current is not None
            and current.status == RunStatus.failed
            and current.error == "Run cancelled by user."
        )
        return RunCancellationResponse(
            run_id=run_id,
            status=current.status if current else RunStatus.failed,
            cancelled=was_cancelled,
        )

    async def execute(
        self,
        run_id: str,
        *,
        cases_override: list[Case] | None = None,
    ) -> None:
        """Generate once, run in resumable chunks, grade pending tests, and finish."""

        run_token = set_run_id(run_id)
        try:
            run = await asyncio.to_thread(self.repository.get_run, run_id)
            if run is None:
                raise RuntimeError(f"Run {run_id} disappeared before generation.")

            cases = cases_override
            if cases is None:
                cases = await asyncio.to_thread(self.repository.load_cases, run_id)
            if not cases:
                await self._set_status(run_id, RunStatus.generating)
                cases = await asyncio.to_thread(
                    self.case_generator,
                    run.config,
                    run_id=run_id,
                    mock_llm=run.config.mock,
                )
            await asyncio.to_thread(
                self.repository.save_cases,
                run_id,
                cases,
                run.config.models,
            )
            legacy_config = "split_mode" not in run.config.model_fields_set
            allocation_batch_size = (
                len(logical_test_units(cases))
                if legacy_config
                else run.config.batch_size
            )
            model_ids_by_case = assigned_models_by_case(
                assign_test_units(
                    cases,
                    run.config.models,
                    SplitMode.all if legacy_config else run.config.split_mode,
                    batch_size=allocation_batch_size,
                )
            )

            results = await asyncio.to_thread(self.repository.load_results, run_id)
            completed_pairs = {
                (result.case_id, result.model_id) for result in results
            }
            await self._set_status(run_id, RunStatus.running)
            for offset in range(0, len(cases), self.settings.run_chunk_size):
                chunk = cases[offset : offset + self.settings.run_chunk_size]
                chunk_results = await run_arena(
                    run_id,
                    chunk,
                    run.config,
                    self.gateway,
                    self.repository,
                    max_concurrency=self.settings.max_concurrency,
                    completed_pairs=completed_pairs,
                    model_ids_by_case=model_ids_by_case,
                )
                results.extend(chunk_results)
                completed_pairs.update(
                    (result.case_id, result.model_id) for result in chunk_results
                )

            await self._set_status(run_id, RunStatus.grading)
            ungraded_case_ids = {
                result.case_id
                for result in results
                if result.reason == "Awaiting the run grader."
                or result.verdict == Verdict.ERROR
            }
            if ungraded_case_ids:
                case_map = {case.case_id: case for case in cases}
                for case_id in tuple(ungraded_case_ids):
                    case = case_map.get(case_id)
                    if case is not None and case.pair_id:
                        ungraded_case_ids.update(
                            sibling.case_id
                            for sibling in cases
                            if sibling.pair_id == case.pair_id
                        )
                grade_cases = [
                    case for case in cases if case.case_id in ungraded_case_ids
                ]
                results_to_grade = [
                    result for result in results
                    if result.case_id in ungraded_case_ids
                ]
                graded_results = await asyncio.to_thread(
                    self.result_grader,
                    grade_cases,
                    results_to_grade,
                )
                await asyncio.to_thread(self.repository.update_results, graded_results)
                graded_by_id = {
                    result.result_id: result for result in graded_results
                }
                results = [
                    graded_by_id.get(result.result_id, result)
                    for result in results
                ]
            if any(
                result.reason == "Awaiting the run grader."
                for result in results
            ):
                raise RuntimeError("Run grading left ungraded results.")
            await self._set_status(run_id, RunStatus.done)
        except asyncio.CancelledError:
            logger.info(
                "run_cancelled",
                extra={"event": "run_cancelled", "run_id": run_id},
            )
            await asyncio.to_thread(
                self.repository.update_run,
                run_id,
                RunStatus.failed,
                error="Run cancelled by user.",
            )
            raise
        except Exception as exc:
            safe_message = sanitize_provider_message(str(exc), max_length=400)
            logger.error(
                "run_failed",
                extra={
                    "event": "run_failed",
                    "run_id": run_id,
                    "error_type": type(exc).__name__,
                    "reason": safe_message,
                },
            )
            message = f"Run failed ({type(exc).__name__}): {safe_message}"
            await asyncio.to_thread(
                self.repository.update_run,
                run_id,
                RunStatus.failed,
                error=message,
            )
        finally:
            reset_run_id(run_token)

    async def wait_for_tasks(self) -> None:
        """Wait for submitted runs before application shutdown."""

        if self._tasks:
            await asyncio.gather(*tuple(self._tasks.values()), return_exceptions=True)

    async def _set_status(self, run_id: str, status: RunStatus) -> None:
        await asyncio.to_thread(self.repository.update_run, run_id, status)
        logger.info(
            "run_status_transition",
            extra={
                "event": "run_status_transition",
                "run_id": run_id,
                "status": status.value,
            },
        )

    def _forget_task(self, run_id: str, task: asyncio.Task[None]) -> None:
        if self._tasks.get(run_id) is task:
            self._tasks.pop(run_id, None)
