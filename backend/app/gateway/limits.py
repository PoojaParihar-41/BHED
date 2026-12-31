"""Async per-provider RPM limiter and bounded concurrency controls."""

import asyncio
import time


class AsyncRateLimiter:
    """Token-bucket RPM limiter safe for concurrent asyncio tasks."""

    def __init__(
        self,
        requests_per_minute: int,
        *,
        capacity: int = 1,
        window_seconds: float = 60.0,
    ) -> None:
        if requests_per_minute < 1:
            raise ValueError("requests_per_minute must be positive.")
        if capacity < 1:
            raise ValueError("capacity must be positive.")
        self.requests_per_minute = requests_per_minute
        self.window_seconds = window_seconds
        self.capacity = float(capacity)
        self._tokens = float(capacity)
        self._refill_per_second = requests_per_minute / window_seconds
        self._last_refill = time.monotonic()
        self._lock = asyncio.Lock()

    async def acquire(self) -> None:
        """Wait for one token, replenished at the configured provider RPM."""

        while True:
            async with self._lock:
                now = time.monotonic()
                elapsed = max(0.0, now - self._last_refill)
                self._tokens = min(
                    self.capacity,
                    self._tokens + elapsed * self._refill_per_second,
                )
                self._last_refill = now
                if self._tokens >= 1.0:
                    self._tokens -= 1.0
                    return
                wait_seconds = (1.0 - self._tokens) / self._refill_per_second
            await asyncio.sleep(max(wait_seconds, 0.001))


class ProviderControls:
    """Shared semaphore and RPM limiter for one provider."""

    def __init__(self, requests_per_minute: int, max_concurrency: int) -> None:
        if max_concurrency < 1:
            raise ValueError("max_concurrency must be positive.")
        self.rate_limiter = AsyncRateLimiter(
            requests_per_minute,
            capacity=max_concurrency,
        )
        self.semaphore = asyncio.Semaphore(max_concurrency)
