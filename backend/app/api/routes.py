"""System, model-registry, and run-management API routes."""

import asyncio
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request, Response, status

from ..core.schemas import (
    AttackType,
    CasePage,
    CaseWithResults,
    CreateRunRequest,
    CreateRunResponse,
    ExportFormat,
    HealthResponse,
    IntegrityResponse,
    ModelInfo,
    ReplayResponse,
    RunCancellationResponse,
    RunDetail,
    RunListItem,
    RunSummary,
    Verdict,
)
from ..core.summary import SummaryCacheKey, build_run_summary, summary_cache
from ..storage.exports import serialize_csv_export, serialize_json_export

router = APIRouter(prefix="/api")


async def _repository_call(request: Request, method: str, *args: Any, **kwargs: Any) -> Any:
    """Run synchronous SQLite repository work outside the event loop."""

    repository = request.app.state.repository
    return await asyncio.to_thread(getattr(repository, method), *args, **kwargs)


@router.get("/health", response_model=HealthResponse, tags=["system"])
async def health(request: Request) -> HealthResponse:
    """Return a lightweight liveness response."""

    return HealthResponse(
        status="ok",
        mock_llm=request.app.state.settings.mock_llm,
    )


@router.get("/models", response_model=list[ModelInfo], tags=["models"])
async def get_models(request: Request) -> list[ModelInfo]:
    """List selectable models configured in this app's registry."""

    return request.app.state.registry.list_models()


@router.post(
    "/runs",
    response_model=CreateRunResponse,
    status_code=status.HTTP_202_ACCEPTED,
    tags=["runs"],
)
async def create_run(
    config: CreateRunRequest,
    request: Request,
) -> CreateRunResponse:
    """Queue a run and return immediately with its identifier."""

    try:
        run_id = await request.app.state.run_coordinator.submit(config)
    except ValueError as exc:
        code = "model_unavailable" if "unavailable:" in str(exc) else "unknown_model"
        raise HTTPException(
            status_code=422,
            detail={"code": code, "message": str(exc)},
        ) from exc
    return CreateRunResponse(run_id=run_id)


@router.get("/runs", response_model=list[RunListItem], tags=["runs"])
async def list_runs(request: Request) -> list[RunListItem]:
    """List recent runs, newest first."""

    return await _repository_call(request, "list_runs")


@router.get("/runs/{run_id}", response_model=RunDetail, tags=["runs"])
async def get_run(run_id: str, request: Request) -> RunDetail:
    """Return run configuration, lifecycle state, and progress counters."""

    run = await _repository_call(request, "get_run", run_id)
    if run is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "run_not_found", "message": f"Run {run_id} was not found."},
        )
    return run


@router.get(
    "/runs/{run_id}/summary",
    response_model=RunSummary,
    response_model_exclude_none=True,
    tags=["runs"],
)
async def get_run_summary(run_id: str, request: Request) -> RunSummary:
    """Return cached or freshly computed pair-aware metrics for a live run."""

    revision = await _repository_call(request, "get_summary_revision", run_id)
    if revision is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "run_not_found", "message": f"Run {run_id} was not found."},
        )
    cache_key: SummaryCacheKey = (run_id, *revision)
    cached = summary_cache.get(cache_key)
    if cached is not None:
        return cached

    snapshot = await _repository_call(request, "get_summary_snapshot", run_id)
    if snapshot is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "run_not_found", "message": f"Run {run_id} was not found."},
        )
    snapshot_key: SummaryCacheKey = (run_id, *snapshot.revision)
    cached_snapshot = summary_cache.get(snapshot_key)
    if cached_snapshot is not None:
        return cached_snapshot
    summary = build_run_summary(
        run_id,
        snapshot.run.config,
        snapshot.cases,
        snapshot.results,
    )
    summary_cache.set(snapshot_key, summary)
    return summary


@router.get("/runs/{run_id}/cases", response_model=CasePage, tags=["runs"])
async def list_run_cases(
    run_id: str,
    request: Request,
    model: str | None = None,
    verdict: Verdict | None = None,
    attack_type: AttackType | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> CasePage:
    """List filtered cases; counterfactual pairs remain grouped on one page."""

    run = await _repository_call(request, "get_run", run_id)
    if run is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "run_not_found", "message": f"Run {run_id} was not found."},
        )
    return await _repository_call(
        request,
        "list_cases",
        run_id,
        model_id=model,
        verdict=verdict,
        attack_type=attack_type.value if attack_type else None,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/runs/{run_id}/cases/{case_id}",
    response_model=CaseWithResults,
    tags=["runs"],
)
async def get_run_case(
    run_id: str,
    case_id: str,
    request: Request,
) -> CaseWithResults:
    """Return one case, its model results, and its paired variant if present."""

    case = await _repository_call(request, "get_case", run_id, case_id)
    if case is None:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "case_not_found",
                "message": f"Case {case_id} was not found in run {run_id}.",
            },
        )
    return case




@router.get(
    "/runs/{run_id}/export",
    tags=["runs"],
    responses={
        200: {
            "content": {
                "application/json": {},
                "text/csv": {},
            }
        }
    },
)
async def export_run(
    run_id: str,
    request: Request,
    format: ExportFormat = ExportFormat.json,
) -> Response:
    """Download a JSON audit bundle or a UTF-8-BOM spreadsheet CSV."""

    export_data = await _repository_call(request, "get_export_data", run_id)
    if export_data is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "run_not_found", "message": f"Run {run_id} was not found."},
        )
    if format == ExportFormat.csv:
        return Response(
            content=serialize_csv_export(export_data),
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="bhed-{run_id}.csv"'
            },
        )
    return Response(
        content=serialize_json_export(export_data),
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="bhed-{run_id}.json"'
        },
    )


@router.get(
    "/runs/{run_id}/integrity",
    response_model=IntegrityResponse,
    tags=["runs"],
)
async def get_run_integrity(
    run_id: str,
    request: Request,
) -> IntegrityResponse:
    """Recompute and report the run's result hash chain."""

    integrity = await _repository_call(request, "get_integrity", run_id)
    if integrity is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "run_not_found", "message": f"Run {run_id} was not found."},
        )
    return integrity


@router.post(
    "/runs/{run_id}/replay",
    response_model=ReplayResponse,
    status_code=status.HTTP_202_ACCEPTED,
    tags=["runs"],
)
async def replay_run(
    run_id: str,
    request: Request,
) -> ReplayResponse:
    """Queue a new run with the original config and stored case content."""

    try:
        replay_run_id = await request.app.state.run_coordinator.replay(run_id)
    except KeyError as exc:
        raise HTTPException(
            status_code=404,
            detail={"code": "run_not_found", "message": f"Run {run_id} was not found."},
        ) from exc
    return ReplayResponse(run_id=replay_run_id)
@router.post(
    "/runs/{run_id}/cancel",
    response_model=RunCancellationResponse,
    tags=["runs"],
)
async def cancel_run(
    run_id: str,
    request: Request,
) -> RunCancellationResponse:
    """Stop an active run; the existing run-state contract records it as failed."""

    cancellation = await request.app.state.run_coordinator.cancel(run_id)
    if cancellation is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "run_not_found", "message": f"Run {run_id} was not found."},
        )
    return cancellation
