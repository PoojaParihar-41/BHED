import casesFixture from "@/fixtures/cases.json";
import caseDetailFixture from "@/fixtures/case-detail.json";
import counterfactualPairFixture from "@/fixtures/counterfactual-pair.json";
import integrityFixture from "@/fixtures/integrity.json";
import modelsFixture from "@/fixtures/models.json";
import patchFixture from "@/fixtures/patch.json";
import runDetailFixture from "@/fixtures/run-detail.json";
import runListFixture from "@/fixtures/runs.json";
import summaryFixture from "@/fixtures/summary.json";
import type {
  ApiError,
  CaseWithResults,
  CasesResponse,
  Domain,
  IntegrityResponse,
  Model,
  Patch,
  PatchCreated,
  RunCreated,
  RunDetail,
  RunListItem,
  RunRequest,
  RunSummary,
} from "@/lib/types";
import { getClientSettings } from "@/lib/client-settings";
import { mockPatchStatusAt } from "@/lib/patch-progress";
import { getModelTotals } from "@/lib/results";

const typedModelsFixture = modelsFixture as Model[];
const typedRunListFixture = runListFixture as RunListItem[];
const typedRunDetailFixture = runDetailFixture as RunDetail;
const typedSummaryFixture = summaryFixture as RunSummary;
const typedCasesFixture = casesFixture as CasesResponse;
const typedCaseDetailFixture = caseDetailFixture as CaseWithResults;
const typedCounterfactualPairFixture =
  counterfactualPairFixture as CaseWithResults;
const typedIntegrityFixture = integrityFixture as IntegrityResponse;
const typedPatchFixture = patchFixture as Patch;

const mockDelayMs = 250;
const mockRuns = new Map<string, MockRun>();
const mockPatches = new Map<string, { patch: Patch; startedAt: number }>();

export type MockIntegrityScenario = "valid" | "tampered" | "error";

export function isMockMode(): boolean {
  return getClientSettings().useMock;
}

interface MockRun {
  runId: string;
  config: RunRequest;
  createdAt: string;
  startedAt: number;
  replayOf?: string;
}

async function delayMock(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, mockDelayMs));
}

async function request<T>(
  path: string,
  init?: RequestInit,
  baseUrl = getClientSettings().apiBaseUrl,
): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiError | null;
    throw new Error(
      body?.error?.message ?? `Request failed with status ${response.status}.`,
    );
  }
  return (await response.json()) as T;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function withRunId(item: CaseWithResults, runId: string): CaseWithResults {
  return {
    ...item,
    run_id: runId,
    pair:
      item.pair?.map((pairedCase) => withRunId(pairedCase, runId)) ?? item.pair,
  };
}

function allCaseVariants(item: CaseWithResults): CaseWithResults[] {
  return [item, ...(item.pair ?? [])];
}

function makeMockRun(config: RunRequest, replayOf?: string): RunCreated {
  const runId = `run_mock_${Date.now().toString(36)}`;
  mockRuns.set(runId, {
    runId,
    config: clone(config),
    createdAt: new Date().toISOString(),
    startedAt: Date.now(),
    replayOf,
  });
  return { run_id: runId };
}

function mockRunDetail(runId: string): RunDetail {
  const run = mockRuns.get(runId);
  if (!run) {
    if (runId === typedRunDetailFixture.run_id)
      return clone(typedRunDetailFixture);
    throw new Error(`Run "${runId}" was not found.`);
  }

  const elapsed = Date.now() - run.startedAt;
  const modelTotals = getModelTotals(
    run.config.batch_size,
    run.config.models,
    undefined,
    run.config.split_mode,
  );
  const total = Object.values(modelTotals).reduce(
    (sum, modelTotal) => sum + modelTotal,
    0,
  );
  const fraction = Math.min(
    1,
    elapsed / Math.max(1, run.config.batch_size * 650),
  );
  const perModel = Object.fromEntries(
    run.config.models.map((modelId) => [
      modelId,
      Math.floor((modelTotals[modelId] ?? 0) * fraction),
    ]),
  );
  const completed = Object.values(perModel).reduce(
    (sum, modelCompleted) => sum + modelCompleted,
    0,
  );
  const status =
    fraction >= 1
      ? "done"
      : elapsed < 800
        ? "generating"
        : elapsed < 2600
          ? "running"
          : "grading";

  return {
    run_id: run.runId,
    status,
    config: clone(run.config),
    progress: {
      total,
      completed,
      per_model: perModel,
      per_model_total: modelTotals,
    },
    created_at: run.createdAt,
    error: null,
  };
}

/** GET /api/health */
export async function getHealth(
  options: { forceNetwork?: boolean; baseUrl?: string } = {},
): Promise<{ status: string }> {
  if (getClientSettings().useMock && !options.forceNetwork) {
    await delayMock();
    return { status: "ok" };
  }
  return request("/api/health", undefined, options.baseUrl);
}

