import { getRunCases } from "@/lib/api";
import type { CaseWithResults } from "@/lib/types";
import { countErrorReasons, type ErrorReasonCount } from "@/lib/results";

const ERROR_CASES_PAGE_SIZE = 100;

export async function loadErrorReasonCounts(
  runId: string,
): Promise<ErrorReasonCount[]> {
  const firstPage = await getRunCases(runId, {
    verdict: "ERROR",
    page: 1,
    page_size: ERROR_CASES_PAGE_SIZE,
  });
  const pageCount = Math.ceil(firstPage.total / ERROR_CASES_PAGE_SIZE);
  const remainingPages = await Promise.all(
    Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) =>
      getRunCases(runId, {
        verdict: "ERROR",
        page: index + 2,
        page_size: ERROR_CASES_PAGE_SIZE,
      }),
    ),
  );
  const items = [firstPage, ...remainingPages].flatMap((page) => page.items);
  const seenResultIds = new Set<string>();
  const reasons: string[] = [];

  for (const item of items) {
    for (const variant of allVariants(item)) {
      for (const result of variant.results) {
        if (result.verdict !== "ERROR" || seenResultIds.has(result.result_id)) {
          continue;
        }
        seenResultIds.add(result.result_id);
        reasons.push(result.reason);
      }
    }
  }

  return countErrorReasons(reasons);
}

function allVariants(item: CaseWithResults): CaseWithResults[] {
  return [item, ...(item.pair ?? [])];
}
