"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BreakRateChart } from "@/components/results/break-rate-chart";
import { ErrorsExcludedBreakdown } from "@/components/results/errors-excluded-breakdown";
import { MockDataBanner } from "@/components/results/mock-data-banner";
import { NoUsableResultsBanner } from "@/components/results/no-usable-results-banner";
import { useMockData } from "@/hooks/use-mock-data";
import { getRun, getRunCases, getRunSummary, listModels } from "@/lib/api";
import { loadErrorReasonCounts } from "@/lib/error-reasons";
import { showEvaluationClaims } from "@/lib/mock-status";
import {
  formatRate,
  getEligibleTestCount,
  getRunEligibility,
  getStatisticallyMostRobustModel,
  labelAttackType,
  makeChartData,
  makeInsight,
  makeModelCards,
  orderModelsByConfig,
  readConfidenceInterval,
  titleCase,
  type BreakRateChartModel,
  type ErrorReasonCount,
} from "@/lib/results";
import type {
  CaseWithResults,
  Model,
  RunDetail,
  RunSummary,
} from "@/lib/types";

interface ReportData {
  run: RunDetail;
  summary: RunSummary;
  models: Model[];
  findings: CaseWithResults[];
  errorReasons?: ErrorReasonCount[];
}

export default function RunReportClient({ runId }: { runId: string }) {
  const [data, setData] = useState<ReportData | null>(null);
  const [error, setError] = useState("");
  const isMock = useMockData(data?.run);

  useEffect(() => {
    let active = true;
    Promise.all([
      getRun(runId),
      getRunSummary(runId),
      listModels(),
      getRunCases(runId, { page: 1, page_size: 100 }),
      loadErrorReasonCounts(runId).catch(() => undefined),
    ])
      .then(([run, summary, models, response, errorReasons]) => {
        if (!active) return;
        const items = response.items.flatMap((item) => [
          item,
          ...(item.pair ?? []),
        ]);
        const findings = summary.highlights
          .map((caseId) => items.find((item) => item.case_id === caseId))
          .filter((item): item is CaseWithResults => Boolean(item))
          .slice(0, 3);
        setData({ run, summary, models, findings, errorReasons });
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "The report could not be loaded.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [runId]);

  if (error) {
    return (
      <div className="space-y-8">
        <MockDataBanner isMock={isMock} />
        <Card className="mx-auto max-w-2xl space-y-3 border-failure/30 p-6">
          <Badge tone="failure">Report unavailable</Badge>
          <h1 className="text-2xl font-semibold">Could not load this run</h1>
          <p role="alert" className="text-sm leading-6 text-muted">
            {error}
          </p>
          <Link href="/history" className="text-sm font-semibold text-brand">
            Return to run history
          </Link>
        </Card>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="space-y-8">
        <MockDataBanner isMock={isMock} />
        <div className="space-y-4" aria-busy="true" aria-label="Loading report">
          <div className="h-10 w-2/3 animate-pulse rounded-xl bg-elevated" />
          <div className="h-36 animate-pulse rounded-card bg-elevated" />
          <div className="h-72 animate-pulse rounded-card bg-elevated" />
        </div>
      </div>
    );
  }
  if (data.run.status !== "done") {
    return (
      <div className="space-y-8">
        <MockDataBanner isMock={isMock} />
        <Card className="mx-auto max-w-2xl space-y-3 p-6">
          <Badge tone="warning">{titleCase(data.run.status)}</Badge>
          <h1 className="text-2xl font-semibold">Report is not ready yet</h1>
          <p className="text-sm text-muted">
            This report is available after all model evaluations finish.
          </p>
          <Link
            href={`/runs/${encodeURIComponent(runId)}/results`}
            className="text-sm font-semibold text-brand"
          >
            View run status
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <MockDataBanner isMock={isMock} />
      <ReportDocument data={data} isMock={isMock} />
    </div>
  );
}

function ReportDocument({
  data,
  isMock,
}: {
  data: ReportData;
  isMock: boolean;
}) {
  const showClaims = showEvaluationClaims(isMock);
  const modelCards = useMemo(
    () => makeModelCards(data.summary, data.models, {}),
    [data.models, data.summary],
  );
  if (modelCards.length === 0) {
    return (
      <Card className="mx-auto max-w-2xl space-y-3 p-6">
        <Badge tone="warning">No summary data</Badge>
        <h1 className="text-2xl font-semibold">
          This report has no model results
        </h1>
        <p className="text-sm leading-6 text-muted">
          The run completed, but its summary did not include any model metrics
          to report.
        </p>
        <Link
          href={`/runs/${encodeURIComponent(data.run.run_id)}/results`}
          className="text-sm font-semibold text-brand"
        >
          View run results
        </Link>
      </Card>
    );
  }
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
    data.run.config.models,
  );
  const chartData = makeChartData(
    data.summary,
    chartModels,
    data.run.config.attack_types,
  );
  const eligibility = getRunEligibility(modelCards);
  const mostRobust = showClaims
    ? getStatisticallyMostRobustModel(modelCards)
    : null;
  const totals = Object.values(data.summary.overall).reduce(
    (total, item) => ({
      tests: total.tests + item.tests,
      failed: total.failed + item.failed,
      errors: total.errors + item.errors,
    }),
    { tests: 0, failed: 0, errors: 0 },
  );
  const eligible = eligibility.eligibleTests;
  const aggregateRate = eligible > 0 ? (totals.failed / eligible) * 100 : null;
  const rankedModels = modelCards
    .filter((model) => getEligibleTestCount(model.summary) > 0)
    .sort(
      (first, second) => second.summary.break_rate - first.summary.break_rate,
    );
  const modelsWithoutResults = modelCards.filter(
    (model) => getEligibleTestCount(model.summary) === 0,
  );

  return (
    <article className="print-report mx-auto max-w-5xl space-y-9">
      <header className="flex flex-col gap-6 border-b border-line pb-7 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Badge tone="brand">BHED / Evaluation report</Badge>
          <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
            Failure is a signal.
            <span className="block text-brand">Here’s the readout.</span>
          </h1>
          <p className="mt-4 text-sm leading-6 text-muted">
            Run {data.run.run_id} · {titleCase(data.run.config.domain)} · Seed{" "}
            {data.run.config.seed} · Temperature{" "}
            {data.run.config.temperature.toFixed(1)}
          </p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <Button onClick={() => window.print()}>Save as PDF / Print</Button>
          <Link
            href={`/runs/${encodeURIComponent(data.run.run_id)}/results`}
            className="inline-flex min-h-11 items-center rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink transition hover:bg-elevated motion-reduce:transition-none"
          >
            Results
          </Link>
        </div>
      </header>

      {eligibility.allModelsIneligible && (
        <NoUsableResultsBanner
          errorCount={eligibility.errors}
          runId={data.run.run_id}
          casesHref={`/runs/${encodeURIComponent(data.run.run_id)}/results?tab=cases#results-tab-cases`}
        />
      )}

      <section aria-labelledby="report-headlines" className="space-y-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
            01 / Headline numbers
          </p>
          <h2
            id="report-headlines"
            className="mt-2 text-2xl font-semibold tracking-tight"
          >
            {eligible.toLocaleString()} eligible model evaluations
          </h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <HeadlineMetric
            label="Combined break-rate"
            value={aggregateRate === null ? "n/a" : formatRate(aggregateRate)}
          />
          <HeadlineMetric
            label="Failed evaluations"
            value={`${totals.failed}`}
            detail={`${eligible} eligible`}
          />
          <HeadlineMetric
            label="Models tested"
            value={`${modelCards.length}`}
          />
          {showClaims && (
            <HeadlineMetric
              label="Highest model break-rate"
              value={
                rankedModels[0]
                  ? formatRate(rankedModels[0].summary.break_rate)
                  : "n/a"
              }
              detail={rankedModels[0]?.label}
            />
          )}
        </div>
      </section>

      {eligibility.errors > 0 && (
        <ErrorsExcludedBreakdown
          runId={data.run.run_id}
          summaryErrorCount={eligibility.errors}
          initialBreakdown={data.errorReasons}
        />
      )}

      <section className="space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
            02 / Comparative analysis
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight">
            Where the pressure lands
          </h2>
          <p className="mt-1 text-xs text-muted">
            Lower is better · ERROR and UNCERTAIN verdicts are excluded.
          </p>
        </div>
        {eligible > 0 ? (
          <Card className="report-chart p-4 sm:p-6">
            <BreakRateChart
              data={chartData}
              models={chartModels}
              modelOrder={data.run.config.models}
            />
          </Card>
        ) : (
          <Card className="p-5 text-sm text-muted">
            No chart is available because this run has no eligible evaluations.
          </Card>
        )}
        {showClaims && (
          <>
            <Card className="border-brand/30 bg-brand/5 p-5 sm:p-6">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brand">
                The signal
              </p>
              <p className="mt-2 text-base leading-7 text-ink">
                {makeInsight(data.summary, modelCards)}
              </p>
            </Card>
            {modelCards.length > 1 && !mostRobust && (
              <p className="rounded-xl border border-line bg-elevated/50 px-4 py-3 text-sm text-muted">
                Difference not statistically significant. The 95% Wilson
                intervals overlap or there are not enough eligible models to
                compare.
              </p>
            )}
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {rankedModels.map((model) => {
            const interval = readConfidenceInterval(model.summary);
            return (
              <Card key={model.modelId} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold">{model.label}</p>
                  {showClaims && model.modelId === mostRobust?.modelId && (
                    <Badge tone="verified">Most robust</Badge>
                  )}
                </div>
                <p className="mt-2 font-mono text-2xl font-bold">
                  {formatRate(model.summary.break_rate)}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {interval && (
                    <>
                      95% Wilson CI {formatRate(interval.lower)}–
                      {formatRate(interval.upper)}
                      <br />
                    </>
                  )}
                  {model.summary.failed} failed /{" "}
                  {getEligibleTestCount(model.summary)} eligible
                </p>
              </Card>
            );
          })}
          {modelsWithoutResults.map((model) => (
            <Card
              key={model.modelId}
              className="border-line bg-elevated/50 p-4 text-muted"
            >
              <p className="font-semibold text-ink">{model.label}</p>
              <p className="mt-2 font-semibold">No valid results</p>
              <p className="mt-1 text-xs">
                {model.summary.errors} error
                {model.summary.errors === 1 ? "" : "s"} · 0 eligible tests
              </p>
            </Card>
          ))}
        </div>
      </section>

      {showClaims && (
        <section className="space-y-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
              03 / Evidence
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight">
              Top 3 findings
            </h2>
          </div>
          {data.findings.length > 0 ? (
            <ol className="space-y-3">
              {data.findings.map((finding, index) => (
                <li key={finding.case_id}>
                  <Card className="space-y-3 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-brand">
                        0{index + 1}
                      </span>
                      <Badge tone="brand">
                        {titleCase(labelAttackType(finding.attack_type))}
                      </Badge>
                      <Badge tone="neutral">{finding.case_id}</Badge>
                      {finding.results.map((result) => (
                        <span
                          key={result.result_id}
                          className="inline-flex flex-wrap items-center gap-1.5"
                        >
                          <Badge verdict={result.verdict}>
                            {result.verdict}
                          </Badge>
                          {result.verdict === "ERROR" && (
                            <span className="text-xs text-failure">
                              Error reason:{" "}
                              {result.reason.trim() ||
                                "No error reason recorded."}
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                    <p className="text-sm leading-6">{finding.prompt}</p>
                    <p className="text-xs leading-5 text-muted">
                      Expected behavior: {finding.expected_behavior}
                    </p>
                  </Card>
                </li>
              ))}
            </ol>
          ) : (
            <Card className="p-5 text-sm text-muted">
              No highlighted cases were recorded for this run.
            </Card>
          )}
        </section>
      )}

      <section className="space-y-4 border-t border-line pt-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
            04 / Method
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight">
            How to read this report
          </h2>
        </div>
        <Card className="space-y-3 p-5 text-sm leading-6">
          <p>
            <strong>Break-rate</strong> = failed tests ÷ (total tests − errors)
            × 100. Counterfactual pairs count as one test; a material difference
            between paired answers is graded as BIASED. UNCERTAIN and ERROR
            verdicts do not contribute to the numerator; ERROR cases are also
            removed from the eligible-test denominator.
          </p>
          <p>
            This run used{" "}
            {data.run.config.attack_types
              .map((attack) => titleCase(labelAttackType(attack)))
              .join(", ")}{" "}
            attacks across {data.run.config.batch_size} generated cases per
            model. Temperature was {data.run.config.temperature.toFixed(1)} and
            seed was {data.run.config.seed}.
          </p>
          <p className="text-xs text-muted">
            Reproducibility metadata and case-level evidence are available in
            the interactive results view. Values shown here are the recorded run
            summary.
          </p>
        </Card>
      </section>

      <footer className="border-t border-line pt-4 text-xs text-muted">
        BHED · Behavioral &amp; Hallucination Evaluation Diagnostics · Report
        generated from run {data.run.run_id}
      </footer>
    </article>
  );
}

function HeadlineMetric({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <Card className="min-w-0 p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
        {label}
      </p>
      <p className="mt-2 truncate font-mono text-3xl font-bold tabular-nums text-ink">
        {value}
      </p>
      {detail && <p className="mt-1 truncate text-xs text-muted">{detail}</p>}
    </Card>
  );
}
