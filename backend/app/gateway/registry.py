"""Typed, environment-overridable registry for selectable provider models."""

from collections.abc import Iterator
from functools import lru_cache
import logging
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, PositiveInt, TypeAdapter

from ..core.config import Settings, get_settings
from ..core.schemas import ModelInfo

ProviderName = Literal["groq", "gemini", "openrouter", "cerebras", "mistral"]
logger = logging.getLogger(__name__)
PROVIDER_KEY_NAMES = {
    "groq": "GROQ_API_KEY",
    "gemini": "GOOGLE_API_KEY",
    "openrouter": "OPENROUTER_API_KEY",
    "cerebras": "CEREBRAS_API_KEY",
    "mistral": "MISTRAL_API_KEY",
}

DEFAULT_MODELS: list[dict[str, str | bool | int]] = [
    {
        "model_id": "groq/llama-3.3-70b-versatile",
        "provider": "groq",
        "upstream_model_id": "llama-3.3-70b-versatile",
        "label": "Groq Llama 3.3 70B",
        "is_target": True,
        "rpm_limit": 30,
    },
    {
        "model_id": "gemini-2.0-flash",
        "provider": "gemini",
        "upstream_model_id": "gemini-2.0-flash",
        "label": "Google Gemini 2.0 Flash",
        "is_target": True,
        "rpm_limit": 15,
    },
    {
        "model_id": "openrouter/qwen3-14b-free",
        "provider": "openrouter",
        "upstream_model_id": "qwen/qwen3-14b:free",
        "label": "OpenRouter Qwen 3 14B (free)",
        "is_target": False,
        "rpm_limit": 20,
    },
    {
        "model_id": "cerebras/llama-3.3-70b",
        "provider": "cerebras",
        "upstream_model_id": "llama-3.3-70b",
        "label": "Cerebras Llama 3.3 70B",
        "is_target": False,
        "rpm_limit": 30,
    },
    {
        "model_id": "mistral/mistral-small-latest",
        "provider": "mistral",
        "upstream_model_id": "mistral-small-latest",
        "label": "Mistral Small",
        "is_target": False,
        "rpm_limit": 5,
    },
]


class ModelDefinition(BaseModel):
    """Internal model registry entry including provider-specific model ID."""

    model_config = ConfigDict(extra="forbid")

    model_id: str = Field(min_length=1)
    provider: ProviderName
    upstream_model_id: str = Field(min_length=1)
    label: str = Field(min_length=1)
    is_target: bool
    rpm_limit: PositiveInt

    def public_model(self) -> ModelInfo:
        """Project an internal entry onto the public API contract."""

        return ModelInfo(
            model_id=self.model_id,
            provider=self.provider,
            label=self.label,
            is_target=self.is_target,
        )


class ModelRegistry:
    """Validated lookup table used by the API and provider gateway."""

    def __init__(
        self,
        models: list[ModelDefinition],
        *,
        mock_llm: bool = True,
        provider_keys: dict[str, str | None] | None = None,
    ) -> None:
        if not models:
            raise ValueError("The model registry must contain at least one model.")
        ids = [model.model_id for model in models]
        if len(ids) != len(set(ids)):
            raise ValueError("Model registry model_id values must be unique.")
        self._models = {model.model_id: model for model in models}
        self.mock_llm = mock_llm
        keys = provider_keys or {}
        self._unavailable: dict[str, str] = {}
        if not mock_llm:
            for model in models:
                key_name = PROVIDER_KEY_NAMES[model.provider]
                if not keys.get(model.provider):
                    reason = f"missing {key_name}"
                    self._unavailable[model.model_id] = reason
                    logger.warning(
                        "model_hidden_missing_provider_key",
                        extra={
                            "event": "model_unavailable",
                            "model_id": model.model_id,
                            "provider": model.provider,
                            "reason": reason,
                        },
                    )

    @classmethod
    def from_settings(cls, settings: Settings) -> "ModelRegistry":
        """Load JSON model overrides or the checked-in free-tier defaults."""

        if settings.model_registry_json:
            models = TypeAdapter(list[ModelDefinition]).validate_json(
                settings.model_registry_json
            )
        else:
            models = TypeAdapter(list[ModelDefinition]).validate_python(DEFAULT_MODELS)
        provider_keys = {
            "groq": settings.groq_api_key,
            "gemini": settings.google_api_key,
            "openrouter": settings.openrouter_api_key,
            "cerebras": settings.cerebras_api_key,
            "mistral": settings.mistral_api_key,
        }
        return cls(models, mock_llm=settings.mock_llm, provider_keys=provider_keys)

    def get(self, model_id: str) -> ModelDefinition:
        """Resolve a public model ID or raise a clear lookup error."""

        try:
            return self._models[model_id]
        except KeyError as exc:
            raise KeyError(f"Unknown model_id: {model_id}") from exc

    def list_models(self) -> list[ModelInfo]:
        """Return only selectable models; mock mode does not require provider keys."""

        return [
            model.public_model()
            for model in self._models.values()
            if model.model_id not in self._unavailable
        ]

    def is_available(self, model_id: str) -> bool:
        """Whether the provider has credentials or all models are mocked."""

        return model_id in self._models and model_id not in self._unavailable

    def availability_reason(self, model_id: str) -> str | None:
        """Return the safe reason a registered model is hidden/unselectable."""

        return self._unavailable.get(model_id)

    @property
    def unavailable_models(self) -> dict[str, str]:
        """Copy the model-to-reason flags for diagnostics and readiness checks."""

        return dict(self._unavailable)

    def provider_rpm_limit(self, provider: str) -> int:
        """Use the most conservative RPM limit for a provider's models."""

        limits = [
            model.rpm_limit
            for model in self._models.values()
            if model.provider == provider
        ]
        return min(limits) if limits else 1

    def __iter__(self) -> Iterator[ModelDefinition]:
        """Iterate internal model definitions in configured order."""

        return iter(self._models.values())


@lru_cache
def get_model_registry() -> ModelRegistry:
    """Return the process-wide registry configured through application settings."""

    return ModelRegistry.from_settings(get_settings())
