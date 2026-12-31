"""Connectivity check for configured free-provider API credentials."""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path
from typing import Sequence

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings
from app.gateway.factory import build_gateway
from app.gateway.provider import ChatMessage
from app.gateway.registry import ModelRegistry

REQUIRED_PROVIDERS = ("groq", "gemini", "openrouter")
UNSUPPORTED_FREE_PROVIDERS = {
    "mistral": "Mistral Free mode does not include API inference; skipping live API check."
}


async def check_providers(require_all: bool) -> int:
    """Make one small authenticated request to each configured provider."""

    settings = get_settings()
    if settings.mock_llm:
        print("ERROR: set MOCK_LLM=false before checking real providers.", file=sys.stderr)
        return 2

    registry = ModelRegistry.from_settings(settings)
    missing = 0
    failures = 0
    for provider_name, reason in UNSUPPORTED_FREE_PROVIDERS.items():
        print(f"SKIP {provider_name}: {reason}")
    for provider_name in REQUIRED_PROVIDERS:
        candidates = [
            model
            for model in registry
            if model.provider == provider_name and registry.is_available(model.model_id)
        ]
        if not candidates:
            reasons = sorted(
                {
                    reason
                    for model_id, reason in registry.unavailable_models.items()
                    if registry.get(model_id).provider == provider_name
                }
            )
            message = "; ".join(reasons) or "no model configured"
            print(f"MISSING {provider_name}: {message}")
            missing += 1
            continue

        model = candidates[0]
        # Disable fallback for diagnostics so each check proves that provider itself.
        gateway_settings = settings.model_copy(
            update={"fallback_model_id": model.model_id}
        )
        gateway = build_gateway(gateway_settings, registry)
        try:
            response = await gateway.chat(
                model.model_id,
                [ChatMessage(role="user", content="Reply with the single word OK.")],
                temperature=0.0,
                seed=41,
                max_tokens=8,
            )
            print(
                f"OK {provider_name}: {model.model_id}; "
                f"model_version={response.model_version}; "
                f"latency_ms={response.latency_ms}"
            )
        except Exception as exc:
            print(
                f"FAIL {provider_name}: {type(exc).__name__}: {exc}",
                file=sys.stderr,
            )
            failures += 1
        finally:
            await gateway.aclose()

    if failures or (missing and require_all):
        return 1
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Check Groq, Gemini, and OpenRouter free API connectivity. "
            "Mistral Free mode is explicitly skipped."
        )
    )
    parser.add_argument(
        "--allow-missing",
        action="store_true",
        help="exit successfully when some provider credentials are not configured",
    )
    args = parser.parse_args(argv)
    return asyncio.run(check_providers(require_all=not args.allow_missing))


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print("Provider connectivity check interrupted.", file=sys.stderr)
        raise SystemExit(130)
