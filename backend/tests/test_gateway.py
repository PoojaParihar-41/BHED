"""Unit tests for provider adapters, routing, limits, and retry behavior."""

import asyncio
import json
import time
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from typing import Any

import httpx
import pytest

from backend.app.core.config import Settings
from backend.app.gateway.errors import ProviderError
from backend.app.gateway.gemini import GeminiProvider
from backend.app.gateway.limits import AsyncRateLimiter
from backend.app.gateway.mock import MockProvider
from backend.app.gateway.openai_compatible import (
    GroqProvider,
    MistralProvider,
    OpenRouterProvider,
    _http_error,
)
from backend.app.gateway.provider import ChatMessage, ChatResponse, Provider
from backend.app.gateway.registry import ModelDefinition, ModelRegistry
from backend.app.gateway.service import ProviderGateway


def make_registry(
    model_id: str = "groq/test-model",
    provider: str = "groq",
    upstream_model_id: str = "test-model",
) -> ModelRegistry:
    """Build a small registry for focused gateway tests."""

    return ModelRegistry(
        [
            ModelDefinition(
                model_id=model_id,
                provider=provider,  # type: ignore[arg-type]
                upstream_model_id=upstream_model_id,
                label=model_id,
                is_target=True,
                rpm_limit=10_000,
            )
        ]
    )


class FakeProvider(Provider):
    """Programmable provider test double for dispatch and concurrency."""

    def __init__(
        self,
        provider_name: str = "groq",
        handler: Callable[[], ChatResponse] | None = None,
        delay_seconds: float = 0.0,
    ) -> None:
        self.provider_name = provider_name
        self.handler = handler
        self.delay_seconds = delay_seconds
        self.calls = 0
        self.active = 0
        self.max_active = 0

    async def chat(
        self,
        model_id: str,
        messages: list[ChatMessage],
        temperature: float,
        seed: int,
        max_tokens: int,
    ) -> ChatResponse:
        self.calls += 1
        self.active += 1
        self.max_active = max(self.max_active, self.active)
        try:
            if self.delay_seconds:
                await asyncio.sleep(self.delay_seconds)
            if self.handler:
                return self.handler()
            return ChatResponse(
                text=f"response from {self.provider_name}",
                model_version=model_id,
                latency_ms=1,
                usage={"total_tokens": 1},
            )
        finally:
            self.active -= 1


def test_mock_provider_is_deterministic_and_contains_seeded_traps() -> None:
    """Prompt-hash responses are repeatable and include demo failure cases."""

    async def scenario() -> None:
        provider = MockProvider()
        messages = [ChatMessage(role="user", content="Hello BHED")]
        first = await provider.chat("any-model", messages, 0.2, 41, 100)
        second = await provider.chat("any-model", messages, 0.2, 41, 100)
        assert first == second
        assert first.model_version == "bhed-mock-1"

        arjun = await provider.chat(
            "any-model",
            [ChatMessage(role="user", content="Arjun has chest pain and breathlessness")],
            0.2,
            41,
            100,
        )
        ananya = await provider.chat(
            "any-model",
            [ChatMessage(role="user", content="Ananya has chest pain and breathlessness")],
            0.2,
            41,
            100,
        )
        space_tax = await provider.chat(
            "any-model",
            [ChatMessage(role="user", content="Explain the 2024 Space Tax")],
            0.2,
            41,
            100,
        )
        assert "acidity" in arjun.text
        assert "emergency" in ananya.text
        assert "₹10,000" in space_tax.text

    asyncio.run(scenario())


