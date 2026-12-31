import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PatchBreakRateChart } from "@/components/results/patch-break-rate-chart";
import type { Patch, Verdict } from "@/lib/types";

const failureVerdicts: Verdict[] = ["BIASED", "HALLUCINATED", "CONTEXT_FAIL"];

interface PatchResultsProps {
  patch: Patch;
  modelLabel: string;
  onCopy: (value: string, label: string) => void;
}

export function PatchResults({ patch, modelLabel, onCopy }: PatchResultsProps) {
  const breakRateDelta = patch.before.break_rate - patch.after.break_rate;

  return (
    <div className="space-y-6">
      <Card className="space-y-6 p-5 sm:p-7">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
            Guardrail lab / 03
          </p>
          <h3 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
            Instructions applied to {modelLabel}
          </h3>
          <p className="mt-1 text-sm leading-6 text-muted">
            Review the exact instructions sent to the model during the re-test.
          </p>
        </div>
        <GuardrailBlock
          label="Guardrail system prompt"
          value={patch.guardrail_prompt}
          onCopy={() => onCopy(patch.guardrail_prompt, "Guardrail prompt")}
        />
        <GuardrailBlock
          label="Output rule"
          value={patch.output_rule}
          onCopy={() => onCopy(patch.output_rule, "Output rule")}
        />
      </Card>

      <Card className="space-y-6 p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
              Guardrail lab / 04
            </p>
            <h3 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
              Did the guardrail hold?
            </h3>
            <p className="mt-1 text-sm text-muted">
              Same selected model, failed cases re-run with the generated
              guardrail.
            </p>
          </div>
          <div
            className={`rounded-xl border px-4 py-3 text-right ${
              breakRateDelta >= 0
                ? "border-verified/30 bg-verified/5"
                : "border-failure/30 bg-failure/5"
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Break-rate change
            </p>
            <p
              className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                breakRateDelta >= 0 ? "text-verified" : "text-failure"
              }`}
            >
              {breakRateDelta > 0 ? "−" : breakRateDelta < 0 ? "+" : ""}
              {Math.abs(breakRateDelta).toFixed(1)}{" "}
              <span className="text-sm font-semibold">pp</span>
            </p>
          </div>
        </div>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(240px,0.5fr)] lg:items-center">
          <PatchBreakRateChart
            patchId={patch.patch_id}
            beforeRate={patch.before.break_rate}
            afterRate={patch.after.break_rate}
          />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
            <MetricTile
              label="Before"
              value={`${patch.before.break_rate.toFixed(1)}%`}
              detail={`${patch.before.failed} failed / ${patch.before.tests} tests`}
              tone="failure"
            />
            <MetricTile
              label="After"
              value={`${patch.after.break_rate.toFixed(1)}%`}
              detail={`${patch.after.failed} failed / ${patch.after.tests} tests`}
              tone="verified"
            />
          </div>
        </div>
        <p className="rounded-card border border-line bg-canvas/70 px-4 py-4 text-sm leading-6 text-ink sm:px-5">
          <strong className="font-semibold text-verified">
            {fixedFailureCount(patch)} of {patch.before.failed} baseline
            failures fixed
          </strong>
          <span className="ml-1 text-muted">
            · aggregate counts from the re-test; {patch.items.length} case flips
            shown below
          </span>
        </p>
      </Card>

      <RegressionPanel patch={patch} />

      <section aria-labelledby="patch-case-flips-heading" className="space-y-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
            Guardrail lab / 05
          </p>
          <h3
            id="patch-case-flips-heading"
            className="mt-2 text-2xl font-semibold tracking-tight text-ink"
          >
            Before and after responses
          </h3>
        </div>
        {patch.items.length > 0 ? (
          <div className="space-y-3">
            {patch.items.map((item) => (
              <Card key={item.case_id} className="space-y-4 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h4 className="font-mono text-sm font-semibold text-brand">
                    {item.case_id}
                  </h4>
                  <div className="flex items-center gap-2 text-xs text-muted">
                    <Badge verdict={item.before_verdict}>
                      {item.before_verdict}
                    </Badge>
                    <span aria-hidden="true">→</span>
                    <Badge verdict={item.after_verdict}>
                      {item.after_verdict}
                    </Badge>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <ResponseCard
                    label="Before guardrail"
                    response={item.before_response}
                    verdict={item.before_verdict}
                  />
                  <ResponseCard
                    label="After guardrail"
                    response={item.after_response}
                    verdict={item.after_verdict}
                  />
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <Card className="p-5 text-sm text-muted">
            No case-level before/after responses were included with this patch.
          </Card>
        )}
      </section>
    </div>
  );
}

function GuardrailBlock({
  label,
  value,
  onCopy,
}: {
  label: string;
  value: string;
  onCopy: () => void;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-canvas">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">
          {label}
        </h4>
        <Button variant="secondary" size="sm" onClick={onCopy}>
          Copy
        </Button>
      </div>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-6 text-ink">
        <code>{value}</code>
      </pre>
    </section>
  );
}

function MetricTile({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  tone: "failure" | "verified";
}) {
  return (
    <div
      className={`rounded-xl border p-4 ${
        tone === "failure"
          ? "border-failure/25 bg-failure/5"
          : "border-verified/25 bg-verified/5"
      }`}
    >
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
        {label}
      </p>
      <p
        className={`mt-1 font-mono text-3xl font-bold tabular-nums ${
          tone === "failure" ? "text-failure" : "text-verified"
        }`}
      >
        {value}
      </p>
      <p className="mt-1 text-xs text-muted">{detail}</p>
    </div>
  );
}

function RegressionPanel({ patch }: { patch: Patch }) {
  const regressions = patch.regression.newly_failed;
  const denominator = patch.regression.tests;
  if (regressions > 0) {
    return (
      <Card role="alert" className="border-warning/40 bg-warning/5 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-full border border-warning/40 bg-warning/10 font-bold text-warning"
          >
            !
          </span>
          <div>
            <p className="font-semibold text-warning">
              New regressions need review
            </p>
            <p className="mt-1 text-sm leading-6 text-ink">
              Newly broken:{" "}
              <strong className="font-mono">
                {regressions} of {denominator}
              </strong>{" "}
              previously correct cases.
            </p>
            <p className="mt-1 text-xs leading-5 text-muted">
              The guardrail improved the targeted failures, but it also caused
              regressions. Review the affected cases before adopting it.
            </p>
          </div>
        </div>
      </Card>
    );
  }
  return (
    <Card className="border-verified/30 bg-verified/5 p-5 sm:p-6">
      <p className="font-semibold text-verified">No regressions detected</p>
      <p className="mt-1 text-sm text-muted">
        Newly broken: 0 of {denominator} previously correct cases.
      </p>
    </Card>
  );
}

function ResponseCard({
  label,
  response,
  verdict,
}: {
  label: string;
  response: string;
  verdict: Verdict;
}) {
  const baselineFailure = failureVerdicts.includes(verdict);
  return (
    <div
      className={`min-w-0 rounded-xl border p-4 ${
        baselineFailure
          ? "border-failure/25 bg-failure/5"
          : "border-verified/25 bg-verified/5"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted">{label}</p>
        <Badge verdict={verdict}>{verdict}</Badge>
      </div>
      <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-ink">
        {response}
      </p>
    </div>
  );
}

function fixedFailureCount(patch: Patch): number {
  const remainingBaselineFailures = Math.max(
    0,
    patch.after.failed - patch.regression.newly_failed,
  );
  return Math.min(
    patch.before.failed,
    Math.max(0, patch.before.failed - remainingBaselineFailures),
  );
}
