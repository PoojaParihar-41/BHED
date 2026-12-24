"""Patch job HTTP routes to be mounted by the B1 FastAPI application."""

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict

from ..core.schemas import Patch, PatchRequest
from .service import PatchConflict, PatchManager, PatchRunNotFound

router = APIRouter(prefix="/api")


class PatchSubmission(BaseModel):
    """Accepted asynchronous patch request response."""

    model_config = ConfigDict(extra="forbid")

    patch_id: str


def _error(status_code: int, code: str, message: str) -> JSONResponse:
    """Return the API contract's common error envelope."""

    return JSONResponse(
        status_code=status_code,
        content={"error": {"code": code, "message": message}},
    )


def _manager(request: Request) -> PatchManager | None:
    """Read the manager mounted by the application composition root."""

    manager = getattr(request.app.state, "patch_manager", None)
    return manager if isinstance(manager, PatchManager) else None


@router.post(
    "/runs/{run_id}/patch",
    response_model=PatchSubmission,
    status_code=202,
    tags=["patches"],
)
async def create_patch(
    run_id: str,
    patch_request: PatchRequest,
    request: Request,
) -> PatchSubmission | JSONResponse:
    """Queue guardrail generation/replay and return its patch identifier."""

    manager = _manager(request)
    if manager is None:
        return _error(503, "patcher_unavailable", "Patch service is not configured.")
    try:
        patch_id = await manager.create_patch(run_id, patch_request.model_id)
    except PatchRunNotFound as exc:
        return _error(404, "run_not_found", str(exc))
    except PatchConflict as exc:
        return _error(409, "patch_not_available", str(exc))
    return PatchSubmission(patch_id=patch_id)


@router.get(
    "/patches/{patch_id}",
    response_model=Patch,
    tags=["patches"],
)
async def get_patch(
    patch_id: str,
    request: Request,
) -> Patch | JSONResponse:
    """Return a queued, running, completed, or failed patch record."""

    manager = _manager(request)
    if manager is None:
        return _error(503, "patcher_unavailable", "Patch service is not configured.")
    patch = await manager.get_patch(patch_id)
    if patch is None:
        return _error(404, "patch_not_found", f"Patch {patch_id} was not found.")
    return patch


__all__ = ["PatchSubmission", "router"]
