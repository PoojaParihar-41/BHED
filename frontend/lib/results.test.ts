import { describe, expect, it } from "vitest";
import type { Model, RunSummary } from "./types";
import {
  getRateTone,
  makeChartData,
  makeInsight,
  makeModelCards,
  readConfidenceInterval,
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
    ).toBeNull();
  });
});