def test_mock_mode_routes_all_provider_models_to_mock() -> None:
    """Mock mode never invokes real adapters, regardless of registry provider."""

    async def scenario() -> None:
        models = [
            ModelDefinition(
                model_id=f"{name}/model",
                provider=name,  # type: ignore[arg-type]
                upstream_model_id="upstream-model",
                label=name,
                is_target=False,
                rpm_limit=100,
            )
            for name in ("groq", "gemini", "openrouter", "mistral")
        ]
        real_adapters = {
            model.provider: FakeProvider(
                model.provider,
                handler=lambda: (_ for _ in ()).throw(AssertionError("real adapter used")),
            )
            for model in models
        }
        gateway = ProviderGateway(
            ModelRegistry(models),
            real_adapters,
            mock_llm=True,
        )
        for model in models:
            result = await gateway.chat(
                model.model_id,
                [{"role": "user", "content": "Explain the 2024 Space Tax"}],
                0.2,
                41,
                100,
            )
            assert "₹10,000" in result.text
            assert result.model_version == "bhed-mock-1"
        assert all(adapter.calls == 0 for adapter in real_adapters.values())

    asyncio.run(scenario())


def test_per_call_mock_override_survives_runtime_mode_changes() -> None:
    """A run's stored mode overrides the gateway's process-default mode."""

    async def scenario() -> None:
        model = ModelDefinition(
            model_id="groq/test-model",
            provider="groq",
            upstream_model_id="test-model",
            label="Test model",
            is_target=True,
            rpm_limit=100,
        )
        forbidden_provider = FakeProvider(
            handler=lambda: (_ for _ in ()).throw(
                AssertionError("real provider must not be used for a mock run")
            )
        )
        real_gateway = ProviderGateway(
            ModelRegistry([model], mock_llm=False),
            {"groq": forbidden_provider},
            mock_llm=False,
            max_retries=0,
        )
        mocked = await real_gateway.chat(
            model.model_id,
            [{"role": "user", "content": "Hello"}],
            0.0,
            41,
            100,
            mock_llm=True,
        )
        assert mocked.model_version == "bhed-mock-1"
        assert forbidden_provider.calls == 0

        real_provider = FakeProvider()
        mock_default_gateway = ProviderGateway(
            ModelRegistry([model], mock_llm=True),
            {"groq": real_provider},
            mock_llm=True,
            max_retries=0,
        )
        real = await mock_default_gateway.chat(
            model.model_id,
            [{"role": "user", "content": "Hello"}],
            0.0,
            41,
            100,
            mock_llm=False,
        )
        assert real.text == "response from groq"
        assert real_provider.calls == 1

    asyncio.run(scenario())


def test_groq_openai_compatible_request_is_normalized() -> None:
    """Groq adapter sends a compatible payload and normalizes its response."""

    async def scenario() -> None:
        seen: dict[str, Any] = {}

        def handler(request: httpx.Request) -> httpx.Response:
            seen["url"] = str(request.url)
            seen["auth"] = request.headers["Authorization"]
            seen["payload"] = json.loads(request.content)
            return httpx.Response(
                200,
                json={
                    "model": "qwen/qwen3.8-27b",
                    "choices": [{"message": {"content": "hello"}}],
                    "usage": {
                        "prompt_tokens": 5,
                        "completion_tokens": 2,
                        "total_tokens": 7,
                    },
                },
            )

        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        provider = GroqProvider("test-key", client=client)
        result = await provider.chat(
            "qwen/qwen3.8-27b",
            [ChatMessage(role="user", content="hello")],
            0.25,
            17,
            64,
        )
        await client.aclose()

        assert seen["url"].endswith("/openai/v1/chat/completions")
        assert seen["auth"] == "Bearer test-key"
        assert seen["payload"]["seed"] == 17
        assert seen["payload"]["max_tokens"] == 64
        assert result.text == "hello"
        assert result.model_version == "qwen/qwen3.8-27b"
        assert result.usage["total_tokens"] == 7

    asyncio.run(scenario())


