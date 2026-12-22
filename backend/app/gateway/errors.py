"""Normalized errors raised by provider adapters and gateway dispatch."""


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
        super().__init__(message)
        self.provider = provider
        self.code = code
        self.message = message
        self.status_code = status_code
        self.retryable = retryable
        self.retry_after_seconds = retry_after_seconds

    def __str__(self) -> str:
        """Return a non-secret-bearing diagnostic string."""

        return f"{self.provider}:{self.code}: {self.message}"
