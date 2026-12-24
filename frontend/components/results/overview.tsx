import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { BreakRateChart } from "@/components/results/break-rate-chart";
import { FailureBreakdown } from "@/components/results/failure-breakdown";
import { TopFindings } from "@/components/results/top-findings";
import {
  clamp,
  formatRate,
  getRateTone,
  makeChartData,
  makeInsight,
  readConfidenceInterval,
  type BreakRateChartModel,
  type ModelResultCard,
} from "@/lib/results";
import type { Model, RunDetail, RunSummary } from "@/lib/types";

interface ResultsOverviewProps {
  run: RunDetail;
  summary: RunSummary;
  modelCards: ModelResultCard[];
  models: Model[];
}

export function ResultsOverview({
  run,
  summary,
  modelCards,
  models,
}: ResultsOverviewProps) {
  const mostRobust = [...modelCards].sort(
    (first, second) => first.summary.break_rate - second.summary.break_rate,
  )[0];
  const chartModels: BreakRateChartModel[] = modelCards.map((model) => ({
    modelId: model.modelId,
    label: model.label,
    color: model.color,
  }));
  const chartData = makeChartData(summary, chartModels);

  return (
    <div className="space-y-7">
      <TopFindings
        runId={run.run_id}
        highlights={summary.highlights}
        models={models}
      />

      <section aria-labelledby="break-rate-heading" className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
              Model resilience
            </p>
            <h2
              id="break-rate-heading"
              className="mt-1 text-xl font-semibold tracking-tight"
            >
              Break-rate by model
            </h2>
          </div>
          <p className="text-xs text-muted">
            Lower is better · errors are excluded from the denominator
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {modelCards.map((model) => (
            <BreakRateCard
              key={model.modelId}
              model={model}
              isMostRobust={model.modelId === mostRobust.modelId}
            />
          ))}
        </div>
      </section>

      <Card className="space-y-4 p-5 sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
              Failure profile
            </p>
            <h2 className="mt-1 text-lg font-semibold">
              Break-rate by attack type
            </h2>
          </div>
          <p className="text-xs text-muted">
            Grouped comparison · {run.config.attack_types.length} attack types
          </p>
        </div>
        <BreakRateChart data={chartData} models={chartModels} />
      </Card>

      <FailureBreakdown summary={summary} modelCards={modelCards} />

      <Card className="flex gap-4 border-brand/25 bg-brand/5 p-5 sm:p-6">
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-lg text-brand"
        >
          ✦
        </span>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
            What stands out
          </p>
          <p className="mt-2 text-sm leading-6 text-ink">
            {makeInsight(summary, modelCards)}
          </p>
          <p className="mt-2 text-xs text-muted">
            Break-rate uses failed tests divided by completed, non-error tests.
          </p>
        </div>
      </Card>
    </div>
  );
}

function BreakRateCard({
  model,
  isMostRobust,
}: {
  model: ModelResultCard;
  isMostRobust: boolean;
}) {
  const tone = getRateTone(model.summary.break_rate);
  const eligibleTests = Math.max(0, model.summary.tests - model.summary.errors);
  const interval = readConfidenceInterval(model.summary);

  return (
    <Card className="relative overflow-hidden p-5">
      <div
        aria-hidden="true"
        className={`absolute inset-x-0 top-0 h-px ${tone.line}`}
      />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p
            className="truncate text-sm font-semibold text-ink"
            title={model.label}
          >
            {model.label}
          </p>
          <p
            className="mt-1 truncate text-xs text-muted"
            title={model.provider}
          >
            {model.provider} · {model.version}
          </p>
        </div>
        {isMostRobust && (
          <Badge tone="verified" className="shrink-0">
            Most robust
          </Badge>
        )}
      </div>

      <div className="mt-6 flex items-end gap-2">
        <span
          className={`text-5xl font-semibold leading-none tracking-tight ${tone.text}`}
        >
          {formatRate(model.summary.break_rate)}
        </span>
        <span className="pb-1 text-sm text-muted">break-rate</span>
      </div>

      <div
        className="mt-5 h-2 overflow-hidden rounded-full bg-elevated"
        role="progressbar"
        aria-label={`${model.label} break-rate`}
        aria-valuenow={clamp(model.summary.break_rate, 0, 100)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${tone.bar}`}
          style={{ width: `${clamp(model.summary.break_rate, 0, 100)}%` }}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted">
        <span>
          {model.summary.failed} failed / {eligibleTests} eligible
        </span>
        {interval && (
          <span>
            95% CI {formatRate(interval.lower)}–{formatRate(interval.upper)}
          </span>
        )}
      </div>
      {model.summary.errors > 0 && (
        <p className="mt-1 text-[11px] text-muted">
          {model.summary.errors} error{model.summary.errors === 1 ? "" : "s"}{" "}
          excluded
        </p>
      )}
    </Card>
  );
}