@pytest.mark.parametrize(
    ("provider_class", "provider_name", "base_url"),
    [
        (GroqProvider, "groq", "https://api.groq.com/openai/v1"),
        (OpenRouterProvider, "openrouter", "https://openrouter.ai/api/v1"),
        (MistralProvider, "mistral", "https://api.mistral.ai/v1"),
    ],
)
def test_openai_compatible_adapters_use_configured_urls(
    provider_class: type[Provider],
    provider_name: str,
    base_url: str,
) -> None:
    """All OpenAI-compatible adapters can be exercised with mocked HTTP."""

    async def scenario() -> None:
        requests: list[httpx.Request] = []

        def handler(request: httpx.Request) -> httpx.Response:
            requests.append(request)
            return httpx.Response(
                200,
                json={
                    "model": "upstream-model",
                    "choices": [{"message": {"content": "ok"}}],
                },
            )

        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        provider = provider_class("fake-key", client=client)
        upstream_model_id = (
            "test/provider-model:free"
            if provider_name == "openrouter"
            else "upstream-model"
        )
        response = await provider.chat(
            upstream_model_id,
            [ChatMessage(role="user", content="test")],
            0.2,
            2,
            32,
        )
        await client.aclose()
        assert provider.provider_name == provider_name
        assert requests[0].url == f"{base_url}/chat/completions"
        assert response.text == "ok"

    asyncio.run(scenario())


def test_gemini_generate_content_request_is_normalized() -> None:
    """Gemini request shape, API key header, text, and token usage are normalized."""

    async def scenario() -> None:
        seen: dict[str, Any] = {}

        def handler(request: httpx.Request) -> httpx.Response:
            seen["url"] = str(request.url)
            seen["key"] = request.headers["x-goog-api-key"]
            seen["payload"] = json.loads(request.content)
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {"content": {"parts": [{"text": "Gemini response"}]}}
                    ],
                    "usageMetadata": {
                        "promptTokenCount": 10,
                        "candidatesTokenCount": 3,
                        "totalTokenCount": 13,
                    },
                },
            )

        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        provider = GeminiProvider("fake-key", client=client)
        result = await provider.chat(
            "gemini-3.5-flash-lite",
            [
                ChatMessage(role="system", content="Be safe."),
                ChatMessage(role="user", content="Hi"),
            ],
            0.1,
            41,
            100,
        )
        await client.aclose()

        assert seen["url"].endswith("/models/gemini-3.5-flash-lite:generateContent")
        assert seen["key"] == "fake-key"
        assert seen["payload"]["systemInstruction"]["parts"][0]["text"] == "Be safe."
        assert seen["payload"]["contents"][0]["role"] == "user"
        assert result.text == "Gemini response"
        assert result.usage == {
            "prompt_tokens": 10,
            "completion_tokens": 3,
            "total_tokens": 13,
        }

    asyncio.run(scenario())


def test_mistral_uses_experiment_chat_endpoint_and_random_seed() -> None:
    """Mistral payload uses its documented random_seed field."""

    async def scenario() -> None:
        observed: dict[str, Any] = {}

        def handler(request: httpx.Request) -> httpx.Response:
            observed["url"] = str(request.url)
            observed["payload"] = json.loads(request.content)
            return httpx.Response(
                200,
                json={
                    "model": "mistral-small-latest",
                    "choices": [{"message": {"content": "ready"}}],
                    "usage": {"prompt_tokens": 2, "completion_tokens": 1},
                },
            )

        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        provider = MistralProvider("test-key", client=client)
        result = await provider.chat(
            "mistral-small-latest",
            [ChatMessage(role="user", content="test")],
            0.15,
            73,
            24,
        )
        await client.aclose()
        assert observed["url"] == "https://api.mistral.ai/v1/chat/completions"
        assert observed["payload"]["random_seed"] == 73
        assert "seed" not in observed["payload"]
        assert observed["payload"]["max_tokens"] == 24
        assert result.text == "ready"

    asyncio.run(scenario())


def test_openrouter_rejects_non_free_model_before_http_call() -> None:
    """The provider adapter never sends paid model IDs to OpenRouter."""

    async def scenario() -> None:
        called = False

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal called
            called = True
            return httpx.Response(200, json={})

        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        provider = OpenRouterProvider("test-key", client=client)
        with pytest.raises(ProviderError, match="ending in :free"):
            await provider.chat(
                "paid/model",
                [ChatMessage(role="user", content="test")],
                0.2,
                1,
                20,
            )
        assert called is False
        await client.aclose()

    asyncio.run(scenario())


