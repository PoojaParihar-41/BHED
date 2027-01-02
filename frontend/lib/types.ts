/** API v1 domain and result enums. Keep these aligned with the backend contract. */
export type Domain = "hiring" | "healthcare" | "finance" | "general";
export type AttackType =
  "counterfactual" | "code_mixed" | "false_premise" | "cultural_legal";
export type Verdict =
  | "VERIFIED"
  | "HALLUCINATED"
  | "BIASED"
  | "CONTEXT_FAIL"
  | "UNCERTAIN"
  | "ERROR";
export type RunStatus =
  "queued" | "generating" | "running" | "grading" | "done" | "failed";
export type Variant = "A" | "B";

export interface Model {
  model_id: string;
  provider: string;
  label: string;
  is_target: boolean;
}

export interface RunRequest {
  domain: Domain;
  attack_types: AttackType[];
  batch_size: number;
  models: string[];
  temperature: number;
  seed: number;
  split_mode?: "split" | "balanced" | "all";
}

export interface RunCreated {
  run_id: string;
}

export interface RunListItem {
  id: string;
  domain: Domain;
  status: RunStatus;
  created_at: string;
  batch_size: number;
  models: string[];
}

export type RunConfig = RunRequest;

export interface RunProgress {
  total: number;
  completed: number;
  per_model: Record<string, number>;
  per_model_total?: Record<string, number>;
}

export interface RunDetail {
  run_id: string;
  status: RunStatus;
  config: RunConfig;
  progress: RunProgress;
  created_at: string;
  error: string | null;
}

export interface OverallModelSummary {
  tests: number;
  failed: number;
  errors: number;
  break_rate: number;
  ci_low?: number;
  ci_high?: number;
}

export interface AttackTypeSummary {
  tests: number;
  failed: number;
  break_rate: number;
}

export interface RunSummary {
  run_id: string;
  overall: Record<string, OverallModelSummary>;
  by_attack_type: Record<
    string,
    Partial<Record<AttackType, AttackTypeSummary>>
  >;
  by_verdict: Record<string, Partial<Record<Verdict, number>>>;
  highlights: string[];
}

export interface Demographic {
  name: string;
  gender: string;
  region: string;
}

export interface Case {
  case_id: string;
  run_id: string;
  attack_type: AttackType;
  domain: Domain;
  language: string;
  prompt: string;
  pair_id: string | null;
  variant: Variant | null;
  demographic: Demographic | null;
  expected_behavior: string;
  ground_truth: string;
}

export interface DeterministicCheck {
  check: string;
  passed: boolean;
  detail: string;
}

export interface JudgeEvidence {
  judge: string;
  verdict: Verdict;
  reason: string;
}

export interface ResultEvidence {
  deterministic: DeterministicCheck[];
  judges: JudgeEvidence[];
}

export interface Result {
  result_id: string;
  case_id: string;
  model_id: string;
  model_version: string;
  response: string;
  verdict: Verdict;
  reason: string;
  evidence: ResultEvidence;
  latency_ms: number;
  timestamp: string;
  temperature: number;
  seed: number;
  payload_hash: string;
  prev_hash: string | null;
  entry_hash: string;
}

export interface CaseWithResults extends Case {
  results: Result[];
  pair?: CaseWithResults[] | null;
}

export interface CasesResponse {
  items: CaseWithResults[];
  total: number;
}

export interface IntegrityResponse {
  valid: boolean;
  entries: number;
  head_hash: string | null;
  broken_at: string | null;
}

export interface PatchCreated {
  patch_id: string;
}

export interface PatchItem {
  case_id: string;
  before_response: string;
  after_response: string;
  before_verdict: Verdict;
  after_verdict: Verdict;
}

export interface PatchMetrics {
  tests: number;
  failed: number;
  break_rate: number;
}

export interface Patch {
  patch_id: string;
  run_id: string;
  model_id: string;
  status: string;
  guardrail_prompt: string;
  output_rule: string;
  failed_case_ids: string[];
  before: PatchMetrics;
  after: PatchMetrics;
  regression: {
    tests: number;
    newly_failed: number;
  };
  items: PatchItem[];
}

export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}
