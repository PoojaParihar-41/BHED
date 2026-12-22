"""Factory for the process-wide provider gateway."""

from functools import lru_cache

from ..core.config import Settings, get_settings
from .gemini import GeminiProvider
from .openai_compatible import (
    CerebrasProvider,
    GroqProvider,
    MistralProvider,
    OpenRouterProvider,
)
from .registry import ModelRegistry
from .service import ProviderGateway


def build_gateway(settings: Settings, registry: ModelRegistry) -> ProviderGateway:
    """Create provider adapters and apply settings to a gateway instance."""

    timeout = settings.http_timeout_seconds
    return ProviderGateway(
        registry=registry,
        providers={
            "groq": GroqProvider(
                settings.groq_api_key, timeout_seconds=timeout
            ),
            "gemini": GeminiProvider(
                settings.google_api_key, timeout_seconds=timeout
            ),
            "openrouter": OpenRouterProvider(
                settings.openrouter_api_key, timeout_seconds=timeout
            ),
            "cerebras": CerebrasProvider(
                settings.cerebras_api_key, timeout_seconds=timeout
            ),
            "mistral": MistralProvider(
                settings.mistral_api_key, timeout_seconds=timeout
            ),
        },
        mock_llm=settings.mock_llm,
        max_retries=settings.max_provider_retries,
        retry_backoff_seconds=settings.retry_backoff_seconds,
        max_concurrency=settings.max_concurrency,
        provider_max_concurrency=settings.provider_max_concurrency,
        fallback_model_id=settings.fallback_model_id,
    )


@lru_cache
def get_provider_gateway() -> ProviderGateway:
    """Return one reusable gateway configured from the current environment."""

    settings = get_settings()
    return build_gateway(settings, ModelRegistry.from_settings(settings))
