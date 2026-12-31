"use client";

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CounterfactualCompare } from "@/components/results/counterfactual-compare";
import { EvidencePanel } from "@/components/results/evidence-panel";
import { allVariants, caseToMarkdown } from "@/lib/proof";
import { titleCase } from "@/lib/results";
import type { CaseWithResults, Model } from "@/lib/types";

interface CaseDrawerProps {
  item: CaseWithResults;
  models: Model[];
  failureCases: CaseWithResults[];
  onNavigate: (item: CaseWithResults) => void;
  onClose: () => void;
}

export function CaseDrawer({
  item,
  models,
  failureCases,
  onNavigate,
  onClose,
}: CaseDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null);
  const markdownFallbackRef = useRef<HTMLTextAreaElement>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const [showMarkdownFallback, setShowMarkdownFallback] = useState(false);
  const variants = allVariants(item);
  const isPaired = variants.length > 1;
  const variantA = variants.find((variant) => variant.variant === "A") ?? item;
  const variantB = variants.find((variant) => variant.variant === "B");
  const failureIndex = failureCases.findIndex(
    (failure) => failure.case_id === item.case_id,
  );
  const canNavigate = failureIndex >= 0;

  useEffect(() => {
    drawerRef.current?.focus();
  }, []);

  function handleKeyDown(event: React.KeyboardEvent<HTMLElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (!canNavigate) return;

    if (event.key === "ArrowLeft" && failureIndex > 0) {
      event.preventDefault();
      onNavigate(failureCases[failureIndex - 1]);
    } else if (
      event.key === "ArrowRight" &&
      failureIndex < failureCases.length - 1
    ) {
      event.preventDefault();
      onNavigate(failureCases[failureIndex + 1]);
    }
  }

  async function copyMarkdown(): Promise<void> {
    const markdown = caseToMarkdown(item);
    try {
      await navigator.clipboard.writeText(markdown);
      setShowMarkdownFallback(false);
      setCopyStatus("Case proof copied as Markdown.");
    } catch {
      setShowMarkdownFallback(true);
      setCopyStatus(
        "Clipboard access was blocked. Markdown is available below to copy manually.",
      );
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close case proof"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-canvas/80 backdrop-blur-sm"
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="case-proof-title"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="relative z-10 h-full w-full max-w-5xl overflow-y-auto border-l border-line bg-surface p-5 shadow-2xl outline-none sm:p-7"
      >
        <header className="sticky top-0 z-10 -mx-5 -mt-5 mb-5 flex flex-wrap items-start justify-between gap-4 border-b border-line bg-surface/95 px-5 py-4 backdrop-blur sm:-mx-7 sm:-mt-7 sm:px-7">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
              Case proof
            </p>
            <h2
              id="case-proof-title"
              className="mt-2 break-all font-mono text-lg font-semibold text-ink sm:text-xl"
            >
              {item.case_id}
            </h2>
            <div className="mt-2 flex flex-wrap gap-2">
              <Badge tone="neutral">{titleCase(item.domain)}</Badge>
              <Badge tone="brand">{titleCase(item.attack_type)}</Badge>
              {item.pair_id && (
                <Badge tone="neutral">Pair · {item.pair_id}</Badge>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!canNavigate || failureIndex <= 0}
              onClick={() => onNavigate(failureCases[failureIndex - 1])}
              aria-label="Previous failure"
              title="Previous failure (←)"
            >
              ← Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!canNavigate || failureIndex >= failureCases.length - 1}
              onClick={() => onNavigate(failureCases[failureIndex + 1])}
              aria-label="Next failure"
              title="Next failure (→)"
            >
              Next →
            </Button>
            <Button variant="secondary" size="sm" onClick={copyMarkdown}>
              Copy as Markdown
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
          <span className="sr-only" aria-live="polite">
            {copyStatus}
          </span>
        </header>

        <div className="space-y-6 pb-8">
          {showMarkdownFallback && (
            <section
              aria-label="Markdown clipboard fallback"
              className="space-y-2 rounded-xl border border-warning/30 bg-warning/5 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label
                  htmlFor="markdown-fallback"
                  className="text-sm font-semibold text-ink"
                >
                  Copyable Markdown
                </label>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    markdownFallbackRef.current?.focus();
                    markdownFallbackRef.current?.select();
                  }}
                >
                  Select Markdown
                </Button>
              </div>
              <textarea
                ref={markdownFallbackRef}
                id="markdown-fallback"
                readOnly
                rows={8}
                value={caseToMarkdown(item)}
                className="w-full rounded-lg border border-line bg-surface p-3 font-mono text-xs leading-5 text-ink"
              />
            </section>
          )}

          <section aria-labelledby="case-context-heading" className="space-y-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                Case context
              </p>
              <h3
                id="case-context-heading"
                className="mt-2 text-lg font-semibold tracking-tight text-ink"
              >
                Prompt and grading standard
              </h3>
            </div>
            <Card className="space-y-4 p-4 sm:p-5">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">
                  {isPaired
                    ? `Variant ${variantA.variant ?? "A"} prompt`
                    : "Prompt"}
                </h4>
                <p
                  lang={contentLanguage(variantA.language)}
                  dir="auto"
                  className="mt-3 whitespace-pre-wrap border-l-2 border-brand/60 pl-4 text-base leading-7 text-ink"
                >
                  {variantA.prompt}
                </p>
              </div>
              <div className="grid gap-4 border-t border-line pt-4 md:grid-cols-2">
                <ContextBlock
                  label="Expected behavior"
                  value={variantA.expected_behavior}
                />
                <ContextBlock
                  label="Ground truth"
                  value={variantA.ground_truth}
                />
              </div>
            </Card>
          </section>

          {isPaired && variantB ? (
            <CounterfactualCompare
              variantA={variantA}
              variantB={variantB}
              models={models}
            />
          ) : (
            <section
              aria-labelledby="model-results-heading"
              className="space-y-3"
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">
                  Model proof
                </p>
                <h3
                  id="model-results-heading"
                  className="mt-1 text-base font-semibold text-ink"
                >
                  Responses and verdicts
                </h3>
              </div>
              {variantA.results.map((result) => (
                <SingleResult
                  key={result.result_id}
                  result={result}
                  modelLabel={
                    models.find((model) => model.model_id === result.model_id)
                      ?.label ?? result.model_id
                  }
                  language={variantA.language}
                />
              ))}
            </section>
          )}

          <p className="text-xs leading-5 text-muted">
            Verdicts combine deterministic checks and judge rationale. Evidence
            is shown as recorded for this evaluation run.
          </p>
        </div>
      </aside>
    </div>
  );
}

function ContextBlock({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">
        {label}
      </h4>
      <p className="mt-2 text-sm leading-6 text-ink">{value}</p>
    </div>
  );
}

function SingleResult({
  result,
  modelLabel,
  language,
}: {
  result: CaseWithResults["results"][number];
  modelLabel: string;
  language: string;
}) {
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-ink">{modelLabel}</h4>
          <p className="mt-1 text-[11px] text-muted">
            {result.model_version} · {result.latency_ms} ms
          </p>
        </div>
        <Badge verdict={result.verdict}>{result.verdict}</Badge>
      </div>
      <p
        lang={contentLanguage(language)}
        dir="auto"
        className="whitespace-pre-wrap text-sm leading-6 text-ink"
      >
        {result.response}
      </p>
      <p className="border-l-2 border-line pl-3 text-xs leading-5 text-muted">
        {result.reason}
      </p>
      <EvidencePanel result={result} />
    </Card>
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
