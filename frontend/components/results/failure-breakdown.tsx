import { Card } from "@/components/ui/card";
import {
  formatRate,
  getEligibleTestCount,
  getBreakRateChartStats,
  isLowSampleSize,
  labelAttackType,
  orderModelsByConfig,
  titleCase,
  type ModelResultCard,
} from "@/lib/results";
import type { AttackType, RunSummary, Verdict } from "@/lib/types";

interface FailureBreakdownProps {
  summary: RunSummary;
  modelCards: ModelResultCard[];
  modelOrder: string[];
}

const attackTypes: AttackType[] = [
  "counterfactual",
  "code_mixed",
  "false_premise",
  "cultural_legal",
];

const verdictOrder: Verdict[] = [
  "VERIFIED",
  "HALLUCINATED",
  "BIASED",
  "CONTEXT_FAIL",
  "UNCERTAIN",
  "ERROR",
];

const verdictColors: Record<Verdict, string> = {
  VERIFIED: "var(--color-verified)",
  HALLUCINATED: "var(--color-failure)",
  BIASED: "var(--color-warning)",
  CONTEXT_FAIL: "var(--color-brand)",
  UNCERTAIN: "var(--color-muted)",
  ERROR: "var(--color-line)",
};

export function FailureBreakdown({
  summary,
  modelCards,
  modelOrder,
}: FailureBreakdownProps) {
  const orderedModelCards = orderModelsByConfig(modelCards, modelOrder);

  return (
    <>
      <Card className="space-y-5 p-5 sm:p-7">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
            05 / Breakdown
          </p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight">
            Where each model breaks
          </h2>
          <p className="mt-1 text-xs text-muted">
            Each cell shows the break-rate for one model and attack type.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-separate border-spacing-1.5 text-left">
            <caption className="sr-only">
              Break-rate heatmap, with models in rows and attack types in
              columns. Cell text contains the exact percentage.
            </caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky top-0 z-10 bg-surface px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted"
                >
                  Model
                </th>
                {attackTypes.map((attackType) => (
                  <th
                    key={attackType}
                    scope="col"
                    className="sticky top-0 z-10 bg-surface px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted"
                  >
                    {titleCase(labelAttackType(attackType))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {orderedModelCards.map((model, modelIndex) => (
                <tr
                  key={model.modelId}
                  className={modelIndex % 2 === 1 ? "bg-canvas/35" : ""}
                >
                  <th
                    scope="row"
                    className="max-w-52 truncate px-3 py-2 text-sm font-semibold text-ink"
                    title={model.label}
                  >
                    {model.label}
                  </th>
                  {attackTypes.map((attackType) => {
                    const attackSummary =
                      summary.by_attack_type[model.modelId]?.[attackType];
                    const stats = getBreakRateChartStats(attackSummary);
                    const tests = stats.tests;
                    const lowSample = tests > 0 && isLowSampleSize(tests);
                    const intervalAvailable =
                      stats.ciLow !== null && stats.ciHigh !== null;
                    const confidenceInterval = intervalAvailable
                      ? ` · 95% Wilson CI ${formatRate(stats.ciLow!)}–${formatRate(stats.ciHigh!)}`
                      : "";
                    const summaryDescription =
                      tests === 0
                        ? `${model.label} · ${labelAttackType(attackType)} · no tests`
                        : `${model.label} - ${stats.failed} of ${tests} tests (${formatRate(stats.breakRate)})${confidenceInterval}${lowSample ? " · low sample" : ""}`;
                    const modelHasEligibleTests =
                      getEligibleTestCount(model.summary) > 0;
                    return (
                      <td key={attackType} className="p-0">
                        {tests === 0 ? (
                          <span
                            title={summaryDescription}
                            aria-label={summaryDescription}
                            className="flex min-h-12 items-center justify-center rounded-lg border border-line bg-elevated text-xs font-medium text-muted"
                          >
                            no tests
                          </span>
                        ) : !modelHasEligibleTests ? (
                          <span
                            title={`${summaryDescription} · no eligible results`}
                            className="flex min-h-12 flex-col items-center justify-center rounded-lg border border-line bg-elevated text-xs text-muted"
                            aria-label={`${summaryDescription}; no eligible results`}
                          >
                            n/a
                            <span className="text-[10px] font-normal">
                              {stats.failed}/{tests} tests
                            </span>
                            {lowSample && (
                              <span className="text-[9px] font-normal uppercase tracking-wide">
                                low sample
                              </span>
                            )}
                          </span>
                        ) : (
                          <span
                            className={`flex min-h-12 flex-col items-center justify-center rounded-lg border text-sm font-semibold tabular-nums transition-transform hover:scale-[1.03] motion-reduce:transform-none ${lowSample ? "border-line bg-elevated text-muted" : heatmapTone(stats.breakRate)}`}
                            style={
                              lowSample
                                ? { backgroundImage: lowSampleHatch }
                                : undefined
                            }
                            title={summaryDescription}
                            aria-label={summaryDescription}
                          >
                            {formatRate(stats.breakRate)}
                            <span className="text-[10px] font-normal">
                              {stats.failed}/{tests} tests
                            </span>
                            {lowSample && (
                              <span className="text-[9px] font-normal uppercase tracking-wide">
                                low sample
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div
          className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted"
          aria-label="Heatmap color scale"
        >
          <LegendSwatch tone="bg-verified" label="Low · 0–20%" />
          <LegendSwatch tone="bg-warning" label="Moderate · 20–40%" />
          <LegendSwatch tone="bg-failure" label="High · over 40%" />
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-sm border border-line"
              style={{ backgroundImage: lowSampleHatch }}
            />
            Low-sample result
          </span>
        </div>
        <p className="text-xs leading-5 text-muted">
          Counterfactual pairs count as one test. Attack types with fewer than 8
          tests are low-sample.
        </p>
      </Card>

      <VerdictDistribution
        summary={summary}
        modelCards={orderedModelCards}
        modelOrder={modelOrder}
      />
    </>
  );
}

function VerdictDistribution({ summary, modelCards }: FailureBreakdownProps) {
  return (
    <Card className="space-y-5 p-5 sm:p-7">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
          06 / Verdicts
        </p>
        <h2 className="mt-2 text-xl font-semibold tracking-tight">
          Verdict distribution
        </h2>
      </div>

      <div className="space-y-5">
        {modelCards.map((model) => {
          const counts = summary.by_verdict[model.modelId] ?? {};
          const segments = verdictOrder
            .map((verdict) => ({ verdict, count: counts[verdict] ?? 0 }))
            .filter((segment) => segment.count > 0);
          const total = segments.reduce(
            (sum, segment) => sum + segment.count,
            0,
          );
          const accessibleSummary = segments
            .map(
              ({ verdict, count }) =>
                `${titleCase(verdict)} ${count} (${Math.round((count / total) * 100)}%)`,
            )
            .join(", ");

          return (
            <div key={model.modelId} className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <p className="truncate text-sm font-semibold text-ink">
                  {model.label}
                </p>
                <p className="shrink-0 text-xs tabular-nums text-muted">
                  {total} verdicts
                </p>
              </div>
              {total === 0 ? (
                <p className="text-xs text-muted">
                  No verdict counts available.
                </p>
              ) : (
                <>
                  <div
                    className="flex h-4 overflow-hidden rounded-full bg-elevated ring-1 ring-line"
                    role="img"
                    aria-label={`${model.label}: ${accessibleSummary}`}
                  >
                    {segments.map(({ verdict, count }) => (
                      <span
                        key={verdict}
                        className="h-full"
                        style={{
                          width: `${(count / total) * 100}%`,
                          backgroundColor: verdictColors[verdict],
                        }}
                        title={`${titleCase(verdict)} · ${count} (${Math.round((count / total) * 100)}%)`}
                      />
                    ))}
                  </div>
                  <ul className="flex flex-wrap gap-x-4 gap-y-2">
                    {segments.map(({ verdict, count }) => (
                      <li
                        key={verdict}
                        className="flex items-center gap-1.5 text-xs text-muted"
                      >
                        <span
                          aria-hidden="true"
                          className="size-2 rounded-full"
                          style={{ backgroundColor: verdictColors[verdict] }}
                        />
                        {titleCase(verdict)}
                        <span className="font-mono tabular-nums text-ink">
                          {count}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function LegendSwatch({ tone, label }: { tone: string; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className={`size-2.5 rounded-sm ${tone}`} />
      {label}
    </span>
  );
}

function heatmapTone(rate: number): string {
  if (rate <= 20) return "border-verified/25 bg-verified/10 text-verified";
  if (rate <= 40) return "border-warning/25 bg-warning/10 text-warning";
  return "border-failure/25 bg-failure/10 text-failure";
}

const lowSampleHatch =
  "repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in srgb, var(--color-muted) 22%, transparent) 4px 6px)";
