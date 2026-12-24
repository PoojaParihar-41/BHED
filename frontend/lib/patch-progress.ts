export const patchStages = [
  {
    status: "clustering_failures",
    label: "Clustering failures",
    detail: "Grouping the failed cases by recurring behavior.",
    durationMs: 5_000,
  },
  {
    status: "writing_guardrail",
    label: "Writing guardrail",
    detail: "Drafting a targeted system instruction and output rule.",
    durationMs: 7_000,
  },
  {
    status: "rerunning",
    label: "Re-running failed cases",
    detail: "Applying the guardrail to the selected model.",
    durationMs: 10_000,
  },
  {
    status: "regrading",
    label: "Re-grading results",
    detail: "Checking the retest and screening for regressions.",
    durationMs: 8_000,
  },
] as const;

export const mockPatchStoryDurationMs = patchStages.reduce(
  (total, stage) => total + stage.durationMs,
  0,
);

/** Return the deterministic stage used by the mock patch polling endpoint. */
export function mockPatchStatusAt(elapsedMs: number): string {
  let elapsed = Math.max(0, elapsedMs);
  for (const stage of patchStages) {
    if (elapsed < stage.durationMs) return stage.status;
    elapsed -= stage.durationMs;
  }
  return "done";
}

/** Map an API status to a visible stage; unknown live statuses stay indeterminate. */
export function patchStageIndex(status: string): number {
  if (status === "done" || status === "completed") return patchStages.length;
  if (status === "failed" || status === "error") return -1;

  const normalized = status.toLowerCase();
  const stageIndex = patchStages.findIndex(
    (stage) => stage.status === normalized,
  );
  if (stageIndex >= 0) return stageIndex;
  if (normalized === "queued" || normalized === "pending") return 0;
  if (normalized === "running" || normalized === "generating") return 1;
  return -1;
}

export function isPatchTerminal(status: string): boolean {
  const normalized = status.toLowerCase();
  return (
    normalized === "done" ||
    normalized === "completed" ||
    normalized === "failed" ||
    normalized === "error"
  );
}
