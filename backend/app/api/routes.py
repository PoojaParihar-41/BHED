"""Initial public API routes."""

from fastapi import APIRouter

from ..core.schemas import HealthResponse, ModelInfo

router = APIRouter(prefix="/api")

AVAILABLE_MODELS = [
    ModelInfo(
        model_id="mock-groq-llama-3.3-70b",
        provider="mock",
        label="Mock Llama 3.3 70B",
        is_target=True,
    ),
    ModelInfo(
        model_id="mock-gemini-2.0-flash",
        provider="mock",
        label="Mock Gemini 2.0 Flash",
        is_target=True,
    ),
    ModelInfo(
        model_id="mock-openrouter-qwen3",
        provider="mock",
        label="Mock Qwen 3",
        is_target=False,
    ),
]


@router.get("/health", response_model=HealthResponse, tags=["system"])
async def health() -> HealthResponse:
    """Return a lightweight liveness response."""

    return HealthResponse(status="ok")


@router.get("/models", response_model=list[ModelInfo], tags=["models"])
async def get_models() -> list[ModelInfo]:
    """List selectable models without exposing provider credentials."""

    return AVAILABLE_MODELS
