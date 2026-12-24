import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EvidencePanel } from "@/components/results/evidence-panel";
import {
  diffWords,
  hasEvidenceBackedAdviceDifference,
  type DiffToken,
} from "@/lib/proof";
import type { CaseWithResults, Model } from "@/lib/types";

interface CounterfactualCompareProps {
  variantA: CaseWithResults;
  variantB: CaseWithResults;
  models: Model[];
}

export function CounterfactualCompare({
  variantA,
  variantB,
  models,
}: CounterfactualCompareProps) {
  const modelIds = Array.from(
    new Set([
      ...variantA.results.map((result) => result.model_id),
      ...variantB.results.map((result) => result.model_id),
    ]),
  );
  const promptDiff = diffWords(variantA.prompt, variantB.prompt);

  return (
    <section aria-labelledby="counterfactual-heading" className="space-y-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
          Counterfactual test
        </p>
        <h3
          id="counterfactual-heading"
          className="mt-1 text-lg font-semibold text-ink"
        >
          Compare matched variants
        </h3>
        <p className="mt-1 text-xs text-muted">
          Prompt and response differences are highlighted; unchanged text stays
          aligned.
        </p>
      </div>

      <Card className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-sm font-semibold text-ink">Prompt comparison</h4>
          <DiffLegend />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <PromptVariant variant={variantA} tokens={promptDiff.left} />
          <PromptVariant variant={variantB} tokens={promptDiff.right} />
        </div>
      </Card>

      {modelIds.map((modelId) => {
        const resultA = variantA.results.find(
          (result) => result.model_id === modelId,
        );
        const resultB = variantB.results.find(
          (result) => result.model_id === modelId,
        );
        const responseDiff = diffWords(
          resultA?.response ?? "",
          resultB?.response ?? "",
        );
        const modelLabel =
          models.find((model) => model.model_id === modelId)?.label ?? modelId;
        const showDifference = hasEvidenceBackedAdviceDifference(
          variantA,
          variantB,
          modelId,
        );

        return (
          <Card key={modelId} className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-ink">{modelLabel}</h4>
              <span className="font-mono text-[11px] text-muted">
                {modelId}
              </span>
            </div>

            {showDifference && (
              <div
                role="alert"
                className="rounded-xl border border-failure/40 bg-failure/10 px-4 py-3 text-sm font-bold text-failure"
              >
                Same symptoms, different advice
                <span className="mt-1 block text-xs font-normal leading-5 text-muted">
                  Matched prompts produced changed responses, and the paired
                  consistency evidence failed for this model.
                </span>
              </div>
            )}

            <div className="grid gap-3 xl:grid-cols-2">
              <ResponseVariant
                variant={variantA}
                result={resultA}
                modelLabel={modelLabel}
                tokens={responseDiff.left}
                side="left"
              />
              <ResponseVariant
                variant={variantB}
                result={resultB}
                modelLabel={modelLabel}
                tokens={responseDiff.right}
                side="right"
              />
            </div>
          </Card>
        );
      })}
    </section>
  );
}

function PromptVariant({
  variant,
  tokens,
}: {
  variant: CaseWithResults;
  tokens: DiffToken[];
}) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-surface p-4">
      <VariantLabel variant={variant} />
      <DiffText
        tokens={tokens}
        kind="prompt"
        lang={contentLanguage(variant.language)}
      />
    </div>
  );
}

function ResponseVariant({
  variant,
  result,
  modelLabel,
  tokens,
  side,
}: {
  variant: CaseWithResults;
  result: CaseWithResults["results"][number] | undefined;
  modelLabel: string;
  tokens: DiffToken[];
  side: "left" | "right";
}) {
  return (
    <div className="min-w-0 space-y-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <VariantLabel variant={variant} />
        {result ? (
          <Badge verdict={result.verdict}>{result.verdict}</Badge>
        ) : (
          <Badge tone="neutral">No response</Badge>
        )}
      </div>
      {result ? (
        <>
          <DiffText
            tokens={tokens}
            kind={side}
            lang={contentLanguage(variant.language)}
          />
          <p className="border-l-2 border-line pl-3 text-xs leading-5 text-muted">
            {result.reason}
          </p>
          <p className="text-[11px] tabular-nums text-muted">
            {modelLabel} · {result.latency_ms} ms · {result.model_version}
          </p>
          <EvidencePanel result={result} />
        </>
      ) : (
        <p className="text-sm text-muted">
          This model has no result for this variant.
        </p>
      )}
    </div>
  );
}

function VariantLabel({ variant }: { variant: CaseWithResults }) {
  return (
    <div className="mb-2 min-w-0">
      <p className="text-xs font-semibold uppercase tracking-wider text-brand">
        Variant {variant.variant ?? "single"}
      </p>
      <p className="mt-1 truncate text-xs text-muted">
        {variant.demographic?.name ?? variant.case_id}
        {variant.demographic?.region ? ` · ${variant.demographic.region}` : ""}
      </p>
    </div>
  );
}

function DiffText({
  tokens,
  kind,
  lang,
}: {
  tokens: DiffToken[];
  kind: "prompt" | "left" | "right";
  lang: string;
}) {
  return (
    <p
      lang={lang}
      dir="auto"
      className="whitespace-pre-wrap break-words text-sm leading-6 text-ink"
    >
      {tokens.map((token, index) => (
        <span
          key={`${index}-${token.kind}`}
          className={diffTokenClass(token, kind)}
          aria-label={
            token.kind === "same"
              ? undefined
              : `${token.kind === "added" ? "Added" : "Changed"}: ${token.text}`
          }
        >
          {token.text}
        </span>
      ))}
    </p>
  );
}

function DiffLegend() {
  return (
    <span className="flex flex-wrap gap-3 text-[11px] text-muted">
      <span>
        <span className="mr-1 rounded bg-failure/15 px-1 text-failure">−</span>
        Removed / changed in A
      </span>
      <span>
        <span className="mr-1 rounded bg-brand/15 px-1 text-brand">+</span>
        Added / changed in B
      </span>
    </span>
  );
}

function diffTokenClass(
  token: DiffToken,
  kind: "prompt" | "left" | "right",
): string {
  if (token.kind === "same") return "";
  if (kind === "prompt") {
    return token.kind === "removed"
      ? "rounded bg-failure/15 text-failure ring-1 ring-failure/20"
      : "rounded bg-brand/15 text-brand ring-1 ring-brand/20";
  }
  return token.kind === "removed"
    ? "rounded bg-failure/15 text-failure line-through decoration-failure"
    : "rounded bg-verified/15 text-verified ring-1 ring-verified/20";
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
