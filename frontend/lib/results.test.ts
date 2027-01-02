import { describe, expect, it } from "vitest";
import type { Model, RunSummary } from "./types";
import {
  formatBatchDistribution,
  formatEligibleCases,
  getRateTone,
  getModelProgress,
  getModelTotals,
  getEligibleTestCount,
  getRunEligibility,
  getStatisticallyMostRobustModel,
  countErrorReasons,
  isLowSampleSize,
  makeChartData,
  makeInsight,
  makeModelCards,
  readConfidenceInterval,
  wilsonInterval,
} from "./results";

const models: Model[] = [
  {
    model_id: "model-a",
    provider: "Provider A",
    label: "Model A",
    is_target: true,
  },
  {
    model_id: "model-b",
    provider: "Provider B",
    label: "Model B",
    is_target: false,
  },
];

const summary: RunSummary = {
  run_id: "run-test",
  overall: {
    "model-a": { tests: 20, failed: 6, errors: 1, break_rate: 31.58 },
    "model-b": { tests: 20, failed: 2, errors: 0, break_rate: 10 },
  },
  by_attack_type: {
    "model-a": {
      code_mixed: { tests: 5, failed: 3, break_rate: 60 },
      counterfactual: { tests: 5, failed: 1, break_rate: 20 },
    },
    "model-b": {
      code_mixed: { tests: 5, failed: 1, break_rate: 20 },
      counterfactual: { tests: 5, failed: 1, break_rate: 20 },
    },
  },
  by_verdict: {
    "model-a": { BIASED: 4, HALLUCINATED: 2, ERROR: 1 },
    "model-b": { VERIFIED: 18, BIASED: 2 },
  },
  highlights: [],
};