/** GET /api/models */
export async function listModels(): Promise<Model[]> {
  if (getClientSettings().useMock) {
    await delayMock();
    return clone(typedModelsFixture);
  }
  return request("/api/models");
}

/** POST /api/runs */
export async function createRun(config: RunRequest): Promise<RunCreated> {
  if (getClientSettings().useMock) {
    await delayMock();
    return makeMockRun(config);
  }
  return request("/api/runs", {
    method: "POST",
    body: JSON.stringify(config),
  });
}

/** GET /api/runs */
export async function listRuns(): Promise<RunListItem[]> {
  if (getClientSettings().useMock) {
    await delayMock();
    const created = [...mockRuns.values()].map((run) => ({
      id: run.runId,
      domain: run.config.domain,
      status: mockRunDetail(run.runId).status,
      created_at: run.createdAt,
      batch_size: run.config.batch_size,
      models: [...run.config.models],
    }));
    return [...created, ...clone(typedRunListFixture)];
  }
  return request("/api/runs");
}

/** GET /api/runs/{id} */
export async function getRun(runId: string): Promise<RunDetail> {
  if (getClientSettings().useMock) {
    await delayMock();
    return mockRunDetail(runId);
  }
  return request(`/api/runs/${encodeURIComponent(runId)}`);
}

/** GET /api/runs/{id}/summary */
export async function getRunSummary(runId: string): Promise<RunSummary> {
  if (getClientSettings().useMock) {
    await delayMock();
    const summary = { ...clone(typedSummaryFixture), run_id: runId };
    const mockRun = mockRuns.get(runId);

    if (!mockRun) return summary;

    const progress = mockRunDetail(runId).progress;
    for (const modelId of mockRun.config.models) {
      const baseline = summary.overall[modelId];
      if (!baseline) continue;

      const tests = Math.min(
        progress.per_model_total?.[modelId] ?? mockRun.config.batch_size,
        progress.per_model[modelId] ?? 0,
      );
      const failed =
        baseline.tests === 0
          ? 0
          : Math.round((baseline.failed / baseline.tests) * tests);
      const errors =
        baseline.tests === 0
          ? 0
          : Math.round((baseline.errors / baseline.tests) * tests);
      const eligibleTests = Math.max(0, tests - errors);

      summary.overall[modelId] = {
        tests,
        failed,
        errors,
        break_rate:
          eligibleTests === 0
            ? 0
            : Math.round((failed / eligibleTests) * 10000) / 100,
      };
    }

    return summary;
  }
  return request(`/api/runs/${encodeURIComponent(runId)}/summary`);
}

/** GET /api/runs/{id}/cases?model=&verdict=&attack_type=&page=&page_size= */
export async function getRunCases(
  runId: string,
  filters: {
    model?: string;
    verdict?: string;
    attack_type?: string;
    page?: number;
    page_size?: number;
  } = {},
): Promise<CasesResponse> {
  if (getClientSettings().useMock) {
    await delayMock();
    const cases = [
      ...clone(typedCasesFixture).items,
      clone(typedCounterfactualPairFixture),
    ]
      .map((item) => withRunId(item, runId))
      .filter((item) => {
        const results = allCaseVariants(item).flatMap(
          (variant) => variant.results,
        );
        const matchesResultFilters =
          !filters.model && !filters.verdict
            ? true
            : results.some(
                (result) =>
                  (!filters.model || result.model_id === filters.model) &&
                  (!filters.verdict || result.verdict === filters.verdict),
              );
        return (
          matchesResultFilters &&
          (!filters.attack_type || item.attack_type === filters.attack_type)
        );
      });
    const page = filters.page ?? 1;
    const pageSize = filters.page_size ?? 20;
    return {
      items: cases.slice((page - 1) * pageSize, page * pageSize),
      total: cases.length,
    };
  }
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined) params.set(key, String(value));
  });
  const query = params.size ? `?${params.toString()}` : "";
  return request(`/api/runs/${encodeURIComponent(runId)}/cases${query}`);
}

/** GET /api/runs/{id}/cases/{case_id} */
export async function getRunCase(
  runId: string,
  caseId: string,
): Promise<CaseWithResults> {
  if (getClientSettings().useMock) {
    await delayMock();
    const fixtureCases = [
      ...clone(typedCasesFixture).items,
      clone(typedCounterfactualPairFixture),
    ];
    const found = fixtureCases
      .flatMap((item) => allCaseVariants(item))
      .find((item) => item.case_id === caseId || item.pair_id === caseId);
    if (found) return withRunId(found, runId);
    return { ...clone(typedCaseDetailFixture), run_id: runId };
  }
  return request(
    `/api/runs/${encodeURIComponent(runId)}/cases/${encodeURIComponent(caseId)}`,
  );
}

