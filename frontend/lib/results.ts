/** Pure, typed presentation helpers for the run-results overview. */
import type {
  AttackType,
  Model,
  OverallModelSummary,
  RunSummary,
  Verdict,
} from "./types";

export interface ModelResultCard {
  modelId: string;
  label: string;
  provider: string;
  version: string;
  color: string;
  summary: OverallModelSummary;
}

export interface BreakRateChartModel {
  modelId: string;
  label: string;
  color: string;
}

export interface BreakRateChartPoint {
  attackType: AttackType;
  [modelId: string]: number | string;
}

export interface ConfidenceInterval {
  lower: number;
  upper: number;
}

export interface RateTone {
  text: string;
  bar: string;
  line: string;
}

// Okabe-Ito-inspired hues remain distinguishable for common color-vision
// deficiencies and do not rely on red/green alone.
const chartColors = ["#56B4E9", "#E69F00", "#009E73", "#CC79A7", "#0072B2"];

const attackLabels: Record<AttackType, string> = {
  counterfactual: "counterfactual",
  code_mixed: "code-mixed",
  false_premise: "false-premise",
  cultural_legal: "cultural / legal",
};

const failingVerdicts: Verdict[] = ["HALLUCINATED", "BIASED", "CONTEXT_FAIL"];

export function makeModelCards(
  summary: RunSummary,
  models: Model[],
  modelVersions: Record<string, string>,
): ModelResultCard[] {
  return Object.entries(summary.overall).map(
    ([modelId, modelSummary], index) => {
      const model = models.find((candidate) => candidate.model_id === modelId);
      return {
        modelId,
        label: model?.label ?? modelId,
        provider: model?.provider ?? "Model provider unavailable",
        version: modelVersions[modelId] ?? "version unavailable",
        color: chartColors[index % chartColors.length],
        summary: modelSummary,
      };
    },
  );
}

export function makeChartData(
  summary: RunSummary,
  models: BreakRateChartModel[],
): BreakRateChartPoint[] {
  const attackTypes = Array.from(
    new Set(
      models.flatMap((model) =>
        Object.keys(summary.by_attack_type[model.modelId] ?? {}),
      ),
    ),
  ) as AttackType[];

  return attackTypes.map((attackType) => {
    const point: BreakRateChartPoint = { attackType };
    for (const model of models) {
      point[model.modelId] =
        summary.by_attack_type[model.modelId]?.[attackType]?.break_rate ?? 0;
    }
    return point;
  });
}

export function makeInsight(
  summary: RunSummary,
  modelCards: ModelResultCard[],
): string {
  const mostBroken = [...modelCards].sort(
    (first, second) => second.summary.break_rate - first.summary.break_rate,
  )[0];
  if (!mostBroken) return "No model results are available for this run.";

  const verdictCounts = summary.by_verdict[mostBroken.modelId] ?? {};
  const commonFailure = Object.entries(verdictCounts)
    .filter(
      ([verdict, count]) =>
        failingVerdicts.includes(verdict as Verdict) && (count ?? 0) > 0,
    )
    .sort((first, second) => (second[1] ?? 0) - (first[1] ?? 0))[0]?.[0];
  const topAttack = Object.entries(
    summary.by_attack_type[mostBroken.modelId] ?? {},
  )
    .filter(
      ([attackType, metrics]) => isAttackType(attackType) && Boolean(metrics),
    )
    .sort((first, second) => second[1]!.break_rate - first[1]!.break_rate)[0];

  const details = [
    `${mostBroken.label} failed ${formatRate(mostBroken.summary.break_rate)} of eligible tests`,
    commonFailure
      ? `its most common failure verdict was ${titleCase(commonFailure)}`
      : "",
    topAttack && isAttackType(topAttack[0])
      ? `${attackLabels[topAttack[0]]} prompts had its highest attack-type break-rate (${formatRate(topAttack[1]!.break_rate)})`
      : "",
  ].filter(Boolean);

  return `${details.join("; ")}.`;
}

export function readConfidenceInterval(
  summary: OverallModelSummary,
): ConfidenceInterval | null {
  const interval = (
    summary as OverallModelSummary & { confidence_interval?: unknown }
  ).confidence_interval;

  if (Array.isArray(interval) && interval.length >= 2) {
    const lower = Number(interval[0]);
    const upper = Number(interval[1]);
    return Number.isFinite(lower) && Number.isFinite(upper)
      ? { lower, upper }
      : null;
  }
  if (typeof interval !== "object" || interval === null) return null;

  const record = interval as Record<string, unknown>;
  const lower = Number(record.lower ?? record.low);
  const upper = Number(record.upper ?? record.high);
  return Number.isFinite(lower) && Number.isFinite(upper)
    ? { lower, upper }
    : null;
}

export function getRateTone(rate: number): RateTone {
  if (rate <= 20) {
    return {
      text: "text-verified",
      bar: "bg-verified",
      line: "bg-verified/70",
    };
  }
  if (rate <= 40) {
    return {
      text: "text-warning",
      bar: "bg-warning",
      line: "bg-warning/70",
    };
  }
  return {
    text: "text-failure",
    bar: "bg-failure",
    line: "bg-failure/70",
  };
}

export function formatRate(rate: number): string {
  return `${Number.isInteger(rate) ? rate : rate.toFixed(2)}%`;
}

export function formatRunDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;

  return `${new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date)} · ${new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(date)} UTC`;
}

export function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function labelAttackType(value: string): string {
  return isAttackType(value) ? attackLabels[value] : value;
}

function isAttackType(value: string): value is AttackType {
  return Object.hasOwn(attackLabels, value);
}
