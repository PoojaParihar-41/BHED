"""Provider registry dispatch, retries, fallbacks, and shared request controls."""

import asyncio
import logging
from collections.abc import Mapping, Sequence

from .errors import ProviderError
from .limits import ProviderControls
from .mock import MockProvider
from .provider import ChatMessage, ChatResponse, Provider
from .registry import ModelDefinition, ModelRegistry

logger = logging.getLogger(__name__)


class ProviderGateway:
    """Unified chat facade with per-provider controls and mock-mode routing."""

    def __init__(
        self,
        registry: ModelRegistry,
        providers: Mapping[str, Provider],
        mock_provider: Provider | None = None,
        *,
        mock_llm: bool = True,
        max_retries: int = 3,
        retry_backoff_seconds: float = 0.5,
        max_concurrency: int = 4,
        provider_max_concurrency: int = 2,
        fallback_model_id: str | None = None,
    ) -> None:
        self.registry = registry
        self.providers = dict(providers)
        self.mock_provider = mock_provider or MockProvider()
        self.mock_llm = mock_llm
        self.max_retries = max_retries
        self.retry_backoff_seconds = retry_backoff_seconds
        self.max_concurrency = max_concurrency
        self.provider_max_concurrency = provider_max_concurrency
        self.fallback_model_id = fallback_model_id
        self._controls: dict[tuple[str, bool], ProviderControls] = {}

    async def chat(
        self,
        model_id: str,
        messages: Sequence[ChatMessage | Mapping[str, str]],
        temperature: float,
        seed: int,
        max_tokens: int,
        *,
        fallback_model_ids: Sequence[str] | None = None,
        mock_llm: bool | None = None,
    ) -> ChatResponse:
        """Retry transient errors, then try ordered cross-provider fallbacks."""

        use_mock = self.mock_llm if mock_llm is None else mock_llm
        normalized_messages = [
            message
            if isinstance(message, ChatMessage)
            else ChatMessage.model_validate(message)
            for message in messages
        ]
        model = self._resolve_model(model_id)
        if not use_mock and not self.registry.is_available(model_id):
            reason = self.registry.availability_reason(model_id) or "provider unavailable"
            raise ProviderError(
                model.provider,
                "missing_api_key",
                f"Model {model_id} is unavailable: {reason}.",
            )
        try:
            response = await self._call_model(
                model,
                normalized_messages,
                temperature,
                seed,
                max_tokens,
                mock_llm=use_mock,
            )
            return response.model_copy(update={"model_id_used": model.model_id})
        except ProviderError as primary_error:
            if not primary_error.retryable or self.max_retries < 1:
                raise
            last_error = primary_error
            for fallback_model in self._configured_fallbacks(
                model,
                fallback_model_ids,
                mock_llm=use_mock,
            ):
                if (
                    fallback_model.provider == model.provider
                    or not self.registry.is_available(fallback_model.model_id)
                ):
                    continue
                logger.warning(
                    "provider_retry_exhausted_fallback",
                    extra={
                        "event": "provider_fallback",
                        "provider": model.provider,
                        "model_id": model.model_id,
                        "fallback_model_id": fallback_model.model_id,
                        "status_code": primary_error.status_code,
                    },
                )
                try:
                    response = await self._call_model(
                        fallback_model,
                        normalized_messages,
                        temperature,
                        seed,
                        max_tokens,
                        mock_llm=use_mock,
                    )
                    return response.model_copy(
                        update={"model_id_used": fallback_model.model_id}
                    )
                except ProviderError as fallback_error:
                    last_error = fallback_error
            raise last_error

    def _configured_fallbacks(
        self,
        primary: ModelDefinition,
        fallback_model_ids: Sequence[str] | None,
        *,
        mock_llm: bool,
    ) -> list[ModelDefinition]:
        """Resolve the caller's ordered candidates or configured provider backups."""

        if fallback_model_ids is not None:
            models: list[ModelDefinition] = []
            seen = {primary.model_id}
            for model_id in fallback_model_ids:
                if model_id in seen:
                    continue
                seen.add(model_id)
                try:
                    fallback = self.registry.get(model_id)
                except KeyError:
                    continue
                if (
                    fallback.provider != primary.provider
                    and (mock_llm or self.registry.is_available(fallback.model_id))
                ):
                    models.append(fallback)
            return models
        if self.fallback_model_id:
            try:
                fallback = self.registry.get(self.fallback_model_id)
            except KeyError:
                return []
            if (
                fallback.model_id != primary.model_id
                and fallback.provider != primary.provider
                and (mock_llm or self.registry.is_available(fallback.model_id))
            ):
                return [fallback]
        return []

    async def aclose(self) -> None:
        """Close all configured adapters and the mock provider."""

        seen: set[int] = set()
        for provider in [*self.providers.values(), self.mock_provider]:
            if id(provider) not in seen:
                seen.add(id(provider))
                await provider.aclose()

    def _resolve_model(self, model_id: str) -> ModelDefinition:
        try:
            return self.registry.get(model_id)
        except KeyError as exc:
            raise ProviderError(
                "registry", "unknown_model", str(exc)
            ) from exc

    def _get_provider(self, provider_name: str, *, mock_llm: bool) -> Provider:
        if mock_llm:
            return self.mock_provider
        try:
            return self.providers[provider_name]
        except KeyError as exc:
            raise ProviderError(
                provider_name,
                "provider_unavailable",
                f"No adapter is configured for {provider_name}.",
            ) from exc

    def _get_controls(
        self,
        model: ModelDefinition,
        *,
        mock_llm: bool,
    ) -> ProviderControls:
        key = (model.provider, mock_llm)
        if key not in self._controls:
            self._controls[key] = ProviderControls(
                requests_per_minute=(
                    1_000_000
                    if mock_llm
                    else self.registry.provider_rpm_limit(model.provider)
                ),
                max_concurrency=min(
                    self.max_concurrency, self.provider_max_concurrency
                ),
            )
        return self._controls[key]

    async def _call_model(
        self,
        model: ModelDefinition,
        messages: list[ChatMessage],
        temperature: float,
        seed: int,
        max_tokens: int,
        *,
        mock_llm: bool,
    ) -> ChatResponse:
        provider = self._get_provider(model.provider, mock_llm=mock_llm)
        controls = self._get_controls(model, mock_llm=mock_llm)
        for attempt in range(self.max_retries + 1):
            try:
                async with controls.semaphore:
                    await controls.rate_limiter.acquire()
                    return await provider.chat(
                        model.upstream_model_id,
                        messages,
                        temperature,
                        seed,
                        max_tokens,
                    )
            except ProviderError as exc:
                if not exc.retryable or attempt >= self.max_retries:
                    raise
                delay = exc.retry_after_seconds
                if delay is None:
                    delay = self.retry_backoff_seconds * (2**attempt)
                await asyncio.sleep(delay)
        raise AssertionError("Retry loop exited unexpectedly.")
