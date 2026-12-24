import type { CaseWithResults } from "./types";

/** Apply API-v1-unsupported domain and prompt filters to the returned page. */
export function filterCasesLocally(
  items: CaseWithResults[],
  domain: string,
  promptQuery: string,
): CaseWithResults[] {
  const normalizedQuery = normalizePrompt(promptQuery);
  return items.filter((item) => {
    const matchesDomain = !domain || item.domain === domain;
    const matchesPrompt =
      !normalizedQuery ||
      normalizePrompt(item.prompt).includes(normalizedQuery);
    return matchesDomain && matchesPrompt;
  });
}

export function normalizePrompt(value: string): string {
  return value.normalize("NFC").toLocaleLowerCase();
}
