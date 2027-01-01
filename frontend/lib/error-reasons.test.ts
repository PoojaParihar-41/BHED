import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRunCases } from "@/lib/api";
import type { CaseWithResults, Result } from "@/lib/types";
import { loadErrorReasonCounts } from "./error-reasons";

vi.mock("@/lib/api", () => ({
  getRunCases: vi.fn(),
}));

const mockedGetRunCases = vi.mocked(getRunCases);

function result(resultId: string, reason: string): Result {
  return {
    result_id: resultId,
    verdict: "ERROR",
    reason,
  } as Result;
}

function caseWithResults(
  caseId: string,
  results: Result[],
  pair?: CaseWithResults[],
): CaseWithResults {
  return { case_id: caseId, results, pair } as CaseWithResults;
}

describe("loadErrorReasonCounts", () => {
  beforeEach(() => {
    mockedGetRunCases.mockReset();
  });

  it("loads every ERROR-filtered page and groups distinct result reasons", async () => {
    const firstPage = caseWithResults("case-1", [
      result("result-1", "  Provider   timed out "),
    ]);
    firstPage.pair = [
      caseWithResults("case-1b", [
        result("result-1", "Provider timed out"),
        result("result-2", "Invalid API key"),
      ]),
    ];
    const secondPage = caseWithResults("case-101", [
      result("result-3", "Provider timed out"),
    ]);

    mockedGetRunCases
      .mockResolvedValueOnce({ items: [firstPage], total: 101 })
      .mockResolvedValueOnce({ items: [secondPage], total: 101 });

    await expect(loadErrorReasonCounts("run-test")).resolves.toEqual([
      { reason: "Provider timed out", count: 2 },
      { reason: "Invalid API key", count: 1 },
    ]);
    expect(mockedGetRunCases).toHaveBeenNthCalledWith(1, "run-test", {
      verdict: "ERROR",
      page: 1,
      page_size: 100,
    });
    expect(mockedGetRunCases).toHaveBeenNthCalledWith(2, "run-test", {
      verdict: "ERROR",
      page: 2,
      page_size: 100,
    });
  });

  it("returns an empty list without requesting later pages when there are no matches", async () => {
    mockedGetRunCases.mockResolvedValueOnce({ items: [], total: 0 });

    await expect(loadErrorReasonCounts("run-test")).resolves.toEqual([]);
    expect(mockedGetRunCases).toHaveBeenCalledTimes(1);
  });
});