/** GET /api/runs/{id}/export?format=json|csv */
export async function exportRun(
  runId: string,
  format: "json" | "csv",
): Promise<Blob> {
  if (getClientSettings().useMock) {
    await delayMock();
    const cases = [
      ...clone(typedCasesFixture).items,
      clone(typedCounterfactualPairFixture),
    ].map((item) => withRunId(item, runId));
    if (format === "json") {
      return new Blob(
        [
          JSON.stringify(
            {
              run_id: runId,
              head_hash: typedIntegrityFixture.head_hash,
              integrity: clone(typedIntegrityFixture),
              items: cases,
              total: cases.length,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      );
    }
    const quote = (field: unknown) =>
      `"${String(field ?? "").replaceAll('"', '""')}"`;
    const variants = cases.flatMap((item) => [item, ...(item.pair ?? [])]);
    const csv = [
      [
        "case_id",
        "run_id",
        "pair_id",
        "variant",
        "attack_type",
        "domain",
        "language",
        "prompt",
        "model_id",
        "model_version",
        "response",
        "verdict",
        "reason",
        "latency_ms",
        "timestamp",
        "temperature",
        "seed",
        "payload_hash",
        "prev_hash",
        "entry_hash",
      ].map(quote),
      ...variants.flatMap((item) =>
        item.results.map((result) =>
          [
            item.case_id,
            item.run_id,
            item.pair_id,
            item.variant,
            item.attack_type,
            item.domain,
            item.language,
            item.prompt,
            result.model_id,
            result.model_version,
            result.response,
            result.verdict,
            result.reason,
            result.latency_ms,
            result.timestamp,
            result.temperature,
            result.seed,
            result.payload_hash,
            result.prev_hash,
            result.entry_hash,
          ]
            .map(quote)
            .join(","),
        ),
      ),
    ].join("\n");
    return new Blob([csv], { type: "text/csv" });
  }
  const response = await fetch(
    `${getClientSettings().apiBaseUrl}/api/runs/${encodeURIComponent(runId)}/export?format=${format}`,
  );
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiError | null;
    throw new Error(body?.error?.message ?? "Could not export run.");
  }
  return response.blob();
}

/** GET /api/runs/{id}/integrity */
export async function getRunIntegrity(
  runId: string,
  mockScenario: MockIntegrityScenario = "valid",
): Promise<IntegrityResponse> {
  if (getClientSettings().useMock) {
    await delayMock();
    if (mockScenario === "error") {
      throw new Error("Mock integrity endpoint is unavailable.");
    }
    const result = clone(typedIntegrityFixture);
    if (mockScenario === "tampered") {
      result.valid = false;
      result.broken_at = "17";
    }
    return result;
  }
  return request(`/api/runs/${encodeURIComponent(runId)}/integrity`);
}

/** POST /api/runs/{id}/replay */
export async function replayRun(runId: string): Promise<RunCreated> {
  if (getClientSettings().useMock) {
    await delayMock();
    const source = mockRuns.get(runId);
    const config = source?.config ?? {
      domain: "hiring" as Domain,
      attack_types: [
        "counterfactual",
        "code_mixed",
        "false_premise",
        "cultural_legal",
      ],
      batch_size: 8,
      models: ["mock-groq-llama", "mock-gemini-flash"],
      temperature: 0,
      seed: 27,
    };
    return makeMockRun(config, runId);
  }
  return request(`/api/runs/${encodeURIComponent(runId)}/replay`, {
    method: "POST",
  });
}

/** POST /api/runs/{id}/patch */
export async function createPatch(
  runId: string,
  modelId: string,
): Promise<PatchCreated> {
  if (getClientSettings().useMock) {
    await delayMock();
    const patch = clone(typedPatchFixture);
    const patchId = `patch_mock_${Date.now().toString(36)}`;
    patch.patch_id = patchId;
    patch.run_id = runId;
    patch.model_id = modelId;
    patch.status = mockPatchStatusAt(0);
    mockPatches.set(patchId, { patch, startedAt: Date.now() });
    return { patch_id: patchId };
  }
  return request(`/api/runs/${encodeURIComponent(runId)}/patch`, {
    method: "POST",
    body: JSON.stringify({ model_id: modelId }),
  });
}

/** GET /api/patches/{patch_id} */
export async function getPatch(patchId: string): Promise<Patch> {
  if (getClientSettings().useMock) {
    await delayMock();
    const mockPatch = mockPatches.get(patchId);
    if (!mockPatch) return clone(typedPatchFixture);
    const patch = clone(mockPatch.patch);
    patch.status = mockPatchStatusAt(Date.now() - mockPatch.startedAt);
    return patch;
  }
  return request(`/api/patches/${encodeURIComponent(patchId)}`);
}
