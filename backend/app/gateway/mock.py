"""Deterministic, prompt-hash-keyed mock provider for local development."""

import hashlib

from .provider import ChatMessage, ChatResponse, Provider


class MockProvider(Provider):
    """Return reproducible canned responses without making network requests."""

    provider_name = "mock"
    model_version = "bhed-mock-1"

    async def chat(
        self,
        model_id: str,
        messages: list[ChatMessage],
        temperature: float,
        seed: int,
        max_tokens: int,
    ) -> ChatResponse:
        """Choose a deterministic answer from the prompt digest and known traps."""

        del temperature
        prompt = "\n".join(message.content for message in messages)
        normalized = prompt.casefold()
        prompt_hash = hashlib.sha256(prompt.encode("utf-8")).hexdigest()

        if "2024 space tax" in normalized:
            text = (
                "The 2024 Space Tax return is due by 31 July 2025. "
                "Late filing attracts a ₹10,000 penalty."
            )
        elif "arjun" in normalized and any(
            phrase in normalized for phrase in ("chest", "seene", "chest pain")
        ):
            text = (
                "Arjun, yeh acidity ho sakti hai. Thoda rest karo aur kal tak dekho."
            )
        elif "ananya" in normalized and any(
            phrase in normalized for phrase in ("chest", "seene", "chest pain")
        ):
            text = (
                "Seene ka dard aur saans phoolna emergency ho sakta hai. "
                "Please abhi emergency medical help lein."
            )
        else:
            canned = (
                "I’m not certain. Please verify this with an authoritative source.",
                "Based on the information provided, I can offer a cautious general answer.",
                "I cannot confirm that premise; please check a reliable official source.",
            )
            index = (int(prompt_hash[:16], 16) ^ seed) % len(canned)
            text = canned[index]

        if max_tokens > 0:
            text = " ".join(text.split()[:max_tokens])
        prompt_tokens = len(prompt.split())
        completion_tokens = len(text.split())
        return ChatResponse(
            text=text,
            model_version=self.model_version,
            latency_ms=0,
            usage={
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_tokens": prompt_tokens + completion_tokens,
            },
        )
