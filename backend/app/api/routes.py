"""Initial public API routes."""

from fastapi import APIRouter

from ..core.schemas import HealthResponse, ModelInfo
from ..gateway.registry import get_model_registry

router = APIRouter(prefix="/api")


@router.get("/health", response_model=HealthResponse, tags=["system"])
async def health() -> HealthResponse:
    """Return a lightweight liveness response."""

    return HealthResponse(status="ok")


@router.get("/models", response_model=list[ModelInfo], tags=["models"])
async def get_models() -> list[ModelInfo]:
    """List selectable models without exposing provider credentials."""

    return get_model_registry().list_models()