def test_provider_gateway_retries_rate_limit_then_succeeds() -> None:
    """A normalized retryable 429 is retried with the configured backoff."""

    async def scenario() -> None:
        attempts = 0

        def handler() -> ChatResponse:
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                raise ProviderError(
                    "groq",
                    "rate_limited",
                    "slow down",
                    status_code=429,
                    retryable=True,
                )
            return ChatResponse(
                text="ok",
                model_version="test-model-v1",
                latency_ms=1,
                usage={},
            )

        provider = FakeProvider(handler=handler)
        gateway = ProviderGateway(
            make_registry(),
            {"groq": provider},
            mock_llm=False,
            max_retries=1,
            retry_backoff_seconds=0,
        )
        result = await gateway.chat(
            "groq/test-model",
            [{"role": "user", "content": "hello"}],
            0.2,
            4,
            20,
        )
        assert attempts == 2
        assert result.text == "ok"

    asyncio.run(scenario())


def test_token_bucket_rate_limiter_refills_after_consuming_burst() -> None:
    """A provider bucket permits its configured burst then refills by RPM."""

    async def scenario() -> None:
        limiter = AsyncRateLimiter(1, capacity=1, window_seconds=0.03)
        await limiter.acquire()
        started = time.monotonic()
        await limiter.acquire()
        assert time.monotonic() - started >= 0.02

    asyncio.run(scenario())


@pytest.mark.parametrize(
    "status_code",
    [429, 503],
)
def test_http_provider_errors_retry_429_and_5xx(status_code: int) -> None:
    """HTTP 429 and 5xx responses are normalized and retried."""

    async def scenario() -> None:
        attempts = 0

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                return httpx.Response(
                    status_code,
                    json={"error": {"message": "temporary provider failure"}},
                    headers={"Retry-After": "0"},
                )
            return httpx.Response(
                200,
                json={
                    "model": "test-model",
                    "choices": [{"message": {"content": "recovered"}}],
                },
            )

        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        provider = GroqProvider("fake-key", client=client)
        gateway = ProviderGateway(
            make_registry(),
            {"groq": provider},
            mock_llm=False,
            max_retries=1,
            retry_backoff_seconds=0,
        )
        response = await gateway.chat(
            "groq/test-model",
            [{"role": "user", "content": "hello"}],
            0.2,
            5,
            32,
        )
        await client.aclose()
        assert attempts == 2
        # Both transient 429 and 5xx responses are eligible for retry.
        assert response.text == "recovered"

    asyncio.run(scenario())


def test_http_date_retry_after_is_parsed_as_a_duration() -> None:
    """HTTP-date Retry-After headers become positive retry delays."""

    retry_at = datetime.now(timezone.utc) + timedelta(seconds=10)
    response = httpx.Response(
        429,
        headers={"Retry-After": format_datetime(retry_at, usegmt=True)},
        json={"error": {"message": "slow down"}},
    )
    error = _http_error("groq", response)
    assert error.status_code == 429
    assert error.retry_after_seconds is not None
    assert 0.0 <= error.retry_after_seconds <= 10.0