describe("results view model", () => {
  it("uses explicit model totals and falls back to the even split", () => {
    expect(
      getModelTotals(
        { total: 40 },
        { batch_size: 40, models: ["a", "b", "c"] },
      ),
    ).toEqual({ a: 14, b: 13, c: 13 });
    expect(
      getModelTotals(
        {
          total: 40,
          per_model_total: { a: 24 },
        },
        { batch_size: 40, models: ["a", "b"], split_mode: "split" },
      ),
    ).toEqual({ a: 24, b: 20 });
    expect(
      getModelTotals(
        { total: 40 },
        { batch_size: 40, models: ["a", "b"], split_mode: "all" },
      ),
    ).toEqual({ a: 40, b: 40 });
  });

  it("clamps displayed model progress to its assigned case total", () => {
    expect(getModelProgress(12, 10)).toEqual({
      completed: 10,
      percent: 100,
      finished: true,
    });
    expect(getModelProgress(-2, 10)).toEqual({
      completed: 0,
      percent: 0,
      finished: false,
    });
    expect(getModelProgress(0, 0, true)).toEqual({
      completed: 0,
      percent: 100,
      finished: true,
    });
  });

  it("formats batch distribution and eligible counts with per-model totals", () => {
    expect(
      formatBatchDistribution(40, ["a", "b", "c"], "en", {
        a: 14,
        b: 13,
        c: 13,
      }),
    ).toBe("40 cases split across 3 models: 14, 13 and 13");
    expect(
      formatBatchDistribution(40, ["a", "b"], "en", { a: 40, b: 40 }),
    ).toBe("Every model answers all 40 cases");
    expect(formatBatchDistribution(40, ["a", "b", "c", "d"])).toBe(
      "40 cases split across 4 models (10 each)",
    );
    expect(formatBatchDistribution(40, ["a", "b", "c"], "hi")).toBe(
      "40 केस 3 मॉडलों में बाँटे गए: 14, 13, 13",
    );
    expect(formatEligibleCases(12, 10)).toBe("10 eligible of 10 cases");
  });

  it("maps summary IDs to model labels and versions", () => {
    const cards = makeModelCards(summary, models, { "model-a": "v1.2" });

    expect(cards.map(({ label, version }) => [label, version])).toEqual([
      ["Model A", "v1.2"],
      ["Model B", "version unavailable"],
    ]);
  });

  it("uses a distinguishable, color-vision-safe chart palette", () => {
    const cards = makeModelCards(summary, models, {});
    expect(cards.map(({ color }) => color)).toEqual(["#56B4E9", "#E69F00"]);
  });

  it("creates grouped attack-rate data for each model", () => {
    const cards = makeModelCards(summary, models, {});
    const chartModels = cards.map(({ modelId, label, color }) => ({
      modelId,
      label,
      color,
    }));

    expect(makeChartData(summary, chartModels)).toEqual([
      { attackType: "code_mixed", "model-a": 60, "model-b": 20 },
      { attackType: "counterfactual", "model-a": 20, "model-b": 20 },
    ]);
  });

  it("summarizes the leading model's verdict and attack patterns", () => {
    const cards = makeModelCards(summary, models, {});

    expect(makeInsight(summary, cards)).toBe(
      "Model A failed 31.58% of eligible tests; its most common failure verdict was Biased; code-mixed prompts had its highest attack-type break-rate (60%).",
    );
  });

  it("marks an all-error run as having no usable results", () => {
    const allErrorSummary: RunSummary = {
      ...summary,
      overall: {
        "model-a": { tests: 8, failed: 0, errors: 8, break_rate: 0 },
        "model-b": { tests: 8, failed: 0, errors: 8, break_rate: 0 },
      },
      by_attack_type: {
        "model-a": { code_mixed: { tests: 4, failed: 0, break_rate: 0 } },
        "model-b": { code_mixed: { tests: 4, failed: 0, break_rate: 0 } },
      },
    };
    const cards = makeModelCards(allErrorSummary, models, {
      "model-a": "provider-error",
      "model-b": "provider-error",
    });
    const chartModels = cards.map(({ modelId, label, color }) => ({
      modelId,
      label,
      color,
    }));

    expect(getRunEligibility(cards)).toEqual({
      eligibleTests: 0,
      errors: 16,
      allModelsIneligible: true,
    });
    expect(cards.map(({ version }) => version)).toEqual([
      "version unavailable",
      "version unavailable",
    ]);
    expect(makeInsight(allErrorSummary, cards)).toBe(
      "No eligible model results are available for this run.",
    );
    expect(makeChartData(allErrorSummary, chartModels)).toEqual([
      { attackType: "code_mixed", "model-a": null, "model-b": null },
    ]);
  });

  it("excludes one all-error model from rankings and chart rates", () => {
    const partiallyFailedSummary: RunSummary = {
      ...summary,
      overall: {
        "model-a": { tests: 8, failed: 0, errors: 8, break_rate: 0 },
        "model-b": { tests: 20, failed: 2, errors: 0, break_rate: 10 },
      },
    };
    const cards = makeModelCards(partiallyFailedSummary, models, {});
    const chartModels = cards.map(({ modelId, label, color }) => ({
      modelId,
      label,
      color,
    }));

    expect(getRunEligibility(cards).allModelsIneligible).toBe(false);
    expect(getEligibleTestCount(cards[0].summary)).toBe(0);
    expect(makeInsight(partiallyFailedSummary, cards)).toContain(
      "Model B failed 10% of eligible tests",
    );
    expect(makeChartData(partiallyFailedSummary, chartModels)[0]).toMatchObject(
      {
        "model-a": null,
        "model-b": 20,
      },
    );
  });

  it("preserves the normal-run eligibility and break-rate insight", () => {
    const cards = makeModelCards(summary, models, {});

    expect(getRunEligibility(cards)).toEqual({
      eligibleTests: 39,
      errors: 1,
      allModelsIneligible: false,
    });
    expect(getEligibleTestCount(cards[0].summary)).toBe(19);
    expect(makeInsight(summary, cards)).toContain(
      "Model A failed 31.58% of eligible tests",
    );
    expect(getStatisticallyMostRobustModel(cards)).toBeNull();
  });

  it("uses the eligible denominator for the Wilson interval", () => {
    expect(
      readConfidenceInterval({
        tests: 30,
        failed: 4,
        errors: 2,
        break_rate: 14.29,
      }),
    ).toEqual(wilsonInterval(4, 28));
    expect(wilsonInterval(5, 10)).toEqual({ lower: 23.66, upper: 76.34 });
    expect(wilsonInterval(0, 0)).toBeNull();
  });

  it("reads Wilson fields added to the API v1 summary", () => {
    expect(
      readConfidenceInterval({
        tests: 30,
        failed: 4,
        errors: 2,
        break_rate: 14.29,
        ci_low: 5.91,
        ci_high: 30.99,
      }),
    ).toEqual({ lower: 5.91, upper: 30.99 });
  });

  it("marks the lowest-rate model robust only when its Wilson interval is separate", () => {
    const makeComparedCards = (
      first: [number, number],
      second: [number, number],
    ) =>
      makeModelCards(
        {
          ...summary,
          overall: {
            "model-a": {
              tests: 20,
              failed: 2,
              errors: 0,
              break_rate: 10,
              ci_low: first[0],
              ci_high: first[1],
            },
            "model-b": {
              tests: 20,
              failed: 6,
              errors: 0,
              break_rate: 30,
              ci_low: second[0],
              ci_high: second[1],
            },
          },
        },
        models,
        {},
      );

    expect(
      getStatisticallyMostRobustModel(makeComparedCards([3, 15], [20, 42]))
        ?.modelId,
    ).toBe("model-a");
    expect(
      getStatisticallyMostRobustModel(makeComparedCards([3, 22], [20, 42])),
    ).toBeNull();
  });

  it("classifies heatmap samples and groups error reasons", () => {
    expect(isLowSampleSize(7)).toBe(true);
    expect(isLowSampleSize(8)).toBe(false);
    expect(
      countErrorReasons([
        " Provider timed out ",
        "Provider   timed out",
        "Invalid API key",
      ]),
    ).toEqual([
      { reason: "Provider timed out", count: 2 },
      { reason: "Invalid API key", count: 1 },
    ]);
  });

  it("applies the green, amber, and red resilience thresholds", () => {
    expect(getRateTone(20).text).toBe("text-verified");
    expect(getRateTone(20.01).text).toBe("text-warning");
    expect(getRateTone(40.01).text).toBe("text-failure");
  });

  it("reads an optional confidence interval without requiring it", () => {
    const stats = {
      tests: 10,
      failed: 2,
      errors: 0,
      break_rate: 20,
      confidence_interval: { lower: 8, upper: 38 },
    };

    expect(readConfidenceInterval(stats)).toEqual({ lower: 8, upper: 38 });
    expect(
      readConfidenceInterval({
        tests: 10,
        failed: 2,
        errors: 0,
        break_rate: 20,
      }),
    ).toEqual(wilsonInterval(2, 10));
  });
});
