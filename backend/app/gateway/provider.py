"""Typed abstract contract shared by all language-model providers."""

from abc import ABC, abstractmethod
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, NonNegativeInt


class ChatMessage(BaseModel):
    """One role-tagged message in a chat request."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["system", "user", "assistant"]
    content: str


class ChatResponse(BaseModel):
    """Normalized provider response consumed by the evaluation engine."""

    model_config = ConfigDict(extra="forbid")

    text: str
    model_version: str
    latency_ms: NonNegativeInt
    usage: dict[str, NonNegativeInt] = Field(default_factory=dict)
    model_id_used: str | None = None


class Provider(ABC):
    """Abstract async chat provider interface."""

    provider_name: str

    @abstractmethod
    async def chat(
        self,
        model_id: str,
        messages: list[ChatMessage],
        temperature: float,
        seed: int,
        max_tokens: int,
    ) -> ChatResponse:
        """Generate one response and normalize it to ``ChatResponse``."""

    async def aclose(self) -> None:
        """Release provider resources, if any."""