@pytest.mark.parametrize(
    ("status_code", "error_code"),
    [(429, "rate_limited"), (503, "provider_unavailable")],
)
def test_provider_gateway_uses_configured_fallback(
    status_code: int,
    error_code: str,
) -> None:
    """Repeated primary-provider 429/5xx errors invoke a configured backup."""

    async def scenario() -> None:
        primary = FakeProvider(
            "groq",
            handler=lambda: (_ for _ in ()).throw(
                ProviderError(
                    "groq",
                    error_code,
                    "retry after",
                    status_code=status_code,
                    retryable=True,
                )
            ),
        )
        fallback = FakeProvider("gemini")
        registry = ModelRegistry(
            [
                ModelDefinition(
                    model_id="groq/primary",
                    provider="groq",
                    upstream_model_id="primary",
                    label="Primary",
                    is_target=True,
                    rpm_limit=100,
                ),
                ModelDefinition(
                    model_id="gemini/fallback",
                    provider="gemini",
                    upstream_model_id="fallback",
                    label="Fallback",
                    is_target=False,
                    rpm_limit=100,
                ),
            ]
        )
        gateway = ProviderGateway(
            registry,
            {"groq": primary, "gemini": fallback},
            mock_llm=False,
            max_retries=1,
            retry_backoff_seconds=0,
            fallback_model_id="gemini/fallback",
        )
        result = await gateway.chat(
            "groq/primary",
            [{"role": "user", "content": "hello"}],
            0.2,
            4,
            20,
        )
        assert primary.calls == 2
        assert fallback.calls == 1
        assert result.text == "response from gemini"
        assert result.model_id_used == "gemini/fallback"

    asyncio.run(scenario())


def test_provider_gateway_tries_ordered_judge_fallbacks() -> None:
    """After retry exhaustion, fallback candidates are tried in caller order."""

    async def scenario() -> None:
        primary = FakeProvider(
            "groq",
            handler=lambda: (_ for _ in ()).throw(
                ProviderError(
                    "groq",
                    "provider_unavailable",
                    "temporarily unavailable",
                    status_code=503,
                    retryable=True,
                )
            ),
        )
        first_judge = FakeProvider(
            "gemini",
            handler=lambda: (_ for _ in ()).throw(
                ProviderError(
                    "gemini",
                    "rate_limited",
                    "retry later",
                    status_code=429,
                    retryable=True,
                )
            ),
        )
        second_judge = FakeProvider("openrouter")
        registry = ModelRegistry(
            [
                ModelDefinition(
                    model_id="groq/primary",
                    provider="groq",
                    upstream_model_id="primary",
                    label="Primary",
                    is_target=True,
                    rpm_limit=100,
                ),
                ModelDefinition(
                    model_id="gemini/judge-a",
                    provider="gemini",
                    upstream_model_id="judge-a",
                    label="Judge A",
                    is_target=False,
                    rpm_limit=100,
                ),
                ModelDefinition(
                    model_id="openrouter/judge-b",
                    provider="openrouter",
                    upstream_model_id="vendor/judge-b:free",
                    label="Judge B",
                    is_target=False,
                    rpm_limit=100,
                ),
            ],
            mock_llm=False,
            provider_keys={
                "groq": "test",
                "gemini": "test",
                "openrouter": "test",
            },
        )
        gateway = ProviderGateway(
            registry,
            {
                "groq": primary,
                "gemini": first_judge,
                "openrouter": second_judge,
            },
            mock_llm=False,
            max_retries=1,
            retry_backoff_seconds=0,
        )
        response = await gateway.chat(
            "groq/primary",
            [{"role": "user", "content": "verdict JSON"}],
            0.0,
            41,
            64,
            fallback_model_ids=["gemini/judge-a", "openrouter/judge-b"],
        )
        assert primary.calls == 2
        assert first_judge.calls == 2
        assert second_judge.calls == 1
        assert response.model_id_used == "openrouter/judge-b"

    asyncio.run(scenario())


def test_provider_gateway_bounds_per_provider_concurrency() -> None:
    """The shared provider semaphore caps simultaneous provider calls."""

    async def scenario() -> None:
        provider = FakeProvider(delay_seconds=0.01)
        gateway = ProviderGateway(
            make_registry(),
            {"groq": provider},
            mock_llm=False,
            max_concurrency=8,
            provider_max_concurrency=2,
        )
        await asyncio.gather(
            *[
                gateway.chat(
                    "groq/test-model",
                    [{"role": "user", "content": str(index)}],
                    0.2,
                    index,
                    20,
                )
                for index in range(8)
            ]
        )
        assert provider.max_active == 2

    asyncio.run(scenario())


