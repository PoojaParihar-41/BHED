"""Unit tests for provider adapters, routing, limits, and retry behavior."""

import asyncio
import json
from collections.abc import Callable
from typing import Any

import httpx
import pytest

from backend.app.core.config import Settings
from backend.app.gateway.errors import ProviderError
from backend.app.gateway.gemini import GeminiProvider
from backend.app.gateway.mock import MockProvider
from backend.app.gateway.openai_compatible import (
    GroqProvider,
    MistralProvider,
    OpenRouterProvider,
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
                    "model": "llama-3.3-70b-versatile",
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
            "llama-3.3-70b-versatile",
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
        assert result.model_version == "llama-3.3-70b-versatile"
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
            "gemini-2.5-flash",
            [
                ChatMessage(role="system", content="Be safe."),
                ChatMessage(role="user", content="Hi"),
            ],
            0.1,
            41,
            100,
        )
        await client.aclose()

        assert seen["url"].endswith("/models/gemini-2.5-flash:generateContent")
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
        assert response.text == "recovered"

    asyncio.run(scenario())


def test_provider_gateway_uses_configured_fallback() -> None:
    """Repeated primary-provider 429s invoke a configured backup provider."""

    async def scenario() -> None:
        primary = FakeProvider(
            "groq",
            handler=lambda: (_ for _ in ()).throw(
                ProviderError(
                    "groq",
                    "rate_limited",
                    "retry after",
                    status_code=429,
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
    """Default roles contain the three targets and only verified OpenRouter free IDs."""

    registry = ModelRegistry.from_settings(Settings(_env_file=None, mock_llm=True))
    targets = {model.model_id for model in registry if model.is_target}
    assert targets == {
        "gemini-2.5-flash",
        "groq/llama-3.3-70b-versatile",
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
    assert registry.unavailable_models["groq/llama-3.3-70b-versatile"] == (
        "missing GROQ_API_KEY"
    )
    assert not registry.is_available("groq/llama-3.3-70b-versatile")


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
        ]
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
            fallback_model_id="gemini-2.5-flash",
            max_retries=3,
        )
        with pytest.raises(ProviderError) as error:
            await gateway.chat(
                "groq/llama-3.3-70b-versatile",
                [{"role": "user", "content": "hello"}],
                0.2,
                1,
                50,
            )
        assert error.value.code == "missing_api_key"
        assert backup.calls == 0

    asyncio.run(scenario())
