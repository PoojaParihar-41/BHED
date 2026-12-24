import { describe, expect, it } from "vitest";
import { validateRunConfig } from "@/lib/run-validation";

const validInput = {
  domain: "hiring" as const,
  attackTypeCount: 2,
  selectedModelCount: 2,
  availableModelCount: 2,
  modelsLoading: false,
  batchSize: 40,
  temperature: 0,
  seed: 27,
};

describe("run configurator validation", () => {
  it("accepts a reproducible run with two models and an attack", () => {
    expect(validateRunConfig(validInput)).toEqual({ valid: true, error: null });
  });

  it("requires at least one attack type", () => {
    expect(validateRunConfig({ ...validInput, attackTypeCount: 0 }).error).toBe(
      "requireOneAttack",
    );
  });

  it("requires two selected models and two available models", () => {
    expect(
      validateRunConfig({ ...validInput, selectedModelCount: 1 }).error,
    ).toBe("requireTwoModels");
    expect(
      validateRunConfig({ ...validInput, availableModelCount: 1 }).error,
    ).toBe("requireAvailableModels");
  });

  it("enforces supported batch, temperature, and seed ranges", () => {
    expect(validateRunConfig({ ...validInput, batchSize: 151 }).error).toBe(
      "batchRange",
    );
    expect(validateRunConfig({ ...validInput, temperature: 1.1 }).error).toBe(
      "temperatureRange",
    );
    expect(validateRunConfig({ ...validInput, seed: 2.5 }).error).toBe(
      "seedRange",
    );
  });
});
