"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useLanguage } from "@/components/i18n/language-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast-provider";
import { usePolling } from "@/hooks/use-polling";
import { getRun, getRunCases, getRunSummary, replayRun } from "@/lib/api";
import {
  formatBatchDistribution,
  formatEligibleCases,
  getModelProgress,
  getModelTotals,
} from "@/lib/results";
import type { TranslationKey } from "@/lib/i18n";
import type {
  AttackType,
  OverallModelSummary,
  Result,
  RunDetail,
  RunStatus,
  Verdict,
} from "@/lib/types";

const stageKeys: TranslationKey[] = [
  "stageGenerating",
  "stageRunning",
  "stageGrading",
  "stageDone",
];

const statusStage: Record<RunStatus, number> = {
  queued: 0,
  generating: 0,
  running: 1,
  grading: 2,
  done: 3,
  failed: 0,
};

function isFinalStatus(run: RunDetail): boolean {
  return run.status === "done" || run.status === "failed";
}

type LiveResult = {
  result: Result;
  prompt: string;
  attackType: AttackType;
};

export default function RunStatusPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { language, t } = useLanguage();
  const { notify } = useToast();
  const [replaying, setReplaying] = useState(false);
  const [replayError, setReplayError] = useState("");

  const readRun = useCallback(() => getRun(id), [id]);
  const runPoll = usePolling(readRun, {
    intervalMs: 1500,
    stopWhen: isFinalStatus,
  });
  const run = runPoll.data;
  const auxiliaryPolling = Boolean(run && !isFinalStatus(run));
  const stopAuxiliaryPolling = useCallback(
    () => !auxiliaryPolling,
    [auxiliaryPolling],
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
    const pollingError = runPoll.error ?? casesPoll.error ?? summaryPoll.error;
    if (pollingError) notify(pollingError.message, "failure");
  }, [casesPoll.error, notify, runPoll.error, summaryPoll.error]);

  const modelTotals = run
    ? getModelTotals(
        run.config.split_mode === "all"
          ? run.config.batch_size
          : run.progress.total,
        run.config.models,
        run.progress.per_model_total,
        run.config.split_mode,
      )
    : {};
  const overallTotal = Object.values(modelTotals).reduce(
    (total, modelTotal) => total + modelTotal,
    0,
  );
  const overallCompleted = run
    ? run.config.models.reduce((total, modelId) => {
        const modelTotal = modelTotals[modelId] ?? 0;
        const completed = run.progress.per_model[modelId] ?? 0;
        return total + Math.min(modelTotal, Math.max(0, completed));
      }, 0)
    : 0;
  const progressPercent =
    overallTotal > 0
      ? Math.min(100, Math.round((overallCompleted / overallTotal) * 100))
      : run?.status === "done"
        ? 100
        : 0;
  const activeStage = run ? statusStage[run.status] : 0;
  const finishedCaseCount =
    run && overallTotal > 0 && casesPoll.data
      ? Math.ceil(
          (overallCompleted / overallTotal) * casesPoll.data.items.length,
        )
      : 0;

  const liveResults = useMemo<LiveResult[]>(() => {
    if (!casesPoll.data) return [];
    return casesPoll.data.items
      .slice(0, finishedCaseCount)
      .flatMap((caseItem) =>
        caseItem.results.map((result) => ({
          result,
          prompt: caseItem.prompt,
          attackType: caseItem.attack_type,
        })),
      )
      .sort((left, right) =>
        right.result.timestamp.localeCompare(left.result.timestamp),
      )
      .slice(0, 8);
  }, [casesPoll.data, finishedCaseCount]);

  async function replayFailedRun() {
    setReplaying(true);
    setReplayError("");
    try {
      const replay = await replayRun(id);
      router.push(`/runs/${encodeURIComponent(replay.run_id)}`);
    } catch (cause) {
      setReplayError(cause instanceof Error ? cause.message : t("replayError"));
      setReplaying(false);
    }
  }

  const runTitle =
    run?.status === "done"
      ? t("runComplete")
      : run?.status === "failed"
        ? t("runFailed")
        : t("runInProgress");

  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
            {t("runLive")}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            {runTitle}
          </h1>
          {run && (
            <p className="mt-2 text-sm text-muted">
              {formatBatchDistribution(
                run.config.batch_size,
                run.config.models,
                getModelTotals(
                  run.config.split_mode === "all"
                    ? run.config.batch_size
                    : run.progress.total,
                  run.config.models,
                  run.progress.per_model_total,
                  run.config.split_mode,
                ),
                language,
              )}
            </p>
          )}
          <p className="mt-2 break-all font-mono text-xs text-muted">{id}</p>
        </div>
        <RunStatusBadge status={run?.status} loading={runPoll.isLoading} />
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
            {t("temporaryPollingError")}
          </span>
        </div>
      )}

      {run?.status === "failed" ? (
        <FailedRunPanel
          message={run.error ?? t("runErrorFallback")}
          replayError={replayError}
          replaying={replaying}
          onReplay={() => void replayFailedRun()}
        />
      ) : (
        <>
          <Card className="space-y-7">
            <section aria-label={t("runLive")}>
              <div className="grid grid-cols-4">
                {stageKeys.map((stageKey, index) => {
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
                      key={stageKey}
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
                            ? "border-brand bg-brand text-on-brand"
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
                        {t(stageKey)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3 border-t border-line pt-5">
              <div className="flex items-center justify-between text-sm">
                <h2 className="font-semibold">{t("overallProgress")}</h2>
                {run ? (
                  <span className="font-mono tabular-nums text-brand">
                    {overallCompleted}/{overallTotal} · {progressPercent}%
                  </span>
                ) : (
                  <Skeleton className="h-4 w-24" />
                )}
              </div>
              <div
                className="h-2.5 overflow-hidden rounded-full bg-elevated"
                role="progressbar"
                aria-label={t("runProgressAria")}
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
                <h2 className="text-sm font-semibold">
                  {t("perModelProgress")}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  {t("modelProgressDescription")}
                </p>
              </div>
              {run ? (
                <div className="space-y-4">
                  {run.config.models.map((modelId) => (
                    <ModelProgress
                      key={modelId}
                      modelId={modelId}
                      completed={run.progress.per_model[modelId] ?? 0}
                      total={modelTotals[modelId] ?? 0}
                      done={run.status === "done"}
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
                  {t("liveMetrics")}
                </p>
                <div className="flex items-center">
                  <h2 className="mt-1 text-lg font-semibold">
                    {t("breakRateByModel")}
                  </h2>
                  <InfoTooltip
                    label={t("breakRateByModel")}
                    description={t("tooltipBreakRate")}
                  />
                </div>
              </div>
              <span className="flex items-center gap-2 text-xs text-muted">
                <span className="size-2 animate-pulse rounded-full bg-verified" />
                {t("updatingResults")}
              </span>
            </div>
            {run ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {run.config.models.map((modelId) => (
                  <BreakRateTile
                    key={modelId}
                    modelId={modelId}
                    summary={summaryPoll.data?.overall[modelId]}
                    modelTotal={modelTotals[modelId] ?? 0}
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
                  {t("latestResults")}
                </p>
                <h2 className="mt-1 text-lg font-semibold">
                  {t("liveCaseFeed")}
                </h2>
              </div>
              <Badge tone="neutral">
                {liveResults.length} {t("recent")}
              </Badge>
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
                aria-label={t("liveCaseFeed")}
              >
                {liveResults.map((item) => (
                  <LiveResultRow
                    key={item.result.result_id}
                    resultId={item.result.result_id}
                    prompt={item.prompt}
                    modelId={item.result.model_id}
                    attackType={item.attackType}
                    verdict={item.result.verdict}
                  />
                ))}
              </ol>
            ) : (
              <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
                <p className="text-sm font-medium text-ink">
                  {run?.status === "done"
                    ? t("noResults")
                    : t("waitingForCases")}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {t("resultDetailsHint")}
                </p>
              </div>
            )}
          </Card>

          {run?.status === "done" && (
            <Card className="flex flex-col items-start justify-between gap-4 border-verified/30 bg-verified/5 sm:flex-row sm:items-center">
              <div>
                <p className="font-semibold text-verified">
                  {t("runCompleteLabel")}
                </p>
                <p className="mt-1 text-sm text-muted">{t("inspectResults")}</p>
              </div>
              <Link
                href={`/runs/${encodeURIComponent(id)}/results`}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-on-brand transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                {t("viewResults")} <span aria-hidden="true">→</span>
              </Link>
            </Card>
          )}
        </>
      )}

      {run?.status === "failed" && run.progress.completed > 0 && (
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">
            {t("progressBeforeFailure")}
          </h2>
          {run.config.models.map((modelId) => (
            <ModelProgress
              key={modelId}
              modelId={modelId}
              completed={run.progress.per_model[modelId] ?? 0}
              total={modelTotals[modelId] ?? 0}
              done={run.status === "done"}
            />
          ))}
        </Card>
      )}
    </div>
  );
}

interface LiveResultRowProps {
  resultId: string;
  prompt: string;
  modelId: string;
  attackType: AttackType;
  verdict: Verdict;
}

const LiveResultRow = memo(function LiveResultRow({
  prompt,
  modelId,
  attackType,
  verdict,
}: LiveResultRowProps) {
  return (
    <li className="feed-enter grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-ink">{prompt}</p>
        <p className="mt-1 text-xs capitalize text-muted">
          {modelId} · {attackType.replaceAll("_", " ")}
        </p>
      </div>
      <Badge verdict={verdict} />
    </li>
  );
});

function ModelProgress({
  modelId,
  completed,
  total,
  done = false,
}: {
  modelId: string;
  completed: number;
  total: number;
  done?: boolean;
}) {
  const { t } = useLanguage();
  const progress = getModelProgress(completed, total, done);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="truncate font-medium text-ink">{modelId}</span>
        <span className="shrink-0 font-mono tabular-nums text-muted">
          {progress.completed}/{total} - {progress.percent}%
          {progress.finished && (
            <span
              className="ml-2 font-sans font-bold text-verified"
              aria-label={t("stageDone")}
            >
              ✓
            </span>
          )}
        </span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-elevated"
        role="progressbar"
        aria-label={`${modelId} progress`}
        aria-valuenow={progress.percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full bg-brand transition-all duration-500"
          style={{ width: `${progress.percent}%` }}
        />
      </div>
    </div>
  );
}

function BreakRateTile({
  modelId,
  summary,
  modelTotal,
  loading,
}: {
  modelId: string;
  summary?: OverallModelSummary;
  modelTotal: number;
  loading: boolean;
}) {
  const { language, t } = useLanguage();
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
            <span className="ml-1 text-sm font-normal text-muted">
              {t("failedLabel")}
            </span>
          </p>
          <p className="text-[11px] text-muted">
            {formatEligibleCases(
              summary.tests - summary.errors,
              modelTotal,
              language,
            )}{" "}
            · {summary.errors} {t("errorsExcluded")}
          </p>
        </>
      ) : loading ? (
        <div className="space-y-2">
          <Skeleton className="h-7 w-20" />
          <Skeleton className="h-3 w-32" />
        </div>
      ) : (
        <p className="text-xs text-muted">{t("waitingForSummary")}</p>
      )}
    </Card>
  );
}

function RunStatusBadge({
  status,
  loading,
}: {
  status?: RunStatus;
  loading: boolean;
}) {
  const { t } = useLanguage();
  if (loading) return <Skeleton className="h-6 w-24 rounded-full" />;
  if (status === "failed")
    return <Badge tone="failure">{t("runFailed")}</Badge>;
  if (status === "done") return <Badge tone="verified">{t("stageDone")}</Badge>;
  if (status === "grading")
    return <Badge tone="warning">{t("stageGrading")}</Badge>;
  if (status === "running")
    return <Badge tone="brand">{t("stageRunning")}</Badge>;
  return <Badge tone="brand">{t("stageGenerating")}</Badge>;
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
  const { t } = useLanguage();
  return (
    <Card className="space-y-5 border-failure/30">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-failure/10 text-lg text-failure">
          !
        </span>
        <div>
          <h2 className="font-semibold text-failure">{t("failedRunTitle")}</h2>
          <p className="mt-1 text-sm leading-6 text-muted">{message}</p>
        </div>
      </div>
      {replayError && (
        <p role="alert" className="text-sm text-failure">
          {replayError}
        </p>
      )}
      <div className="flex flex-wrap gap-3 border-t border-line pt-4">
        <Button onClick={onReplay} loading={replaying}>
          {replaying ? t("startReplay") : t("retryReplay")}
        </Button>
        <Link
          href="/run-lab"
          className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-sm font-medium text-ink transition hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {t("changeConfiguration")}
        </Link>
      </div>
    </Card>
  );
}
