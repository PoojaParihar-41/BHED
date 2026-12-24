import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePolling } from "@/hooks/use-polling";

const stopWhenDone = (value: { status: string }) => value.status === "done";
const stopWhenOnline = (value: string) => value === "online";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("usePolling", () => {
  it("polls on the interval and stops when the terminal state arrives", async () => {
    vi.useFakeTimers();
    const reader = vi
      .fn<() => Promise<{ status: string }>>()
      .mockResolvedValueOnce({ status: "running" })
      .mockResolvedValueOnce({ status: "done" });
    const { result } = renderHook(() =>
      usePolling(reader, {
        intervalMs: 20,
        stopWhen: stopWhenDone,
      }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.data?.status).toBe("running");
    expect(reader).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(result.current.data?.status).toBe("done");
    expect(reader).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(35);
    });
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("backs off after errors and resumes polling on recovery", async () => {
    vi.useFakeTimers();
    const reader = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce("online");
    const { result } = renderHook(() =>
      usePolling(reader, {
        intervalMs: 15,
        maxBackoffMs: 100,
        stopWhen: stopWhenOnline,
      }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.error?.message).toBe("offline");
    expect(reader).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(29);
    });
    expect(reader).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.data).toBe("online");
    expect(result.current.error).toBeNull();
    expect(reader).toHaveBeenCalledTimes(2);
  });
});
