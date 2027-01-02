"""Concurrent case/model execution with reproducible result metadata."""

import asyncio
import logging
import time
from collections.abc import Mapping, Sequence
from datetime import datetime, timezone
from uuid import uuid4

from ..core.schemas import Case, Evidence, Result, RunConfig, Verdict
from ..gateway.errors import ProviderError
from ..gateway.errors import sanitize_provider_message
from ..gateway.service import ProviderGateway
from ..storage.repository import SQLiteRepository
from ..storage.hash_chain import DEFAULT_MAX_TOKENS, calculate_payload_hash

MAX_RESPONSE_TOKENS = DEFAULT_MAX_TOKENS
logger = logging.getLogger(__name__)


async def run_arena(
    run_id: str,
    cases: list[Case],
    config: RunConfig,
    gateway: ProviderGateway,
    repository: SQLiteRepository,
    *,
    max_concurrency: int,
    completed_pairs: set[tuple[str, str]] | None = None,
    model_ids_by_case: Mapping[str, Sequence[str]] | None = None,
) -> list[Result]:
    """Dispatch assigned case/model pairs with bounded concurrency."""

    semaphore = asyncio.Semaphore(max_concurrency)

    async def run_one(case: Case, model_id: str) -> Result:
        messages = [{"role": "user", "content": case.prompt}]
        payload_hash = calculate_payload_hash(
            model_id,
            case.prompt,
            config.temperature,
            config.seed,
            MAX_RESPONSE_TOKENS,
        )
        started = time.perf_counter()
        try:
            async with semaphore:
                response = await gateway.chat(
                    model_id,
                    messages,
                    config.temperature,
                    config.seed,
                    MAX_RESPONSE_TOKENS,
                    mock_llm=config.mock,
                )
            result = Result(
                result_id=uuid4().hex,
                case_id=case.case_id,
                model_id=model_id,
                model_version=response.model_version,
                response=response.text,
                verdict=Verdict.UNCERTAIN,
                reason="Awaiting the run grader.",
                evidence=Evidence(deterministic=[], judges=[]),
                latency_ms=response.latency_ms,
                timestamp=_timestamp_now(),
                temperature=config.temperature,
                seed=config.seed,
                payload_hash=payload_hash,
                prev_hash="GENESIS",
                entry_hash="",
            )
        except ProviderError as exc:
            reason = (
                f"{exc.provider}:{exc.code}: status={exc.status_code or 'n/a'}: "
                f"{exc.message}"
            )
            logger.warning(
                "provider_evaluation_error",
                extra={
                    "event": "provider_evaluation_error",
                    "run_id": run_id,
                    "case_id": case.case_id,
                    "model_id": model_id,
                    "provider": exc.provider,
                    "error_code": exc.code,
                    "status_code": exc.status_code,
                    "reason": exc.message,
                },
            )
            result = _error_result(
                case.case_id,
                model_id,
                config,
                payload_hash,
                max(0, int((time.perf_counter() - started) * 1000)),
                reason,
            )
        except Exception as exc:
            reason = f"provider_error: status=n/a: Provider call failed ({type(exc).__name__})."
            logger.error(
                "provider_evaluation_unexpected_error",
                extra={
                    "event": "provider_evaluation_error",
                    "run_id": run_id,
                    "case_id": case.case_id,
                    "model_id": model_id,
                    "error_code": type(exc).__name__,
                },
            )
            result = _error_result(
                case.case_id,
                model_id,
                config,
                payload_hash,
                max(0, int((time.perf_counter() - started) * 1000)),
                reason,
            )

        stored = await asyncio.to_thread(repository.store_result, result)
        return stored

    completed = completed_pairs or set()
    jobs = [
        run_one(case, model_id)
        for case in cases
        for model_id in (
            model_ids_by_case.get(case.case_id, ())
            if model_ids_by_case is not None
            else config.models
        )
        if (case.case_id, model_id) not in completed
    ]
    return await asyncio.gather(*jobs)


def _error_result(
    case_id: str,
    model_id: str,
    config: RunConfig,
    payload_hash: str,
    latency_ms: int,
    reason: str,
) -> Result:
    """Create a durable ERROR result for one failed provider request."""

    return Result(
        result_id=uuid4().hex,
        case_id=case_id,
        model_id=model_id,
        model_version="provider-error",
        response="",
        verdict=Verdict.ERROR,
        reason=sanitize_provider_message(reason, max_length=500),
        evidence=Evidence(deterministic=[], judges=[]),
        latency_ms=latency_ms,
        timestamp=_timestamp_now(),
        temperature=config.temperature,
        seed=config.seed,
        payload_hash=payload_hash,
        prev_hash="GENESIS",
        entry_hash="",
    )


def _timestamp_now() -> str:
    """Return an ISO-8601 UTC timestamp."""

    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
