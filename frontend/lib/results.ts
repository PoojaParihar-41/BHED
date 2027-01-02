/** Pure, typed presentation helpers for the run-results overview. */
import type {
  AttackType,
  AttackTypeSummary,
  Model,
  OverallModelSummary,
  RunConfig,
  RunProgress,
  RunSummary,
  Verdict,
} from "./types";
import { splitBatch } from "./split";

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
  ciLow?: number | null;
  ciHigh?: number | null;
}

export interface BreakRateChartPoint {
  attackType: AttackType;
  [modelId: string]: number | string | null;
}

export interface BreakRateChartStats {
  tests: number;
  failed: number;
  breakRate: number;
  ciLow: number | null;
  ciHigh: number | null;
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

export interface ModelProgressDisplay {
  completed: number;
  percent: number;
  finished: boolean;
}

/** Clamp displayed progress to the model's assigned case count. */
export function getModelProgress(
  completed: number,
  total: number,
  runDone = false,
): ModelProgressDisplay {
  const safeTotal = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  const safeCompleted =
    Number.isFinite(completed) && completed > 0 ? Math.floor(completed) : 0;
  const shownCompleted = Math.min(safeCompleted, safeTotal);
  const finished = safeTotal > 0 ? safeCompleted >= safeTotal : runDone;
  const percent =
    safeTotal > 0
      ? Math.round((shownCompleted / safeTotal) * 100)
      : finished
        ? 100
        : 0;

  return { completed: shownCompleted, percent, finished };
}

/** Resolve each model's case allowance from API totals or the configured mode. */
export function getModelTotals(
  progress: Pick<RunProgress, "total" | "per_model_total">,
  config: Pick<RunConfig, "batch_size" | "models" | "split_mode">,
): Record<string, number> {
  const total =
    config.split_mode === "all" ? config.batch_size : progress.total;
  const safeTotal = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  const fallback =
    config.split_mode === "all"
      ? Object.fromEntries(config.models.map((modelId) => [modelId, safeTotal]))
      : splitBatch(safeTotal, config.models);

  return Object.fromEntries(
    config.models.map((modelId) => {
      const provided = progress.per_model_total?.[modelId];
      const modelTotal =
        typeof provided === "number" &&
        Number.isFinite(provided) &&
        provided >= 0
          ? Math.floor(provided)
          : (fallback[modelId] ?? 0);
      return [modelId, modelTotal];
    }),
  );
}

/** Describe how a run's case batch is apportioned across the selected models. */
export function formatBatchDistribution(
  total: number,
  modelIds: string[],
  language: "en" | "hi" = "en",
  modelTotals: Record<string, number> = splitBatch(total, modelIds),
): string {
  if (modelIds.length === 0) return "";
  const shares = modelIds.map((modelId) => modelTotals[modelId] ?? 0);
  const everyModelGetsAll = shares.every((share) => share === total);
  if (everyModelGetsAll) {
    return language === "hi"
      ? `हर मॉडल सभी ${total} केसों का उत्तर देता है`
      : `Every model answers all ${total} cases`;
  }

  const equalShares = shares.every((share) => share === shares[0]);
  if (equalShares) {
    return language === "hi"
      ? `${total} केस ${modelIds.length} मॉडलों में बाँटे गए (${shares[0]} प्रत्येक)`
      : `${total} cases split across ${modelIds.length} models (${shares[0]} each)`;
  }

  const distribution =
    language === "hi"
      ? shares.join(", ")
      : shares.length === 2
        ? shares.join(" and ")
        : `${shares.slice(0, -1).join(", ")} and ${shares.at(-1)}`;
  return language === "hi"
    ? `${total} केस ${modelIds.length} मॉडलों में बाँटे गए: ${distribution}`
    : `${total} cases split across ${modelIds.length} models: ${distribution}`;
}

/** Format a model's eligible result count against its assigned case total. */
export function formatEligibleCases(
  eligible: number,
  total: number,
  language: "en" | "hi" = "en",
): string {
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  const safeEligible = Number.isFinite(eligible)
    ? Math.max(0, Math.min(safeTotal, Math.floor(eligible)))
    : 0;
  return language === "hi"
    ? `${safeTotal} में से ${safeEligible} योग्य केस`
    : `${safeEligible} eligible of ${safeTotal} cases`;
}

export interface RunEligibility {
  eligibleTests: number;
  errors: number;
  allModelsIneligible: boolean;
}

export interface ErrorReasonCount {
  reason: string;
  count: number;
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
        version:
          getEligibleTestCount(modelSummary) > 0 &&
          modelVersions[modelId] !== "provider-error"
            ? (modelVersions[modelId] ?? "version unavailable")
            : "version unavailable",
        color: chartColors[index % chartColors.length],
        summary: modelSummary,
      };
    },
  );
}

