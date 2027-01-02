import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { BreakRateChart } from "@/components/results/break-rate-chart";
import { ErrorsExcludedBreakdown } from "@/components/results/errors-excluded-breakdown";
import { FailureBreakdown } from "@/components/results/failure-breakdown";
import { NoUsableResultsBanner } from "@/components/results/no-usable-results-banner";
import { TopFindings } from "@/components/results/top-findings";
import { showEvaluationClaims } from "@/lib/mock-status";
import {
  clamp,
  formatRate,
  getEligibleTestCount,
  getRunEligibility,
  getRateTone,
  getStatisticallyMostRobustModel,
  makeChartData,
  makeInsight,
  orderModelsByConfig,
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
  isMock: boolean;
  onShowCases: () => void;
}

export function ResultsOverview({
  run,
  summary,
  modelCards,
  models,
  isMock,
  onShowCases,
}: ResultsOverviewProps) {
  const showClaims = showEvaluationClaims(isMock);
  const eligibility = getRunEligibility(modelCards);
  if (eligibility.allModelsIneligible) {
    return (
      <div className="space-y-5">
        <NoUsableResultsBanner
          errorCount={eligibility.errors}
          runId={run.run_id}
          casesHref={`/runs/${encodeURIComponent(run.run_id)}/results?tab=cases&verdict=ERROR#results-tab-cases`}
          onCasesClick={onShowCases}
        />
        {eligibility.errors > 0 && (
          <ErrorsExcludedBreakdown
            runId={run.run_id}
            summaryErrorCount={eligibility.errors}
          />
        )}
      </div>
    );
  }

  const mostRobust = showClaims
    ? getStatisticallyMostRobustModel(modelCards)
    : null;
  const chartModels: BreakRateChartModel[] = orderModelsByConfig(
    modelCards.map(({ modelId, label, color, summary: modelSummary }) => {
      const interval = readConfidenceInterval(modelSummary);
      return {
        modelId,
        label,
        color,
        ciLow: interval?.lower ?? null,
        ciHigh: interval?.upper ?? null,
      };
    }),
    run.config.models,
  );
  const chartData = makeChartData(
    summary,
    chartModels,
    run.config.attack_types,
  );

  return (
    <div className="space-y-7">
      <section aria-labelledby="break-rate-heading" className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
              01 / Model resilience
            </p>
            <h2
              id="break-rate-heading"
              className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl"
            >
              How often can they be broken?
            </h2>
          </div>
          <p className="max-w-sm text-xs leading-5 text-muted sm:text-right">
            Break-rate across eligible tests. A lower score means more
            resilience; errors are excluded.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {modelCards.map((model) => (
            <BreakRateCard
              key={model.modelId}
              model={model}
              isMostRobust={model.modelId === mostRobust?.modelId}
            />
          ))}
        </div>
        {showClaims && modelCards.length > 1 && !mostRobust && (
          <p className="rounded-xl border border-line bg-elevated/50 px-4 py-3 text-sm text-muted">
            Difference not statistically significant. The 95% Wilson intervals
            overlap or there are not enough eligible models to compare.
          </p>
        )}
      </section>

      {eligibility.errors > 0 && (
        <ErrorsExcludedBreakdown
          runId={run.run_id}
          summaryErrorCount={eligibility.errors}
        />
      )}

      <Card className="space-y-5 p-5 sm:p-7">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
              02 / Failure profile
            </p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight">
              Where the pressure lands
            </h2>
          </div>
          <p className="text-xs text-muted sm:text-right">
            Grouped comparison · {run.config.attack_types.length} attack types
          </p>
        </div>
        <BreakRateChart
          data={chartData}
          models={chartModels}
          modelOrder={run.config.models}
        />
      </Card>

      {showClaims && (
        <Card className="relative overflow-hidden border-brand/30 bg-brand/5 p-5 sm:p-7">
          <div
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-1 bg-brand"
          />
          <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:gap-6">
            <span
              aria-hidden="true"
              className="grid size-12 place-items-center rounded-full border border-brand/30 bg-brand-soft text-xl text-brand"
            >
              ↗
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
                03 / The signal
              </p>
              <h2 className="mt-2 text-lg font-semibold tracking-tight text-ink">
                What stands out
              </h2>
              <p className="mt-2 max-w-4xl text-base leading-7 text-ink sm:text-lg">
                {makeInsight(summary, modelCards)}
              </p>
              <p className="mt-3 text-xs leading-5 text-muted">
                Failed tests ÷ eligible tests. Counterfactual pairs count once;
                errors are excluded from the denominator.
              </p>
            </div>
          </div>
        </Card>
      )}

      <FailureBreakdown
        summary={summary}
        modelCards={modelCards}
        modelOrder={run.config.models}
      />

      {showClaims && (
        <section aria-labelledby="findings-section-title" className="space-y-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
              04 / Evidence
            </p>
            <h2
              id="findings-section-title"
              className="mt-2 text-2xl font-semibold tracking-tight"
            >
              The cases worth a closer look
            </h2>
          </div>
          <TopFindings
            runId={run.run_id}
            highlights={summary.highlights}
            models={models}
          />
        </section>
      )}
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
  const eligibleTests = getEligibleTestCount(model.summary);
  const hasEligibleResults = eligibleTests > 0;
  const tone = hasEligibleResults
    ? getRateTone(model.summary.break_rate)
    : { text: "text-muted", bar: "bg-line", line: "bg-line" };
  const interval = readConfidenceInterval(model.summary);

  return (
    <Card className="group relative overflow-hidden p-5 transition duration-300 hover:-translate-y-0.5 hover:border-brand/35 motion-reduce:transform-none motion-reduce:transition-none">
      <div
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 w-1 ${tone.line}`}
      />
      <div className="flex items-start justify-between gap-3 pl-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
            Model
          </p>
          <p
            className="mt-1 truncate text-base font-semibold text-ink"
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
        {hasEligibleResults && isMostRobust && (
          <Badge tone="verified" className="shrink-0">
            Most robust
          </Badge>
        )}
      </div>

      {hasEligibleResults ? (
        <>
          <div className="mt-7 flex items-end gap-2 pl-2">
            <span
              className={`text-5xl font-semibold leading-none tracking-tight ${tone.text}`}
            >
              {formatRate(model.summary.break_rate)}
            </span>
            <span className="pb-1 text-xs text-muted">break-rate</span>
          </div>

          <div
            className="ml-2 mt-5 h-2 overflow-hidden rounded-full bg-elevated"
            role="progressbar"
            aria-label={`${model.label} break-rate`}
            aria-valuenow={clamp(model.summary.break_rate, 0, 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${tone.bar}`}
              style={{ width: `${clamp(model.summary.break_rate, 0, 100)}%` }}
            />
          </div>

          <div className="ml-2 mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted">
            <span>
              {model.summary.failed} failed / {eligibleTests} eligible
            </span>
            {interval && (
              <span>
                95% Wilson CI {formatRate(interval.lower)}–
                {formatRate(interval.upper)}
              </span>
            )}
          </div>
          {model.summary.errors > 0 && (
            <p className="ml-2 mt-1 text-[11px] text-muted">
              {model.summary.errors} error
              {model.summary.errors === 1 ? "" : "s"} excluded
            </p>
          )}
        </>
      ) : (
        <div className="ml-2 mt-7 rounded-xl border border-line bg-elevated/60 p-4">
          <p className="text-lg font-semibold text-muted">No valid results</p>
          <p className="mt-1 text-xs text-muted">
            {model.summary.errors} error
            {model.summary.errors === 1 ? "" : "s"} · 0 eligible tests
          </p>
        </div>
      )}
    </Card>
  );
}
