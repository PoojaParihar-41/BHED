"""FastAPI application entry point and lifecycle wiring."""

import asyncio
import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from fastapi.responses import JSONResponse
from pydantic.json_schema import models_json_schema
from starlette.exceptions import HTTPException as StarletteHTTPException

from .api.routes import router
from .arena.coordinator import RunCoordinator
from .core.config import Settings, get_settings
from .core.structured_logging import configure_structured_logging
from .core.schemas import (
    ApiModel,
    Case,
    CasePage,
    CaseWithResults,
    CreateRunRequest,
    CreateRunResponse,
    ErrorResponse,
    ExportFormat,
    HealthResponse,
    IntegrityResponse,
    ModelInfo,
    OverallMetric,
    Patch,
    PatchRequest,
    ReplayResponse,
    Result,
    RunCancellationResponse,
    RunDetail,
    RunListItem,
    RunSummary,
)
from .gateway.factory import build_gateway
from .gateway.errors import ProviderError
from .gateway.registry import ModelRegistry
from .gateway.service import ProviderGateway
from .storage.repository import SQLiteRepository

logger = logging.getLogger(__name__)

CONTRACT_MODELS = [
    ApiModel,
    HealthResponse,
    ModelInfo,
    OverallMetric,
    Case,
    CreateRunRequest,
    CreateRunResponse,
    RunListItem,
    RunDetail,
    CaseWithResults,
    RunSummary,
    CasePage,
    IntegrityResponse,
    ReplayResponse,
    RunCancellationResponse,
    PatchRequest,
    Patch,
    ErrorResponse,
    Result,
]


def create_app(
    repository: SQLiteRepository | None = None,
    gateway: ProviderGateway | None = None,
    app_settings: Settings | None = None,
) -> FastAPI:
    """Build an app with optional repository/gateway injection for tests."""

    configure_structured_logging()
    settings = app_settings or get_settings()

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        if settings.mock_llm:
            logger.warning(
                "!!! MOCK_LLM=true: BHED is returning synthetic mock responses. "
                "MOCK DATA - NOT EVIDENCE. Do not present these results as real evaluations. !!!"
            )
        active_repository = repository or SQLiteRepository(settings.db_path)
        active_gateway = gateway or build_gateway(
            settings,
            ModelRegistry.from_settings(settings),
        )
        await asyncio.to_thread(active_repository.initialize)
        application.state.repository = active_repository
        application.state.gateway = active_gateway
        application.state.registry = active_gateway.registry
        coordinator = RunCoordinator(
            active_repository,
            active_gateway,
            settings,
        )
        application.state.run_coordinator = coordinator
        await coordinator.resume_incomplete_runs()
        try:
            yield
        finally:
            await coordinator.wait_for_tasks()
            await active_gateway.aclose()

    application = FastAPI(
        title="BHED API",
        description="Behavioral & Hallucination Evaluation Diagnostics API.",
        version="1.0.0",
        lifespan=lifespan,
    )
    application.state.settings = settings
    application.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:3000"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.include_router(router)

    @application.exception_handler(StarletteHTTPException)
    async def http_error_handler(
        request: Request,
        exc: StarletteHTTPException,
    ) -> JSONResponse:
        del request
        detail = exc.detail
        if isinstance(detail, dict):
            code = str(detail.get("code", "http_error"))
            message = str(detail.get("message", "Request failed."))
        else:
            code = "http_error"
            message = str(detail)
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": {"code": code, "message": message}},
            headers=exc.headers,
        )

    @application.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        del request
        first_error = exc.errors()[0] if exc.errors() else {}
        location = ".".join(str(part) for part in first_error.get("loc", ()))
        message = str(first_error.get("msg", "Invalid request."))
        if location:
            message = f"{location}: {message}"
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "validation_error",
                    "message": message,
                }
            },
        )

    @application.exception_handler(ProviderError)
    async def provider_error_handler(
        request: Request,
        exc: ProviderError,
    ) -> JSONResponse:
        del request
        return JSONResponse(
            status_code=502,
            content={
                "error": {
                    "code": exc.code,
                    "message": exc.message,
                }
            },
        )

    @application.exception_handler(Exception)
    async def unexpected_error_handler(
        request: Request,
        exc: Exception,
    ) -> JSONResponse:
        logger.error(
            "Unhandled API exception for %s %s",
            request.method,
            request.url.path,
            exc_info=(type(exc), exc, exc.__traceback__),
        )
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "internal_error",
                    "message": "An internal server error occurred.",
                }
            },
        )

    def custom_openapi() -> dict:
        """Include all current contract models in Swagger's schema catalog."""

        if application.openapi_schema:
            return application.openapi_schema
        schema = get_openapi(
            title=application.title,
            version=application.version,
            description=application.description,
            routes=application.routes,
        )
        _, definitions = models_json_schema(
            [(model, "validation") for model in CONTRACT_MODELS],
            ref_template="#/components/schemas/{model}",
        )
        component_schemas = schema.setdefault("components", {}).setdefault(
            "schemas", {}
        )
        component_schemas.update(definitions.get("$defs", {}))
        component_schemas["ExportFormat"] = {
            "title": "ExportFormat",
            "type": "string",
            "enum": [format.value for format in ExportFormat],
        }
        application.openapi_schema = schema
        return schema

    application.openapi = custom_openapi
    return application


app = create_app()
