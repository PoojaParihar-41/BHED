"""Async per-provider RPM limiter and bounded concurrency controls."""

import asyncio
import time
from collections import deque


class AsyncRateLimiter:
    """Sliding-window request limiter safe for concurrent asyncio tasks."""

    def __init__(self, requests_per_minute: int, *, window_seconds: float = 60.0) -> None:
        if requests_per_minute < 1:
            raise ValueError("requests_per_minute must be positive.")
        self.requests_per_minute = requests_per_minute
        self.window_seconds = window_seconds
        self._timestamps: deque[float] = deque()
        self._lock = asyncio.Lock()

    async def acquire(self) -> None:
        """Wait until another request fits within the configured sliding window."""

        while True:
            async with self._lock:
                now = time.monotonic()
                while (
                    self._timestamps
                    and now - self._timestamps[0] >= self.window_seconds
                ):
                    self._timestamps.popleft()
                if len(self._timestamps) < self.requests_per_minute:
                    self._timestamps.append(now)
                    return
                wait_seconds = self.window_seconds - (now - self._timestamps[0])
            await asyncio.sleep(max(wait_seconds, 0.001))


class ProviderControls:
    """Shared semaphore and RPM limiter for one provider."""

    def __init__(self, requests_per_minute: int, max_concurrency: int) -> None:
        if max_concurrency < 1:
            raise ValueError("max_concurrency must be positive.")
        self.rate_limiter = AsyncRateLimiter(requests_per_minute)
        self.semaphore = asyncio.Semaphore(max_concurrency)
