"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast-provider";
import { usePolling } from "@/hooks/use-polling";
import { getRun, getRunCases, getRunSummary, replayRun } from "@/lib/api";
import type { RunDetail, RunStatus } from "@/lib/types";

const stages = ["Generating", "Running", "Grading", "Done"];
const finalStatuses: RunStatus[] = ["done", "failed"];

function isFinalStatus(run: RunDetail): boolean {
  return finalStatuses.includes(run.status);
}

function statusStage(status: RunStatus): number {
  if (status === "running") return 1;
  if (status === "grading") return 2;
  if (status === "done") return 3;
  return 0;
}

export default function RunStatusPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { notify } = useToast();
  const [replaying, setReplaying] = useState(false);
  const [replayError, setReplayError] = useState("");

  const readRun = useCallback(() => getRun(id), [id]);
  const runPoll = usePolling(readRun, {
    intervalMs: 1500,
    stopWhen: isFinalStatus,
  });
  const run = runPoll.data;
  const pollAuxiliaryData = Boolean(run && !isFinalStatus(run));
  const stopAuxiliaryPolling = useCallback(
    () => !pollAuxiliaryData,
    [pollAuxiliaryData],
  );

  const readCases = useCallback(
    () => getRunCases(id, { page: 1, page_size: 20 }),
    [id],
  );
  const casesPoll = usePolling(readCases, {
    intervalMs: 1500,
    enabled: Boolean(run),
    stopWhen: stopAuxiliaryPolling,
  });

  const readSummary = useCallback(() => getRunSummary(id), [id]);
  const summaryPoll = usePolling(readSummary, {
    intervalMs: 1500,
    enabled: Boolean(run),
    stopWhen: stopAuxiliaryPolling,
  });

  useEffect(() => {
    const pollError = runPoll.error ?? casesPoll.error ?? summaryPoll.error;
    if (pollError) notify(pollError.message, "failure");
  }, [casesPoll.error, notify, runPoll.error, summaryPoll.error]);

  const progressPercent =
    run && run.progress.total > 0
      ? Math.min(
          100,
          Math.round((run.progress.completed / run.progress.total) * 100),
        )
      : 0;
  const activeStage = run ? statusStage(run.status) : 0;
  const completedCaseCount =
    run && run.progress.total > 0 && casesPoll.data
      ? Math.ceil(
          (run.progress.completed / run.progress.total) *
            casesPoll.data.items.length,
        )
      : 0;

  const liveResults = useMemo(() => {
    if (!casesPoll.data) return [];

    return casesPoll.data.items
      .slice(0, completedCaseCount)
      .flatMap((caseItem) =>
        caseItem.results.map((result) => ({
          ...result,
          prompt: caseItem.prompt,
          attackType: caseItem.attack_type,
        })),
      )
      .sort((left, right) => right.timestamp.localeCompare(left.timestamp))
      .slice(0, 8);
  }, [casesPoll.data, completedCaseCount]);

  async function replayFailedRun() {
    setReplaying(true);
    setReplayError("");
    try {
      const replay = await replayRun(id);
      router.push(`/runs/${encodeURIComponent(replay.run_id)}`);
    } catch (cause) {
      setReplayError(
        cause instanceof Error ? cause.message : "Could not replay this run.",
      );
      setReplaying(false);
    }
  }

  const runTitle =
    run?.status === "done"
      ? "Evaluation complete"
      : run?.status === "failed"
        ? "Run failed"
        : "Stress test in progress";

  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
            Live evaluation
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            {runTitle}
          </h1>
          <p className="mt-2 break-all font-mono text-xs text-muted">{id}</p>
        </div>
        <StatusBadge status={run?.status} loading={runPoll.isLoading} />
      </header>

      {(runPoll.error || casesPoll.error || summaryPoll.error) && (
        <div
          role="status"
          className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning"
        >
          {runPoll.error?.message ??
            casesPoll.error?.message ??
            summaryPoll.error?.message}
          <span className="ml-2 text-xs text-muted">
            Retrying automatically with backoff.
          </span>
        </div>
      )}

      {run?.status === "failed" ? (
        <FailedRunPanel
          message={run.error ?? "The evaluation stopped unexpectedly."}
          replayError={replayError}
          replaying={replaying}
          onReplay={() => void replayFailedRun()}
        />
      ) : (
        <>
          <Card className="space-y-7">
            <section aria-label="Evaluation stages">
              <div className="grid grid-cols-4">
                {stages.map((stage, index) => {
                  const completed = Boolean(
                    run && (run.status === "done" || index < activeStage),
                  );
                  const active = Boolean(
                    run &&
                    run.status !== "done" &&
                    run.status !== "failed" &&
                    index === activeStage,
                  );

                  return (
                    <div
                      key={stage}
                      className="relative flex flex-col items-center gap-2 text-center"
                      aria-current={active ? "step" : undefined}
                    >
                      {index > 0 && (
                        <span
                          aria-hidden="true"
                          className={`absolute right-1/2 top-4 h-0.5 w-full ${
                            completed ? "bg-brand" : "bg-line"
                          }`}
                        />
                      )}
                      <span
                        className={`relative z-10 grid size-8 place-items-center rounded-full border text-xs font-bold ${
                          completed
                            ? "border-brand bg-brand text-slate-950"
                            : active
                              ? "animate-pulse border-brand bg-brand-soft text-brand"
                              : "border-line bg-canvas text-muted"
                        }`}
                      >
                        {completed ? "✓" : String(index + 1).padStart(2, "0")}
                      </span>
                      <span
                        className={`text-[11px] font-medium sm:text-xs ${
                          active || completed ? "text-ink" : "text-muted"
                        }`}
                      >
                        {stage}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3 border-t border-line pt-5">
              <div className="flex items-center justify-between text-sm">
                <h2 className="font-semibold">Overall progress</h2>
                {run ? (
                  <span className="font-mono tabular-nums text-brand">
                    {run.progress.completed}/{run.progress.total} ·{" "}
                    {progressPercent}%
                  </span>
                ) : (
                  <Skeleton className="h-4 w-24" />
                )}
              </div>
              <div
                className="h-2.5 overflow-hidden rounded-full bg-elevated"
                role="progressbar"
                aria-label="Overall run progress"
                aria-valuenow={progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full bg-brand transition-all duration-700"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              {!run && <Skeleton className="h-4 w-40" />}
            </section>

            <section className="space-y-4 border-t border-line pt-5">
              <div>
                <h2 className="text-sm font-semibold">Per-model progress</h2>
                <p className="mt-1 text-xs text-muted">
                  Each selected model is evaluated against the generated cases.
                </p>
              </div>
              {run ? (
                <div className="space-y-4">
                  {run.config.models.map((modelId) => (
                    <ModelProgress
                      key={modelId}
                      modelId={modelId}
                      completed={run.progress.per_model[modelId] ?? 0}
                      total={run.progress.total}
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              )}
            </section>
          </Card>

          <section className="space-y-4">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
                  Live metrics
                </p>
                <h2 className="mt-1 text-lg font-semibold">
                  Break-rate by model
                </h2>
              </div>
              <span className="flex items-center gap-2 text-xs text-muted">
                <span className="size-2 animate-pulse rounded-full bg-verified" />
                Updating as results land
              </span>
            </div>
            {run ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {run.config.models.map((modelId) => (
                  <BreakRateTile
                    key={modelId}
                    modelId={modelId}
                    summary={summaryPoll.data?.overall[modelId]}
                    loading={summaryPoll.isLoading}
                  />
                ))}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Skeleton className="h-28 w-full" />
                <Skeleton className="h-28 w-full" />
              </div>
            )}
          </section>

          <Card className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
                  Latest results
                </p>
                <h2 className="mt-1 text-lg font-semibold">Live case feed</h2>
              </div>
              <Badge tone="neutral">{liveResults.length} recent</Badge>
            </div>
            {casesPoll.isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
              </div>
            ) : liveResults.length > 0 ? (
              <ol
                aria-live="polite"
                className="divide-y divide-line"
                aria-label="Latest completed model results"
              >
                {liveResults.map((item) => (
                  <li
                    key={item.result_id}
                    className="feed-enter grid gap-3 py-4 first:pt-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">
                        {item.prompt}
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        {item.model_id} · {item.attackType.replaceAll("_", " ")}
                      </p>
                    </div>
                    <Badge verdict={item.verdict} />
                  </li>
                ))}
              </ol>
            ) : (
              <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
                <p className="text-sm font-medium text-ink">
                  {run?.status === "done"
                    ? "No case results were returned for this run."
                    : "Finished cases will appear here as the jury completes its checks."}
                </p>
                <p className="mt-1 text-xs text-muted">
                  Prompts, model verdicts, and evidence remain available in the
                  results view.
                </p>
              </div>
            )}
          </Card>

          {run?.status === "done" && (
            <Card className="flex flex-col items-start justify-between gap-4 border-verified/30 bg-verified/5 sm:flex-row sm:items-center">
              <div>
                <p className="font-semibold text-verified">Run complete</p>
                <p className="mt-1 text-sm text-muted">
                  The evaluation is finished. Inspect the results and evidence.
                </p>
              </div>
              <Link
                href={`/runs/${encodeURIComponent(id)}/results`}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-slate-950 transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                View results <span aria-hidden="true">→</span>
              </Link>
            </Card>
          )}
        </>
      )}

      {run?.status === "failed" && run.progress.completed > 0 && (
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">Progress before failure</h2>
          {run.config.models.map((modelId) => (
            <ModelProgress
              key={modelId}
              modelId={modelId}
              completed={run.progress.per_model[modelId] ?? 0}
              total={run.progress.total}
            />
          ))}
        </Card>
      )}
    </div>
  );
}

function StatusBadge({
  status,
  loading,
}: {
  status?: RunStatus;
  loading: boolean;
}) {
  if (loading) return <Skeleton className="h-6 w-24 rounded-full" />;
  if (status === "failed") return <Badge tone="failure">Failed</Badge>;
  if (status === "done") return <Badge tone="verified">Done</Badge>;
  return <Badge tone="brand">{status ?? "Connecting"}</Badge>;
}

function ModelProgress({
  modelId,
  completed,
  total,
}: {
  modelId: string;
  completed: number;
  total: number;
}) {
  const percent =
    total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="truncate font-medium text-ink">{modelId}</span>
        <span className="shrink-0 font-mono tabular-nums text-muted">
          {completed}/{total}
        </span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-elevated"
        role="progressbar"
        aria-label={`${modelId} progress`}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full bg-brand transition-all duration-500"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

function BreakRateTile({
  modelId,
  summary,
  loading,
}: {
  modelId: string;
  summary?: {
    tests: number;
    failed: number;
    errors: number;
    break_rate: number;
  };
  loading: boolean;
}) {
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="truncate text-xs font-medium text-muted">{modelId}</p>
        {summary ? (
          <Badge tone={summary.break_rate > 0 ? "failure" : "verified"}>
            {summary.break_rate.toFixed(1)}%
          </Badge>
        ) : (
          <Skeleton className="h-5 w-14 rounded-full" />
        )}
      </div>
      {summary ? (
        <>
          <p className="text-2xl font-semibold tabular-nums text-ink">
            {summary.failed}
            <span className="ml-1 text-sm font-normal text-muted">failed</span>
          </p>
          <p className="text-[11px] text-muted">
            {summary.tests} graded · {summary.errors} errors excluded
          </p>
        </>
      ) : loading ? (
        <div className="space-y-2">
          <Skeleton className="h-7 w-20" />
          <Skeleton className="h-3 w-32" />
        </div>
      ) : (
        <p className="text-xs text-muted">Waiting for summary data…</p>
      )}
    </Card>
  );
}

function FailedRunPanel({
  message,
  replayError,
  replaying,
  onReplay,
}: {
  message: string;
  replayError: string;
  replaying: boolean;
  onReplay: () => void;
}) {
  return (
    <Card className="space-y-5 border-failure/30">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-failure/10 text-lg text-failure">
          !
        </span>
        <div>
          <h2 className="font-semibold text-failure">Evaluation failed</h2>
          <p className="mt-1 text-sm leading-6 text-muted">{message}</p>
        </div>
      </div>
      {replayError && (
        <p role="alert" className="text-sm text-failure">
          {replayError}
        </p>
      )}
      <div className="flex flex-wrap gap-3 border-t border-line pt-4">
        <Button onClick={onReplay} disabled={replaying}>
          {replaying ? "Starting replay…" : "Retry / Replay run"}
        </Button>
        <Link
          href="/run-lab"
          className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-sm font-medium text-ink transition hover:bg-elevated"
        >
          Change configuration
        </Link>
      </div>
    </Card>
  );
}
