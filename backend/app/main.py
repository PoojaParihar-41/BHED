"""FastAPI application entry point."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from pydantic.json_schema import models_json_schema

from .api.routes import router
from .core.config import get_settings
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
    Patch,
    PatchRequest,
    ReplayResponse,
    Result,
    RunDetail,
    RunListItem,
    RunSummary,
)

settings = get_settings()

app = FastAPI(
    title="BHED API",
    description="Behavioral & Hallucination Evaluation Diagnostics API.",
    version="1.0.0",
)
app.state.settings = settings
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router)

CONTRACT_MODELS = [
    ApiModel,
    HealthResponse,
    ModelInfo,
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
    PatchRequest,
    Patch,
    ErrorResponse,
    Result,
]


def custom_openapi() -> dict:
    """Include all current contract models in Swagger's schema catalog."""

    if app.openapi_schema:
        return app.openapi_schema
    schema = get_openapi(
        title=app.title,
        version=app.version,
        description=app.description,
        routes=app.routes,
    )
    _, definitions = models_json_schema(
        [(model, "validation") for model in CONTRACT_MODELS],
        ref_template="#/components/schemas/{model}",
    )
    component_schemas = schema.setdefault("components", {}).setdefault("schemas", {})
    component_schemas.update(definitions.get("$defs", {}))
    component_schemas["ExportFormat"] = {
        "title": "ExportFormat",
        "type": "string",
        "enum": [format.value for format in ExportFormat],
    }
    app.openapi_schema = schema
    return schema


app.openapi = custom_openapi
