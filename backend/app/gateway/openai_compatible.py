"""HTTP adapter for OpenAI-compatible provider APIs."""

import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any

import httpx

from .errors import ProviderError, sanitize_provider_message
from .provider import ChatMessage, ChatResponse, Provider


class OpenAICompatibleProvider(Provider):
    """Provider adapter for chat-completions compatible HTTP APIs."""

    def __init__(
        self,
        provider_name: str,
        base_url: str,
        api_key: str | None,
        *,
        timeout_seconds: float = 30.0,
        client: httpx.AsyncClient | None = None,
        extra_headers: dict[str, str] | None = None,
        seed_parameter: str = "seed",
    ) -> None:
        self.provider_name = provider_name
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.timeout_seconds = timeout_seconds
        self._client = client
        self._owns_client = client is None
        self.extra_headers = extra_headers or {}
        self.seed_parameter = seed_parameter

    @property
    def client(self) -> httpx.AsyncClient:
        """Lazily create a reusable HTTP client."""

        if self._client is None:
            self._client = httpx.AsyncClient(timeout=self.timeout_seconds)
        return self._client

    async def _post_json(self, url: str, payload: dict[str, Any]) -> dict[str, Any]:
        if not self.api_key:
            raise ProviderError(
                self.provider_name,
                "missing_api_key",
                f"No API key is configured for {self.provider_name}.",
            )
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            **self.extra_headers,
        }
        try:
            response = await self.client.post(url, headers=headers, json=payload)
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
        except ValueError as exc:
            raise ProviderError(
                self.provider_name,
                "invalid_response",
                "Provider returned malformed JSON.",
                status_code=response.status_code,
            ) from exc
        if not isinstance(body, dict):
            raise ProviderError(
                self.provider_name,
                "invalid_response",
                "Provider returned an unexpected response shape.",
                status_code=response.status_code,
            )
        return body

    async def chat(
        self,
        model_id: str,
        messages: list[ChatMessage],
        temperature: float,
        seed: int,
        max_tokens: int,
    ) -> ChatResponse:
        """Call the provider's ``/chat/completions`` endpoint."""

        started = time.perf_counter()
        payload = {
            "model": model_id,
            "messages": [message.model_dump() for message in messages],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        payload[self.seed_parameter] = seed
        body = await self._post_json(
            f"{self.base_url}/chat/completions",
            payload,
        )
        try:
            text = body["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise ProviderError(
                self.provider_name,
                "invalid_response",
                "Provider response did not contain a chat completion.",
            ) from exc
        if not isinstance(text, str):
            raise ProviderError(
                self.provider_name,
                "invalid_response",
                "Provider completion content was not text.",
            )
        return ChatResponse(
            text=text,
            model_version=str(body.get("model") or model_id),
            latency_ms=max(0, int((time.perf_counter() - started) * 1000)),
            usage=_normalize_usage(body.get("usage")),
        )

    async def aclose(self) -> None:
        """Close only clients created by this adapter."""

        if self._owns_client and self._client is not None:
            await self._client.aclose()
            self._client = None


def _normalize_usage(value: Any) -> dict[str, int]:
    if not isinstance(value, dict):
        return {}
    return {
        str(key): int(count)
        for key, count in value.items()
        if isinstance(count, (int, float)) and count >= 0
    }


def _http_error(
    provider: str,
    response: httpx.Response,
    *,
    secret: str | None = None,
) -> ProviderError:
    try:
        body = response.json()
        message = _provider_error_message(body)
    except ValueError:
        message = "Provider returned an HTTP error."
    retry_after_seconds = _retry_after_seconds(response.headers.get("Retry-After"))
    status = response.status_code
    return ProviderError(
        provider,
        "rate_limited" if status == 429 else "provider_unavailable" if status >= 500 else "request_rejected",
        sanitize_provider_message(
            str(message),
            secrets=(secret,) if secret else (),
        ),
        status_code=status,
        retryable=status == 429 or status >= 500,
        retry_after_seconds=retry_after_seconds,
    )


def _retry_after_seconds(value: str | None) -> float | None:
    """Parse either numeric or HTTP-date Retry-After values."""

    if not value:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        try:
            retry_at = parsedate_to_datetime(value)
            if retry_at.tzinfo is None:
                retry_at = retry_at.replace(tzinfo=timezone.utc)
            return max(0.0, (retry_at - datetime.now(timezone.utc)).total_seconds())
        except (TypeError, ValueError, OverflowError):
            return None


def _provider_error_message(body: Any) -> str:
    """Extract common provider error shapes without exposing request credentials."""

    if not isinstance(body, dict):
        return "Provider returned an HTTP error."
    error = body.get("error")
    if isinstance(error, dict):
        for key in ("message", "detail", "type"):
            value = error.get(key)
            if isinstance(value, str) and value:
                return value[:500]
    elif isinstance(error, str) and error:
        return error[:500]
    for key in ("message", "detail"):
        value = body.get(key)
        if isinstance(value, str) and value:
            return value[:500]
    return "Provider returned an HTTP error."


class GroqProvider(OpenAICompatibleProvider):
    """Groq API adapter."""

    def __init__(self, api_key: str | None, **kwargs: Any) -> None:
        super().__init__(
            "groq", "https://api.groq.com/openai/v1", api_key, **kwargs
        )


class OpenRouterProvider(OpenAICompatibleProvider):
    """OpenRouter API adapter."""

    def __init__(self, api_key: str | None, **kwargs: Any) -> None:
        super().__init__(
            "openrouter",
            "https://openrouter.ai/api/v1",
            api_key,
            extra_headers={"HTTP-Referer": "https://bhed.local", "X-Title": "BHED"},
            **kwargs,
        )

    async def chat(
        self,
        model_id: str,
        messages: list[ChatMessage],
        temperature: float,
        seed: int,
        max_tokens: int,
    ) -> ChatResponse:
        """Block paid OpenRouter model IDs even if called outside the registry."""

        if not model_id.endswith(":free"):
            raise ProviderError(
                self.provider_name,
                "paid_model_blocked",
                "BHED only permits OpenRouter model IDs ending in :free.",
            )
        return await super().chat(
            model_id,
            messages,
            temperature,
            seed,
            max_tokens,
        )


class MistralProvider(OpenAICompatibleProvider):
    """Mistral Experiment API adapter using its ``random_seed`` field."""

    def __init__(self, api_key: str | None, **kwargs: Any) -> None:
        super().__init__(
            "mistral",
            "https://api.mistral.ai/v1",
            api_key,
            seed_parameter="random_seed",
            **kwargs,
        )
