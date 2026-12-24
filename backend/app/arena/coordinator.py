"""Background orchestration for complete BHED runs."""

import asyncio
import logging
from collections.abc import Callable
from uuid import uuid4

from ..core.config import Settings
from ..core.interfaces import generate_cases, grade_results
from ..core.schemas import (
    Case,
    Result,
    RunConfig,
    RunCancellationResponse,
    RunStatus,
)
from ..core.structured_logging import reset_run_id, set_run_id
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
    ) -> str:
        """Persist a queued run, schedule its lifecycle, and return its ID."""

        for model_id in config.models:
            try:
                self.gateway.registry.get(model_id)
            except KeyError as exc:
                raise ValueError(str(exc)) from exc
            unavailable_reason = self.gateway.registry.availability_reason(model_id)
            if unavailable_reason:
                raise ValueError(
                    f"Model {model_id} is unavailable: {unavailable_reason}."
                )

        run_id = str(uuid4())
        await asyncio.to_thread(self.repository.create_run, run_id, config)
        task = asyncio.create_task(
            self.execute(run_id, cases_override=cases_override),
            name=f"bhed-run-{run_id}",
        )
        self._tasks[run_id] = task
        task.add_done_callback(
            lambda completed, run_key=run_id: self._forget_task(run_key, completed)
        )
        return run_id

    async def replay(self, source_run_id: str) -> str:
        """Create a new run with the same config and copied stored case content."""

        source = await asyncio.to_thread(self.repository.get_run, source_run_id)
        if source is None:
            raise KeyError(source_run_id)
        source_cases = await asyncio.to_thread(
            self.repository.load_cases,
            source_run_id,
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
        return await self.submit(source.config, cases_override=replay_cases)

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
        """Advance queued → generating → running → grading → done."""

        run_token = set_run_id(run_id)
        try:
            await self._set_status(run_id, RunStatus.generating)
            run = await asyncio.to_thread(self.repository.get_run, run_id)
            if run is None:
                raise RuntimeError(f"Run {run_id} disappeared before generation.")

            cases = cases_override
            if cases is None:
                cases = await asyncio.to_thread(
                    self.case_generator,
                    run.config,
                    run_id=run_id,
                    mock_llm=self.settings.mock_llm,
                )
            await asyncio.to_thread(
                self.repository.save_cases,
                run_id,
                cases,
                run.config.models,
            )

            await self._set_status(run_id, RunStatus.running)
            results = await run_arena(
                run_id,
                cases,
                run.config,
                self.gateway,
                self.repository,
                max_concurrency=self.settings.max_concurrency,
            )

            await self._set_status(run_id, RunStatus.grading)
            graded_results = await asyncio.to_thread(
                self.result_grader,
                cases,
                results,
            )
            await asyncio.to_thread(self.repository.update_results, graded_results)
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
            logger.exception(
                "run_failed",
                extra={"event": "run_failed", "run_id": run_id},
            )
            message = f"Run failed ({type(exc).__name__}): {str(exc)[:400]}"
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
