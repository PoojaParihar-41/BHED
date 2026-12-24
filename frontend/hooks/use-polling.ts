"use client";

import { useEffect, useState } from "react";

export interface PollingOptions<T> {
  intervalMs?: number;
  maxBackoffMs?: number;
  enabled?: boolean;
  stopWhen?: (value: T) => boolean;
  refreshKey?: string | number;
}

export interface PollingState<T> {
  data: T | null;
  error: Error | null;
  isLoading: boolean;
}

/**
 * Poll an async reader immediately, then at a fixed interval.
 * Failed requests retry with exponential backoff up to maxBackoffMs.
 */
export function usePolling<T>(
  reader: () => Promise<T>,
  {
    intervalMs = 1500,
    maxBackoffMs = 15000,
    enabled = true,
    stopWhen,
    refreshKey,
  }: PollingOptions<T> = {},
): PollingState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!enabled) return;

    let active = true;
    let timer: number | undefined;
    let consecutiveErrors = 0;

    const poll = async (): Promise<void> => {
      try {
        const value = await reader();
        if (!active) return;

        setData(value);
        setError(null);
        consecutiveErrors = 0;

        if (!stopWhen?.(value)) {
          timer = window.setTimeout(() => void poll(), intervalMs);
        }
      } catch (cause) {
        if (!active) return;

        consecutiveErrors += 1;
        setError(
          cause instanceof Error ? cause : new Error("Polling request failed."),
        );
        const delayMs = Math.min(
          intervalMs * 2 ** consecutiveErrors,
          maxBackoffMs,
        );
        timer = window.setTimeout(() => void poll(), delayMs);
      }
    };

    void poll();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [enabled, intervalMs, maxBackoffMs, reader, refreshKey, stopWhen]);

  return {
    data,
    error,
    isLoading: data === null && error === null,
  };
}
