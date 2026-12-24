import { describe, expect, it } from "vitest";
import { createRun, getRun, getRunSummary, listModels } from "@/lib/api";
import type { RunRequest } from "@/lib/types";

const config: RunRequest = {
  domain: "healthcare",
  attack_types: ["code_mixed", "counterfactual"],
  batch_size: 4,
  models: ["mock-groq-llama", "mock-gemini-flash"],
  temperature: 0,
  seed: 27,
};

describe("frontend mock API", () => {
  it("returns independent model fixture copies", async () => {
    const models = await listModels();
    expect(models).toHaveLength(2);
    expect(models[0].model_id).toBe("mock-groq-llama");

    models[0].label = "mutated";
    const freshModels = await listModels();
    expect(freshModels[0].label).toBe("Llama 3.3 70B");
  });

  it("creates a run and returns progressive summary data", async () => {
    const created = await createRun(config);
    const initialDetail = await getRun(created.run_id);

    expect(initialDetail.run_id).toBe(created.run_id);
    expect(initialDetail.config).toEqual(config);
    expect(initialDetail.status).toBe("generating");
    expect(initialDetail.progress.total).toBe(4);

    await new Promise((resolve) => window.setTimeout(resolve, 1500));
    const summary = await getRunSummary(created.run_id);
    expect(summary.run_id).toBe(created.run_id);
    expect(summary.overall["mock-groq-llama"].tests).toBeGreaterThan(0);
    expect(summary.overall["mock-groq-llama"].tests).toBeLessThan(4);
  });
});
