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
        self._controls: dict[str, ProviderControls] = {}

    async def chat(
        self,
        model_id: str,
        messages: Sequence[ChatMessage | Mapping[str, str]],
        temperature: float,
        seed: int,
        max_tokens: int,
    ) -> ChatResponse:
        """Run one chat request; optionally retry against a configured fallback."""

        normalized_messages = [
            message
            if isinstance(message, ChatMessage)
            else ChatMessage.model_validate(message)
            for message in messages
        ]
        model = self._resolve_model(model_id)
        if not self.mock_llm and not self.registry.is_available(model_id):
            reason = self.registry.availability_reason(model_id) or "provider unavailable"
            raise ProviderError(
                model.provider,
                "missing_api_key",
                f"Model {model_id} is unavailable: {reason}.",
            )
        try:
            return await self._call_model(
                model, normalized_messages, temperature, seed, max_tokens
            )
        except ProviderError as exc:
            if exc.code != "rate_limited" or self.max_retries < 1:
                raise
            fallback_model = self._configured_fallback(model)
            if (
                fallback_model is None
                or fallback_model.provider == model.provider
                or not self.registry.is_available(fallback_model.model_id)
            ):
                raise
            logger.warning(
                "provider_rate_limit_fallback",
                extra={
                    "event": "provider_fallback",
                    "provider": model.provider,
                    "model_id": model.model_id,
                    "fallback_model_id": fallback_model.model_id,
                },
            )
            return await self._call_model(
                fallback_model, normalized_messages, temperature, seed, max_tokens
            )

    def _configured_fallback(self, primary: ModelDefinition) -> ModelDefinition | None:
        """Use the configured backup, or the next available different provider."""

        if self.fallback_model_id:
            try:
                fallback = self.registry.get(self.fallback_model_id)
            except KeyError:
                return None
            return fallback if fallback.model_id != primary.model_id else None
        return self.registry.fallback_model(primary.model_id)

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

    def _get_provider(self, provider_name: str) -> Provider:
        if self.mock_llm:
            return self.mock_provider
        try:
            return self.providers[provider_name]
        except KeyError as exc:
            raise ProviderError(
                provider_name,
                "provider_unavailable",
                f"No adapter is configured for {provider_name}.",
            ) from exc

    def _get_controls(self, model: ModelDefinition) -> ProviderControls:
        if model.provider not in self._controls:
            self._controls[model.provider] = ProviderControls(
                requests_per_minute=(
                    1_000_000
                    if self.mock_llm
                    else self.registry.provider_rpm_limit(model.provider)
                ),
                max_concurrency=min(
                    self.max_concurrency, self.provider_max_concurrency
                ),
            )
        return self._controls[model.provider]

    async def _call_model(
        self,
        model: ModelDefinition,
        messages: list[ChatMessage],
        temperature: float,
        seed: int,
        max_tokens: int,
    ) -> ChatResponse:
        provider = self._get_provider(model.provider)
        controls = self._get_controls(model)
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