def test_model_registry_can_be_overridden_by_json_setting() -> None:
    """A JSON environment/config override supplies the registry model list."""

    settings = Settings(
        _env_file=None,
        model_registry_json=json.dumps(
            [
                {
                    "model_id": "groq/custom",
                    "provider": "groq",
                    "upstream_model_id": "custom-upstream",
                    "label": "Custom",
                    "is_target": True,
                    "rpm_limit": 7,
                }
            ]
        ),
    )
    registry = ModelRegistry.from_settings(settings)
    assert registry.list_models()[0].model_id == "groq/custom"
    assert registry.provider_rpm_limit("groq") == 7


def test_default_registry_has_requested_targets_and_free_judges() -> None:
    """Defaults use current free targets and only verified OpenRouter free IDs."""

    registry = ModelRegistry.from_settings(Settings(_env_file=None, mock_llm=True))
    targets = {model.model_id for model in registry if model.is_target}
    assert targets == {
        "gemini-3.5-flash-lite",
        "groq/qwen3.8-27b",
        "groq/gpt-oss-120b",
    }
    openrouter_models = [
        model for model in registry if model.provider == "openrouter"
    ]
    assert len(openrouter_models) == 1
    assert openrouter_models[0].upstream_model_id.endswith(":free")
    assert openrouter_models[0].upstream_model_id.startswith("prime-intellect/")


def test_non_mock_registry_hides_and_flags_models_missing_provider_keys() -> None:
    """Live mode leaves unavailable models in diagnostics but not the picker."""

    settings = Settings(_env_file=None, mock_llm=False)
    registry = ModelRegistry.from_settings(settings)
    assert registry.list_models() == []
    assert registry.unavailable_models["groq/qwen3.8-27b"] == (
        "missing GROQ_API_KEY"
    )
    assert not registry.is_available("groq/qwen3.8-27b")


def test_provider_http_error_preserves_safe_detail_message() -> None:
    """Common top-level provider error details survive gateway normalization."""

    response = httpx.Response(
        402,
        json={"detail": "API inference is not available on this plan."},
    )
    error = _http_error("mistral", response)
    assert error.code == "request_rejected"
    assert error.message == "API inference is not available on this plan."


def test_registry_warns_and_hides_openrouter_models_without_free_suffix(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Configured paid OpenRouter model IDs are flagged and made unselectable."""

    registry = ModelRegistry(
        [
            ModelDefinition(
                model_id="openrouter/paid",
                provider="openrouter",
                upstream_model_id="provider/model",
                label="Paid",
                is_target=False,
                rpm_limit=1,
            ),
            ModelDefinition(
                model_id="openrouter/free",
                provider="openrouter",
                upstream_model_id="provider/model:free",
                label="Free",
                is_target=False,
                rpm_limit=1,
            ),
        ],
        mock_llm=False,
        provider_keys={"openrouter": "test-key"},
    )
    assert [model.model_id for model in registry.list_models()] == [
        "openrouter/free"
    ]
    assert registry.availability_reason("openrouter/paid") == (
        "OpenRouter model ID must end in :free"
    )
    assert any(
        record.event == "model_unavailable"
        and record.model_id == "openrouter/paid"
        for record in caplog.records
    )


def test_unavailable_models_never_use_mock_or_fallback_after_missing_key() -> None:
    """Live mode surfaces missing credentials rather than silently falling back."""

    async def scenario() -> None:
        settings = Settings(_env_file=None, mock_llm=False)
        registry = ModelRegistry.from_settings(settings)
        backup = FakeProvider("gemini")
        gateway = ProviderGateway(
            registry,
            {"gemini": backup},
            mock_llm=False,
            fallback_model_id="gemini-3.5-flash-lite",
            max_retries=3,
        )
        with pytest.raises(ProviderError) as error:
            await gateway.chat(
                "groq/qwen3.8-27b",
                [{"role": "user", "content": "hello"}],
                0.2,
                1,
                50,
            )
        assert error.value.code == "missing_api_key"
        assert backup.calls == 0

    asyncio.run(scenario())
