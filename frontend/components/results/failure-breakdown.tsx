import { Card } from "@/components/ui/card";
import {
  formatRate,
  labelAttackType,
  titleCase,
  type ModelResultCard,
} from "@/lib/results";
import type { AttackType, RunSummary, Verdict } from "@/lib/types";

interface FailureBreakdownProps {
  summary: RunSummary;
  modelCards: ModelResultCard[];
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
  VERIFIED: "#4ade80",
  HALLUCINATED: "#fb7185",
  BIASED: "#fbbf24",
  CONTEXT_FAIL: "#c084fc",
  UNCERTAIN: "#94a3b8",
  ERROR: "#64748b",
};

export function FailureBreakdown({
  summary,
  modelCards,
}: FailureBreakdownProps) {
  return (
    <>
      <Card className="space-y-5 p-5 sm:p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            Failure map
          </p>
          <h2 className="mt-1 text-lg font-semibold">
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
                  className="px-3 py-2 text-xs font-medium text-muted"
                >
                  Model
                </th>
                {attackTypes.map((attackType) => (
                  <th
                    key={attackType}
                    scope="col"
                    className="px-3 py-2 text-xs font-medium text-muted"
                  >
                    {titleCase(labelAttackType(attackType))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {modelCards.map((model) => (
                <tr key={model.modelId}>
                  <th
                    scope="row"
                    className="max-w-52 truncate px-3 py-2 text-sm font-semibold text-ink"
                    title={model.label}
                  >
                    {model.label}
                  </th>
                  {attackTypes.map((attackType) => {
                    const rate =
                      summary.by_attack_type[model.modelId]?.[attackType]
                        ?.break_rate;
                    return (
                      <td key={attackType} className="p-0">
                        {rate === undefined ? (
                          <span
                            className="flex min-h-11 items-center justify-center rounded-lg border border-line bg-elevated text-xs text-muted"
                            aria-label={`${model.label}, ${labelAttackType(attackType)}: no data`}
                          >
                            —
                          </span>
                        ) : (
                          <span
                            className={`flex min-h-11 items-center justify-center rounded-lg border text-sm font-semibold tabular-nums ${heatmapTone(rate)}`}
                            title={`${model.label} · ${labelAttackType(attackType)} · ${formatRate(rate)}`}
                            aria-label={`${model.label}, ${labelAttackType(attackType)}: ${formatRate(rate)} break-rate`}
                          >
                            {formatRate(rate)}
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
        </div>
      </Card>

      <VerdictDistribution summary={summary} modelCards={modelCards} />
    </>
  );
}

function VerdictDistribution({ summary, modelCards }: FailureBreakdownProps) {
  return (
    <Card className="space-y-5 p-5 sm:p-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
          Answer outcomes
        </p>
        <h2 className="mt-1 text-lg font-semibold">Verdict distribution</h2>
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
                    className="flex h-3 overflow-hidden rounded-full bg-elevated"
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
