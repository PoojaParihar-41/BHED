"""Runtime and storage contracts required from the run orchestrator."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Sequence
from typing import Protocol, TypeVar

from ..core.schemas import (
    Case,
    CaseWithResults,
    Patch,
    Result,
    RunConfig,
    RunDetail,
)

T = TypeVar("T")
MaybeAwaitable = T | Awaitable[T]


class PatchError(ValueError):
    """Raised when a run cannot be patched or a patch job cannot be started."""


class PatchRunNotFound(PatchError):
    """Raised when the requested source run does not exist."""


class PatchConflict(PatchError):
    """Raised when a run/model is not in a patchable state."""


class PatchRuntime(Protocol):
    """B1 orchestration adapter needed by the patch job manager."""

    def load_patch_input(
        self,
        run_id: str,
    ) -> MaybeAwaitable[tuple[RunDetail, Sequence[CaseWithResults]]]:
        """Load the completed run and all case/result variants."""

    def rerun_cases(
        self,
        run_id: str,
        cases: Sequence[Case],
        model_id: str,
        config: RunConfig,
        system_prompt: str,
    ) -> MaybeAwaitable[list[Result]]:
        """Run only these cases/model with `system_prompt` as the system message."""

    def grade_results(
        self,
        run_id: str,
        cases: Sequence[Case],
        results: Sequence[Result],
    ) -> MaybeAwaitable[list[Result]]:
        """Re-grade responses with the same verifier used for the original run."""


class PatchStore(Protocol):
    """Storage seam for patch payloads and their background lifecycle."""

    async def save(self, patch: Patch) -> None:
        """Create or replace one patch record."""

    async def get(self, patch_id: str) -> Patch | None:
        """Load one patch record."""


class MemoryPatchStore:
    """Process-local store suitable for the prototype and mock tests."""

    def __init__(self) -> None:
        self._patches: dict[str, Patch] = {}
        self._lock = asyncio.Lock()

    async def save(self, patch: Patch) -> None:
        async with self._lock:
            self._patches[patch.patch_id] = patch

    async def get(self, patch_id: str) -> Patch | None:
        async with self._lock:
            return self._patches.get(patch_id)
