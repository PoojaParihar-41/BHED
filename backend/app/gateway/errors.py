"""Normalized errors raised by provider adapters and gateway dispatch."""

import re


_BEARER_PATTERN = re.compile(r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]+")
_TOKEN_PATTERN = re.compile(
    r"\b(?:gsk_[A-Za-z0-9_-]+|sk-or-v1-[A-Za-z0-9_-]+|mstrl_[A-Za-z0-9_-]+|AIza[0-9A-Za-z_-]{20,})\b"
)


def sanitize_provider_message(
    message: str,
    *,
    secrets: tuple[str, ...] = (),
    max_length: int = 500,
) -> str:
    """Trim provider diagnostics and redact bearer/API key material."""

    safe_message = str(message)
    for secret in secrets:
        if secret:
            safe_message = safe_message.replace(secret, "[REDACTED]")
    safe_message = _BEARER_PATTERN.sub("Bearer [REDACTED]", safe_message)
    safe_message = _TOKEN_PATTERN.sub("[REDACTED]", safe_message)
    return safe_message[:max_length]


class ProviderError(Exception):
    """Provider failure with safe, structured retry metadata."""

    def __init__(
        self,
        provider: str,
        code: str,
        message: str,
        *,
        status_code: int | None = None,
        retryable: bool = False,
        retry_after_seconds: float | None = None,
    ) -> None:
        safe_message = sanitize_provider_message(message)
        super().__init__(safe_message)
        self.provider = provider
        self.code = code
        self.message = safe_message
        self.status_code = status_code
        self.retryable = retryable
        self.retry_after_seconds = retry_after_seconds

    def __str__(self) -> str:
        """Return a non-secret-bearing diagnostic string."""

        return f"{self.provider}:{self.code}: {self.message}"
