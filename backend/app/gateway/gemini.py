"""Google Gemini generateContent REST adapter."""

import time
from typing import Any
from urllib.parse import quote

import httpx

from .errors import ProviderError
from .openai_compatible import _http_error
from .provider import ChatMessage, ChatResponse, Provider


class GeminiProvider(Provider):
    """Adapter for the Google AI Studio ``generateContent`` REST API."""

    provider_name = "gemini"
    base_url = "https://generativelanguage.googleapis.com/v1beta"

    def __init__(
        self,
        api_key: str | None,
        *,
        timeout_seconds: float = 30.0,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.api_key = api_key
        self.timeout_seconds = timeout_seconds
        self._client = client
        self._owns_client = client is None

    @property
    def client(self) -> httpx.AsyncClient:
        """Lazily create a reusable HTTP client."""

        if self._client is None:
            self._client = httpx.AsyncClient(timeout=self.timeout_seconds)
        return self._client

    async def chat(
        self,
        model_id: str,
        messages: list[ChatMessage],
        temperature: float,
        seed: int,
        max_tokens: int,
    ) -> ChatResponse:
        """Call Gemini's model-specific ``generateContent`` endpoint."""

        if not self.api_key:
            raise ProviderError(
                self.provider_name,
                "missing_api_key",
                "No API key is configured for Gemini.",
            )
        contents: list[dict[str, Any]] = []
        system_parts: list[str] = []
        for message in messages:
            if message.role == "system":
                system_parts.append(message.content)
            else:
                role = "model" if message.role == "assistant" else "user"
                contents.append({"role": role, "parts": [{"text": message.content}]})
        if not contents:
            raise ProviderError(
                self.provider_name,
                "invalid_request",
                "Gemini requires at least one user or assistant message.",
            )
        payload: dict[str, Any] = {
            "contents": contents,
            "generationConfig": {
                "temperature": temperature,
                "seed": seed,
                "maxOutputTokens": max_tokens,
            },
        }
        if system_parts:
            payload["systemInstruction"] = {
                "parts": [{"text": "\n".join(system_parts)}]
            }
        url = (
            f"{self.base_url}/models/{quote(model_id, safe='-._')}:generateContent"
        )
        started = time.perf_counter()
        try:
            response = await self.client.post(
                url,
                headers={
                    "x-goog-api-key": self.api_key,
                    "Content-Type": "application/json",
                },
                json=payload,
            )
        except httpx.TimeoutException as exc:
            raise ProviderError(
                self.provider_name,
                "timeout",
                "Provider request timed out.",
                retryable=True,
            ) from exc
        except httpx.RequestError as exc:
            raise ProviderError(
                self.provider_name,
                "network_error",
                "Provider request failed before receiving a response.",
                retryable=True,
            ) from exc
        if response.is_error:
            raise _http_error(self.provider_name, response, secret=self.api_key)
        try:
            body = response.json()
            parts = body["candidates"][0]["content"]["parts"]
            text = "".join(
                part["text"] for part in parts if isinstance(part.get("text"), str)
            )
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ProviderError(
                self.provider_name,
                "invalid_response",
                "Gemini response did not contain generated text.",
                status_code=response.status_code,
            ) from exc
        if not text:
            raise ProviderError(
                self.provider_name,
                "empty_response",
                "Gemini returned an empty completion.",
                status_code=response.status_code,
            )
        return ChatResponse(
            text=text,
            model_version=str(body.get("modelVersion") or model_id),
            latency_ms=max(0, int((time.perf_counter() - started) * 1000)),
            usage=_normalize_gemini_usage(body.get("usageMetadata")),
        )

    async def aclose(self) -> None:
        """Close only clients created by this adapter."""

        if self._owns_client and self._client is not None:
            await self._client.aclose()
            self._client = None


def _normalize_gemini_usage(value: Any) -> dict[str, int]:
    """Map Gemini token counters to the gateway's common usage vocabulary."""

    if not isinstance(value, dict):
        return {}
    names = {
        "promptTokenCount": "prompt_tokens",
        "candidatesTokenCount": "completion_tokens",
        "totalTokenCount": "total_tokens",
    }
    return {
        normalized: int(value[original])
        for original, normalized in names.items()
        if isinstance(value.get(original), (int, float)) and value[original] >= 0
    }
