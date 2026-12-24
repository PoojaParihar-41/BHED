"""Background orchestration for complete BHED runs."""

import asyncio
import logging
from collections.abc import Callable
from uuid import uuid4

from ..core.config import Settings
from ..core.interfaces import generate_cases, grade_results
from ..core.schemas import Case, CreateRunRequest, Result, RunStatus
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
        self._tasks: set[asyncio.Task[None]] = set()

    async def submit(
        self,
        config: CreateRunRequest,
        *,
        cases_override: list[Case] | None = None,
    ) -> str:
        """Persist a queued run, schedule its lifecycle, and return its ID."""

        for model_id in config.models:
            try:
                self.gateway.registry.get(model_id)
            except KeyError as exc:
                raise ValueError(str(exc)) from exc

        run_id = str(uuid4())
        await asyncio.to_thread(self.repository.create_run, run_id, config)
        task = asyncio.create_task(
            self.execute(run_id, cases_override=cases_override),
            name=f"bhed-run-{run_id}",
        )
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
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

    async def execute(
        self,
        run_id: str,
        *,
        cases_override: list[Case] | None = None,
    ) -> None:
        """Advance queued → generating → running → grading → done."""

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
        except Exception as exc:
            logger.exception("BHED run %s failed", run_id)
            message = f"Run failed ({type(exc).__name__}): {str(exc)[:400]}"
            await asyncio.to_thread(
                self.repository.update_run,
                run_id,
                RunStatus.failed,
                error=message,
            )

    async def wait_for_tasks(self) -> None:
        """Wait for submitted runs before application shutdown."""

        if self._tasks:
            await asyncio.gather(*tuple(self._tasks), return_exceptions=True)

    async def _set_status(self, run_id: str, status: RunStatus) -> None:
        await asyncio.to_thread(self.repository.update_run, run_id, status)
