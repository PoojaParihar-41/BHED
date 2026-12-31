"""Typed, environment-overridable registry for selectable provider models."""

import json
import logging
from collections.abc import Iterator
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, PositiveInt, TypeAdapter

from ..core.config import Settings, get_settings
from ..core.schemas import ModelInfo

ProviderName = Literal["groq", "gemini", "openrouter", "mistral"]
logger = logging.getLogger(__name__)
PROVIDER_KEY_NAMES = {
    "groq": "GROQ_API_KEY",
    "gemini": "GOOGLE_API_KEY",
    "openrouter": "OPENROUTER_API_KEY",
    "mistral": "MISTRAL_API_KEY",
}
DEFAULT_REGISTRY_PATH = (
    Path(__file__).resolve().parents[3] / "backend" / "data" / "models.json"
)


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
        for model in models:
            if (
                not mock_llm
                and model.provider == "openrouter"
                and not model.upstream_model_id.endswith(":free")
            ):
                reason = "OpenRouter model ID must end in :free"
                self._unavailable[model.model_id] = reason
                logger.warning(
                    "openrouter_paid_model_disabled",
                    extra={
                        "event": "model_unavailable",
                        "model_id": model.model_id,
                        "provider": model.provider,
                        "reason": reason,
                    },
                )
            if not mock_llm and model.model_id not in self._unavailable:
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
            raw_models = json.loads(settings.model_registry_json)
        else:
            with DEFAULT_REGISTRY_PATH.open(encoding="utf-8") as source:
                raw_models = json.load(source)
        models = TypeAdapter(list[ModelDefinition]).validate_python(raw_models)
        provider_keys = {
            "groq": settings.groq_api_key,
            "gemini": settings.google_api_key,
            "openrouter": settings.openrouter_api_key,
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

    def fallback_model(self, model_id: str) -> ModelDefinition | None:
        """Select the next available model from a different provider."""

        fallbacks = self.fallback_models(model_id)
        return fallbacks[0] if fallbacks else None

    def fallback_models(self, model_id: str) -> list[ModelDefinition]:
        """Return available cross-provider fallbacks in registry priority order."""

        primary = self.get(model_id)
        return [
            model
            for model in self._models.values()
            if model.provider != primary.provider
            and self.is_available(model.model_id)
        ]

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