export function makeChartData(
  summary: RunSummary,
  models: BreakRateChartModel[],
  configuredAttackTypes?: AttackType[],
): BreakRateChartPoint[] {
  const summaryAttackTypes = Array.from(
    new Set(
      models.flatMap((model) =>
        Object.keys(summary.by_attack_type[model.modelId] ?? {}),
      ),
    ),
  ) as AttackType[];
  const attackTypes = Array.from(
    new Set([...(configuredAttackTypes ?? []), ...summaryAttackTypes]),
  );

  return attackTypes.map((attackType) => {
    const point: BreakRateChartPoint = { attackType };
    for (const model of models) {
      const stats = getBreakRateChartStats(
        summary.by_attack_type[model.modelId]?.[attackType],
      );
      point[model.modelId] = stats.breakRate;
      point[chartMetricKey(model.modelId, "tests")] = stats.tests;
      point[chartMetricKey(model.modelId, "failed")] = stats.failed;
      point[chartMetricKey(model.modelId, "ci_low")] = stats.ciLow;
      point[chartMetricKey(model.modelId, "ci_high")] = stats.ciHigh;
    }
    return point;
  });
}

export function getBreakRateChartStats(
  summary: AttackTypeSummary | undefined,
): BreakRateChartStats {
  const tests =
    typeof summary?.tests === "number" && Number.isFinite(summary.tests)
      ? Math.max(0, Math.floor(summary.tests))
      : 0;
  const failed =
    tests > 0 &&
    typeof summary?.failed === "number" &&
    Number.isFinite(summary.failed)
      ? clamp(Math.floor(summary.failed), 0, tests)
      : 0;
  const computedRate = tests > 0 ? (failed / tests) * 100 : 0;
  const breakRate =
    tests > 0 &&
    typeof summary?.break_rate === "number" &&
    Number.isFinite(summary.break_rate)
      ? summary.break_rate
      : computedRate;
  const interval = readAttackTypeConfidenceInterval(summary);

  return {
    tests,
    failed,
    breakRate,
    ciLow: interval?.lower ?? null,
    ciHigh: interval?.upper ?? null,
  };
}

export function getBreakRateChartPointStats(
  point: BreakRateChartPoint,
  modelId: string,
): BreakRateChartStats {
  return {
    tests: readChartMetric(point, modelId, "tests") ?? 0,
    failed: readChartMetric(point, modelId, "failed") ?? 0,
    breakRate: typeof point[modelId] === "number" ? point[modelId] : 0,
    ciLow: readChartMetric(point, modelId, "ci_low"),
    ciHigh: readChartMetric(point, modelId, "ci_high"),
  };
}

export function readAttackTypeConfidenceInterval(
  summary: AttackTypeSummary | undefined,
): ConfidenceInterval | null {
  if (!summary) return null;
  const metrics = summary as AttackTypeSummary & {
    ci_low?: unknown;
    ci_high?: unknown;
  };
  if (
    typeof metrics.ci_low !== "number" ||
    !Number.isFinite(metrics.ci_low) ||
    typeof metrics.ci_high !== "number" ||
    !Number.isFinite(metrics.ci_high)
  ) {
    return null;
  }

  return { lower: metrics.ci_low, upper: metrics.ci_high };
}

export function orderModelsByConfig<T extends { modelId: string }>(
  models: T[],
  configuredModelIds: string[],
): T[] {
  const order = new Map(
    configuredModelIds.map((modelId, index) => [modelId, index]),
  );
  return models
    .map((model, originalIndex) => ({ model, originalIndex }))
    .sort((first, second) => {
      const firstOrder = order.get(first.model.modelId);
      const secondOrder = order.get(second.model.modelId);
      if (firstOrder === undefined && secondOrder === undefined) {
        return first.originalIndex - second.originalIndex;
      }
      if (firstOrder === undefined) return 1;
      if (secondOrder === undefined) return -1;
      return firstOrder - secondOrder;
    })
    .map(({ model }) => model);
}

export function getEligibleTestCount(
  summary: Pick<OverallModelSummary, "tests" | "errors">,
): number {
  return Math.max(0, summary.tests - summary.errors);
}

