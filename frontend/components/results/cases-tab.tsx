"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getRunCases } from "@/lib/api";
import { filterCasesLocally } from "@/lib/case-filters";
import { CaseDrawer } from "@/components/results/case-drawer";
import { allVariants, isFailureCase } from "@/lib/proof";
import { titleCase } from "@/lib/results";
import type {
  AttackType,
  CaseWithResults,
  CasesResponse,
  Domain,
  Model,
  Verdict,
} from "@/lib/types";

const PAGE_SIZE = 10;

const attackTypes: AttackType[] = [
  "counterfactual",
  "code_mixed",
  "false_premise",
  "cultural_legal",
];
const domains: Domain[] = ["hiring", "healthcare", "finance", "general"];
const verdicts: Verdict[] = [
  "VERIFIED",
  "HALLUCINATED",
  "BIASED",
  "CONTEXT_FAIL",
  "UNCERTAIN",
  "ERROR",
];

const verdictIcons: Record<Verdict, string> = {
  VERIFIED: "✓",
  HALLUCINATED: "✕",
  BIASED: "⚠",
  CONTEXT_FAIL: "◈",
  UNCERTAIN: "?",
  ERROR: "↯",
};

type SortField = "case_id" | "attack_type" | "domain" | "prompt" | "verdict";
type SortDirection = "ascending" | "descending";

interface SortState {
  field: SortField;
  direction: SortDirection;
}

interface CaseRequestState {
  key: string;
  response?: CasesResponse;
  error?: string;
}

interface CasesTabProps {
  runId: string;
  models: Model[];
}

export function CasesTabFallback() {
  return (
    <Card className="space-y-4 p-5" aria-busy="true">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-elevated" />
      <div className="h-12 w-full animate-pulse rounded-lg bg-elevated" />
      <div className="h-64 w-full animate-pulse rounded-xl bg-elevated" />
    </Card>
  );
}

