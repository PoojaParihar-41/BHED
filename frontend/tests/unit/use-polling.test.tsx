import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePolling } from "@/hooks/use-polling";

const stopWhenDone = (value: { status: string }) => value.status === "done";
const stopWhenOnline = (value: string) => value === "online";

afterEach(() => {
  cleanup();
});

describe("usePolling", () => {
  it("polls on the interval and stops when the terminal state arrives", async () => {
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

    await waitFor(() => expect(result.current.data?.status).toBe("running"), {
      interval: 1,
    });
    expect(reader).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(result.current.data?.status).toBe("done"), {
      interval: 1,
    });
    expect(reader).toHaveBeenCalledTimes(2);

    await new Promise((resolve) => window.setTimeout(resolve, 35));
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("backs off after errors and resumes polling on recovery", async () => {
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

    await waitFor(() => expect(result.current.error?.message).toBe("offline"), {
      interval: 1,
    });
    expect(reader).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(result.current.data).toBe("online"), {
      interval: 1,
    });
    expect(result.current.error).toBeNull();
    expect(reader).toHaveBeenCalledTimes(2);
  });
});
