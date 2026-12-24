import type { TranslationKey } from "@/lib/i18n";
import type { Domain } from "@/lib/types";

export interface RunValidationInput {
  domain: Domain | "";
  attackTypeCount: number;
  selectedModelCount: number;
  availableModelCount: number;
  modelsLoading: boolean;
  batchSize: number;
  temperature: number;
  seed: number;
}

export interface RunValidationResult {
  valid: boolean;
  error: TranslationKey | null;
}

/** Validate the public run configuration before it is sent to POST /api/runs. */
export function validateRunConfig(
  input: RunValidationInput,
): RunValidationResult {
  if (!input.domain) return { valid: false, error: "domainRequired" };
  if (input.attackTypeCount < 1) {
    return { valid: false, error: "requireOneAttack" };
  }
  if (
    !Number.isInteger(input.batchSize) ||
    input.batchSize < 4 ||
    input.batchSize > 150
  ) {
    return { valid: false, error: "batchRange" };
  }
  if (
    !Number.isFinite(input.temperature) ||
    input.temperature < 0 ||
    input.temperature > 1
  ) {
    return { valid: false, error: "temperatureRange" };
  }
  if (!Number.isInteger(input.seed) || input.seed < 0) {
    return { valid: false, error: "seedRange" };
  }
  if (input.modelsLoading) return { valid: false, error: null };
  if (input.availableModelCount < 2) {
    return { valid: false, error: "requireAvailableModels" };
  }
  if (input.selectedModelCount < 2) {
    return { valid: false, error: "requireTwoModels" };
  }

  return { valid: true, error: null };
}
