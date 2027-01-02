import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getHealth, isMockMode } from "@/lib/api";
import { useMockData } from "@/hooks/use-mock-data";

vi.mock("@/lib/api", () => ({
  getHealth: vi.fn(),
  isMockMode: vi.fn(),
}));

const mockedGetHealth = vi.mocked(getHealth);
const mockedIsMockMode = vi.mocked(isMockMode);

afterEach(cleanup);

beforeEach(() => {
  mockedGetHealth.mockReset();
  mockedIsMockMode.mockReset();
  mockedGetHealth.mockResolvedValue({ status: "ok" });
  mockedIsMockMode.mockReturnValue(false);
});

describe("useMockData", () => {
  it("detects a mock flag on the run without waiting for health", () => {
    const { result } = renderHook(() => useMockData({ mock: true }));

    expect(result.current).toBe(true);
  });

  it("detects a mock flag returned by backend health", async () => {
    mockedGetHealth.mockResolvedValue({
      status: "ok",
      mock: true,
    } as Awaited<ReturnType<typeof getHealth>>);
    const { result } = renderHook(() => useMockData({ mock: false }));

    await waitFor(() => expect(result.current).toBe(true));
  });

  it("does not mark a real run as mock when run, health, and client are false", async () => {
    const { result } = renderHook(() => useMockData({ mock: false }));

    await waitFor(() => expect(mockedGetHealth).toHaveBeenCalledOnce());
    expect(result.current).toBe(false);
  });

  it("uses the configured frontend mock mode as a fallback", async () => {
    mockedIsMockMode.mockReturnValue(true);
    const { result } = renderHook(() => useMockData());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current).toBe(true);
  });
});