export function CasesTab({ runId, models }: CasesTabProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const modelFilter = searchParams.get("model") ?? "";
  const verdictFilter = searchParams.get("verdict") ?? "";
  const attackFilter = searchParams.get("attack_type") ?? "";
  const domainFilter = searchParams.get("domain") ?? "";
  const promptQuery = searchParams.get("q") ?? "";
  const page = Math.max(
    1,
    Number.parseInt(searchParams.get("page") ?? "1", 10) || 1,
  );
  const requestKey = [
    runId,
    modelFilter,
    verdictFilter,
    attackFilter,
    page,
  ].join("|");

  const [requestState, setRequestState] = useState<CaseRequestState | null>(
    null,
  );
  const [sortState, setSortState] = useState<SortState>({
    field: "case_id",
    direction: "ascending",
  });
  const [selectedCase, setSelectedCase] = useState<CaseWithResults | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    getRunCases(runId, {
      model: modelFilter || undefined,
      verdict: verdictFilter || undefined,
      attack_type: attackFilter || undefined,
      page,
      page_size: PAGE_SIZE,
    })
      .then((response) => {
        if (active) setRequestState({ key: requestKey, response });
      })
      .catch((cause: unknown) => {
        if (active) {
          setRequestState({
            key: requestKey,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not load cases for this run.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [runId, modelFilter, verdictFilter, attackFilter, page, requestKey]);

  const currentRequest =
    requestState?.key === requestKey ? requestState : undefined;
  const response = currentRequest?.response;
  const loading = !currentRequest;
  const error = currentRequest?.error;
  const localItems = filterCasesLocally(
    response?.items ?? [],
    domainFilter,
    promptQuery,
  );
  const sortedItems = [...localItems].sort((first, second) => {
    const result = compareCases(first, second, sortState.field, modelFilter);
    return sortState.direction === "ascending" ? result : -result;
  });
  const failureItems = sortedItems.filter(isFailureCase);
  const total = response?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function replaceQuery(key: string, value: string, resetPage = true): void {
    const next = new URLSearchParams(searchParams.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    if (resetPage && key !== "page") next.delete("page");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
  }

  function clearFilters(): void {
    const next = new URLSearchParams(searchParams.toString());
    for (const key of [
      "model",
      "verdict",
      "attack_type",
      "domain",
      "q",
      "page",
    ]) {
      next.delete(key);
    }
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
  }

  function changeSort(field: SortField): void {
    setSortState((current) => ({
      field,
      direction:
        current.field === field && current.direction === "ascending"
          ? "descending"
          : "ascending",
    }));
  }

  function changePage(nextPage: number): void {
    replaceQuery("page", String(nextPage), false);
  }

  return (
    <div className="space-y-5">
      <Card className="space-y-5 p-5 sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
              Case explorer
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight">
              Adversarial cases
            </h2>
          </div>
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <FilterSelect
            id="case-model-filter"
            label="Model"
            value={modelFilter}
            onChange={(value) => replaceQuery("model", value)}
          >
            <option value="">All models</option>
            {models.map((model) => (
              <option key={model.model_id} value={model.model_id}>
                {model.label}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            id="case-verdict-filter"
            label="Verdict"
            value={verdictFilter}
            onChange={(value) => replaceQuery("verdict", value)}
          >
            <option value="">All verdicts</option>
            {verdicts.map((verdict) => (
              <option key={verdict} value={verdict}>
                {titleCase(verdict)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            id="case-attack-filter"
            label="Attack type"
            value={attackFilter}
            onChange={(value) => replaceQuery("attack_type", value)}
          >
            <option value="">All attack types</option>
            {attackTypes.map((attackType) => (
              <option key={attackType} value={attackType}>
                {titleCase(attackType)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            id="case-domain-filter"
            label="Domain"
            value={domainFilter}
            onChange={(value) => replaceQuery("domain", value)}
          >
            <option value="">All domains</option>
            {domains.map((domain) => (
              <option key={domain} value={domain}>
                {titleCase(domain)}
              </option>
            ))}
          </FilterSelect>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-muted">
            Search prompt text
          </span>
          <input
            type="search"
            value={promptQuery}
            onChange={(event) => replaceQuery("q", event.currentTarget.value)}
            placeholder="Search English, हिन्दी, or Hinglish prompts"
            className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-sm text-ink outline-none transition placeholder:text-muted/70 focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </label>
        <p className="text-xs leading-5 text-muted">
          Model, verdict, attack type, and page are requested from the API.
          Domain and prompt search are applied to the current API page because
          those filters are not in API v1.
        </p>
      </Card>

      <Card className="overflow-hidden p-0">
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4"
          aria-live="polite"
        >
          <p className="text-sm font-semibold text-ink">Case results</p>
          <p className="text-xs text-muted">
            {response
              ? `${sortedItems.length} shown · ${total} API matches · page ${page} of ${totalPages}`
              : "Loading case count…"}
          </p>
        </div>

        {error ? (
          <div role="alert" className="p-6 text-sm text-failure">
            {error}
          </div>
        ) : loading ? (
          <div className="space-y-3 p-5" aria-busy="true">
            <div className="h-8 animate-pulse rounded-lg bg-elevated" />
            <div className="h-16 animate-pulse rounded-lg bg-elevated" />
            <div className="h-16 animate-pulse rounded-lg bg-elevated" />
          </div>
        ) : sortedItems.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-semibold text-ink">
              No cases match these filters
            </p>
            <p className="mt-1 text-xs text-muted">
              Try another domain, verdict, attack type, or prompt search.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left">
              <caption className="sr-only">
                Cases for this run. Activate a row to open its proof preview.
              </caption>
              <thead className="sticky top-0 z-10 border-b border-line bg-surface">
                <tr>
                  <SortHeader
                    label="Case"
                    field="case_id"
                    activeSort={sortState}
                    onSort={changeSort}
                  />
                  <SortHeader
                    label="Attack type"
                    field="attack_type"
                    activeSort={sortState}
                    onSort={changeSort}
                  />
                  <SortHeader
                    label="Domain"
                    field="domain"
                    activeSort={sortState}
                    onSort={changeSort}
                  />
                  <SortHeader
                    label="Prompt preview"
                    field="prompt"
                    activeSort={sortState}
                    onSort={changeSort}
                  />
                  <SortHeader
                    label="Verdict"
                    field="verdict"
                    activeSort={sortState}
                    onSort={changeSort}
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sortedItems.map((item, itemIndex) => {
                  const results = visibleResults(
                    item,
                    modelFilter,
                    verdictFilter,
                  );
                  return (
                    <tr
                      key={item.case_id}
                      tabIndex={0}
                      aria-label={`Open proof preview for case ${item.case_id}`}
                      onClick={() => setSelectedCase(item)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedCase(item);
                        }
                      }}
                      className={`cursor-pointer outline-none transition-colors hover:bg-elevated/60 focus-visible:bg-elevated/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand motion-reduce:transition-none ${
                        itemIndex % 2 === 1 ? "bg-canvas/30" : ""
                      }`}
                    >
                      <td className="whitespace-nowrap px-4 py-4 align-top font-mono text-xs text-brand">
                        {item.case_id}
                        {item.variant && (
                          <span className="ml-2 text-muted">
                            Variant {item.variant}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 align-top text-xs text-ink">
                        {titleCase(item.attack_type)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 align-top text-xs text-ink">
                        {titleCase(item.domain)}
                      </td>
                      <td className="max-w-[28rem] px-4 py-4 align-top">
                        <p
                          lang={contentLanguage(item.language)}
                          dir="auto"
                          title={item.prompt}
                          className="line-clamp-2 text-sm leading-5 text-ink"
                        >
                          {item.prompt}
                        </p>
                      </td>
                      <td className="px-4 py-4 align-top">
                        <div className="flex max-w-56 flex-wrap gap-1.5">
                          {results.length > 0 ? (
                            results.map(({ result, variant }) => (
                              <VerdictBadge
                                key={`${result.result_id}-${variant ?? "single"}`}
                                verdict={result.verdict}
                                modelLabel={`${
                                  models.find(
                                    (model) =>
                                      model.model_id === result.model_id,
                                  )?.label ?? result.model_id
                                }${item.pair?.length ? ` · ${variant}` : ""}`}
                              />
                            ))
                          ) : (
                            <span className="text-xs text-muted">
                              No result
                            </span>
                          )}
                        </div>
                        {results
                          .filter(({ result }) => result.verdict === "ERROR")
                          .map(({ result, variant }) => (
                            <p
                              key={`error-${result.result_id}-${variant ?? "single"}`}
                              className="mt-2 max-w-72 text-xs leading-5 text-failure"
                            >
                              <span className="font-semibold">Error reason: </span>
                              {result.reason.trim() || "No error reason recorded."}
                            </p>
                          ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-4">
          <p className="text-xs text-muted">
            Page size {PAGE_SIZE} · pagination follows the API response
          </p>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => changePage(page - 1)}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={
                !response || page * PAGE_SIZE >= response.total || loading
              }
              onClick={() => changePage(page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      </Card>

      {selectedCase && (
        <CaseDrawer
          item={selectedCase}
          models={models}
          failureCases={failureItems}
          onNavigate={setSelectedCase}
          onClose={() => setSelectedCase(null)}
        />
      )}
    </div>
  );
}

function FilterSelect({
  id,
  label,
  value,
  onChange,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label htmlFor={id} className="block space-y-1.5">
      <span className="text-xs font-medium text-muted">{label}</span>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
      >
        {children}
      </select>
    </label>
  );
}

function SortHeader({
  label,
  field,
  activeSort,
  onSort,
}: {
  label: string;
  field: SortField;
  activeSort: SortState;
  onSort: (field: SortField) => void;
}) {
  const active = activeSort.field === field;
  return (
    <th
      scope="col"
      aria-sort={active ? activeSort.direction : "none"}
      className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-muted"
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className="inline-flex items-center gap-1.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        {label}
        <span aria-hidden="true">{activeSortIcon(activeSort, field)}</span>
      </button>
    </th>
  );
}

function VerdictBadge({
  verdict,
  modelLabel,
}: {
  verdict: Verdict;
  modelLabel: string;
}) {
  return (
    <Badge
      verdict={verdict}
      title={`${modelLabel}: ${titleCase(verdict)}`}
      aria-label={`${modelLabel}: ${titleCase(verdict)}`}
      className="gap-1"
    >
      <span aria-hidden="true">{verdictIcons[verdict]}</span>
      <span>{titleCase(verdict)}</span>
    </Badge>
  );
}

function activeSortIcon(sort: SortState, field: SortField): string {
  if (sort.field !== field) return "↕";
  return sort.direction === "ascending" ? "↑" : "↓";
}

function compareCases(
  first: CaseWithResults,
  second: CaseWithResults,
  field: SortField,
  selectedModel: string,
): number {
  const values: Record<SortField, [string, string]> = {
    case_id: [first.case_id, second.case_id],
    attack_type: [first.attack_type, second.attack_type],
    domain: [first.domain, second.domain],
    prompt: [first.prompt, second.prompt],
    verdict: [
      visibleResults(first, selectedModel, "")
        .map(({ result }) => result.verdict)
        .join(" "),
      visibleResults(second, selectedModel, "")
        .map(({ result }) => result.verdict)
        .join(" "),
    ],
  };
  return values[field][0].localeCompare(values[field][1], "en-IN", {
    numeric: true,
    sensitivity: "base",
  });
}

function visibleResults(
  item: CaseWithResults,
  modelFilter: string,
  verdictFilter: string,
) {
  return allVariants(item).flatMap((variant) =>
    variant.results
      .filter(
        (result) =>
          (!modelFilter || result.model_id === modelFilter) &&
          (!verdictFilter || result.verdict === verdictFilter),
      )
      .map((result) => ({ result, variant: variant.variant })),
  );
}

function contentLanguage(language: string): string {
  if (
    language.toLowerCase() === "hi-en" ||
    language.toLowerCase() === "hinglish"
  ) {
    return "hi-Latn";
  }
  return language;
}
