"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CaseDrawer } from "@/components/results/case-drawer";
import { getRunCase } from "@/lib/api";
import { isFailureCase } from "@/lib/proof";
import { titleCase } from "@/lib/results";
import type { CaseWithResults, Model } from "@/lib/types";

interface TopFindingsProps {
  runId: string;
  highlights: string[];
  models: Model[];
}

interface FindingsState {
  requestKey: string;
  items: CaseWithResults[];
  error: string;
}

export function TopFindings({ runId, highlights, models }: TopFindingsProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [findingsState, setFindingsState] = useState<FindingsState | null>(
    null,
  );
  const [selectedCase, setSelectedCase] = useState<CaseWithResults | null>(
    null,
  );
  const highlightKey = highlights.join("\u0000");
  const requestKey = `${runId}\u0001${highlightKey}`;

  useEffect(() => {
    let active = true;
    const highlightIds = highlightKey ? highlightKey.split("\u0000") : [];
    Promise.all(
      highlightIds.map(async (caseId) => {
        try {
          const item = await getRunCase(runId, caseId);
          return item.case_id === caseId || item.pair_id === caseId
            ? item
            : null;
        } catch {
          return null;
        }
      }),
    )
      .then((items) => {
        if (active) {
          const validFindings = items.filter(
            (item): item is CaseWithResults => item !== null,
          );
          setFindingsState({
            requestKey,
            items: validFindings,
            error:
              validFindings.length === 0 && highlightIds.length > 0
                ? "Highlighted cases are not available for this run."
                : "",
          });
          setActiveIndex(0);
        }
      })
      .catch(() => {
        if (active) {
          setFindingsState({
            requestKey,
            items: [],
            error: "Could not load highlighted cases.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [runId, highlightKey, requestKey]);

  const currentFindings =
    findingsState?.requestKey === requestKey ? findingsState : undefined;
  const findings = currentFindings?.items ?? [];
  const loading = !currentFindings;
  const error = currentFindings?.error ?? "";
  const activeFinding = findings[activeIndex];
  const failureCases = findings.filter(isFailureCase);

  function moveBy(offset: number): void {
    setActiveIndex(
      (index) => (index + offset + findings.length) % findings.length,
    );
  }

  return (
    <>
      <Card
        aria-labelledby="top-findings-heading"
        className="overflow-hidden border-brand/25 bg-gradient-to-br from-brand/10 via-surface to-surface p-5 sm:p-7"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
              Evidence-led summary
            </p>
            <h2
              id="top-findings-heading"
              className="mt-2 text-xl font-semibold tracking-tight text-ink"
            >
              Top Findings
            </h2>
            <p className="mt-1 text-xs leading-5 text-muted">
              Highest-signal cases selected from the completed run.
            </p>
          </div>
          {findings.length > 1 && (
            <div className="flex items-center gap-2">
              <p
                className="mr-1 text-xs tabular-nums text-muted"
                aria-live="polite"
                aria-atomic="true"
              >
                {activeIndex + 1} / {findings.length}
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => moveBy(-1)}
                aria-label="Previous top finding"
              >
                ←
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => moveBy(1)}
                aria-label="Next top finding"
              >
                →
              </Button>
            </div>
          )}
        </div>

        {loading ? (
          <div
            className="mt-6 space-y-3"
            aria-busy="true"
            aria-label="Loading top findings"
          >
            <div className="h-4 w-44 animate-pulse rounded bg-elevated" />
            <div className="h-16 w-full animate-pulse rounded-xl bg-elevated" />
          </div>
        ) : error ? (
          <p role="status" className="mt-4 text-sm text-muted">
            {error}
          </p>
        ) : activeFinding ? (
          <div
            key={activeFinding.case_id}
            className="mt-6 grid gap-5 border-t border-line/80 pt-5 md:grid-cols-[minmax(0,1fr)_auto]"
            aria-live="polite"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">
                  {titleCase(activeFinding.attack_type)}
                </Badge>
                <Badge tone="neutral">{titleCase(activeFinding.domain)}</Badge>
                {activeFinding.pair && activeFinding.pair.length > 0 && (
                  <Badge tone="warning">Counterfactual pair</Badge>
                )}
              </div>
              <p className="mt-4 font-mono text-[11px] text-muted">
                {activeFinding.case_id}
              </p>
              <p
                lang={contentLanguage(activeFinding.language)}
                dir="auto"
                className="mt-3 line-clamp-3 text-base leading-7 text-ink"
              >
                {activeFinding.prompt}
              </p>
              <p className="mt-4 border-l-2 border-brand/50 pl-3 text-xs leading-5 text-muted">
                {activeFinding.expected_behavior}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {activeFinding.results.map((result) => (
                  <Badge key={result.result_id} verdict={result.verdict}>
                    {models.find((model) => model.model_id === result.model_id)
                      ?.label ?? result.model_id}
                    {" · "}
                    {result.verdict}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="flex items-end md:justify-end">
              <Button
                variant="secondary"
                onClick={() => setSelectedCase(activeFinding)}
              >
                Inspect proof
              </Button>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted">
            No highlighted findings were recorded for this run.
          </p>
        )}
      </Card>

      {selectedCase && (
        <CaseDrawer
          item={selectedCase}
          models={models}
          failureCases={failureCases}
          onNavigate={setSelectedCase}
          onClose={() => setSelectedCase(null)}
        />
      )}
    </>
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