export function getRunEligibility(
  modelCards: ModelResultCard[],
): RunEligibility {
  return {
    eligibleTests: modelCards.reduce(
      (total, model) => total + getEligibleTestCount(model.summary),
      0,
    ),
    errors: modelCards.reduce(
      (total, model) => total + model.summary.errors,
      0,
    ),
    allModelsIneligible:
      modelCards.length > 0 &&
      modelCards.every((model) => getEligibleTestCount(model.summary) === 0),
  };
}

export function makeInsight(
  summary: RunSummary,
  modelCards: ModelResultCard[],
): string {
  const eligibleModels = modelCards.filter(
    (model) => getEligibleTestCount(model.summary) > 0,
  );
  const mostBroken = [...eligibleModels].sort(
    (first, second) => second.summary.break_rate - first.summary.break_rate,
  )[0];
  if (!mostBroken) {
    return modelCards.length > 0
      ? "No eligible model results are available for this run."
      : "No model results are available for this run.";
  }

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
  if (
    typeof summary.ci_low === "number" &&
    Number.isFinite(summary.ci_low) &&
    typeof summary.ci_high === "number" &&
    Number.isFinite(summary.ci_high)
  ) {
    return { lower: summary.ci_low, upper: summary.ci_high };
  }

  const interval = (
    summary as OverallModelSummary & { confidence_interval?: unknown }
  ).confidence_interval;

  if (Array.isArray(interval) && interval.length >= 2) {
    const lower = Number(interval[0]);
    const upper = Number(interval[1]);
    if (Number.isFinite(lower) && Number.isFinite(upper)) {
      return { lower, upper };
    }
  }
  if (typeof interval === "object" && interval !== null) {
    const record = interval as Record<string, unknown>;
    const lower = Number(record.lower ?? record.low);
    const upper = Number(record.upper ?? record.high);
    if (Number.isFinite(lower) && Number.isFinite(upper)) {
      return { lower, upper };
    }
  }

  return wilsonInterval(summary.failed, getEligibleTestCount(summary));
}

export function wilsonInterval(
  failed: number,
  eligibleTests: number,
): ConfidenceInterval | null {
  if (
    !Number.isFinite(failed) ||
    !Number.isFinite(eligibleTests) ||
    eligibleTests <= 0
  ) {
    return null;
  }

  const trials = Math.floor(eligibleTests);
  if (trials <= 0) return null;
  const successes = clamp(failed, 0, trials);
  const proportion = successes / trials;
  const zScore = 1.959963984540054;
  const zSquared = zScore ** 2;
  const scale = 1 + zSquared / trials;
  const center = (proportion + zSquared / (2 * trials)) / scale;
  const margin =
    (zScore *
      Math.sqrt(
        (proportion * (1 - proportion)) / trials + zSquared / (4 * trials ** 2),
      )) /
    scale;

  return {
    lower: Math.round(Math.max(0, center - margin) * 10000) / 100,
    upper: Math.round(Math.min(1, center + margin) * 10000) / 100,
  };
}

export function getStatisticallyMostRobustModel(
  modelCards: ModelResultCard[],
): ModelResultCard | null {
  const eligibleModels = modelCards.filter(
    (model) => getEligibleTestCount(model.summary) > 0,
  );
  if (eligibleModels.length < 2) return null;

  const [mostRobust, ...others] = [...eligibleModels].sort(
    (first, second) => first.summary.break_rate - second.summary.break_rate,
  );
  if (!mostRobust) return null;
  const robustInterval = readConfidenceInterval(mostRobust.summary);
  if (!robustInterval) return null;

  const separatedFromAllOthers = others.every((model) => {
    const otherInterval = readConfidenceInterval(model.summary);
    return otherInterval !== null && robustInterval.upper < otherInterval.lower;
  });

  return separatedFromAllOthers ? mostRobust : null;
}

export function isLowSampleSize(tests: number, minimumTests = 8): boolean {
  return tests < minimumTests;
}

export function countErrorReasons(reasons: string[]): ErrorReasonCount[] {
  const counts = new Map<string, number>();
  for (const rawReason of reasons) {
    const reason = rawReason.trim().replace(/\s+/g, " ") || "Unspecified error";
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return Array.from(counts, ([reason, count]) => ({ reason, count })).sort(
    (first, second) =>
      second.count - first.count || first.reason.localeCompare(second.reason),
  );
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

function chartMetricKey(
  modelId: string,
  metric: "tests" | "failed" | "ci_low" | "ci_high",
): string {
  return `__chart_${metric}_${modelId}`;
}

function readChartMetric(
  point: BreakRateChartPoint,
  modelId: string,
  metric: "tests" | "failed" | "ci_low" | "ci_high",
): number | null {
  const value = point[chartMetricKey(modelId, metric)];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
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
