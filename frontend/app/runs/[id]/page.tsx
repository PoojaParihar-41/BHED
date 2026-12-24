"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { memo, useCallback, useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useLanguage } from "@/components/i18n/language-provider";
import { usePolling } from "@/hooks/use-polling";
import { getRun, getRunCases } from "@/lib/api";
import type { AttackType, RunDetail, RunStatus, Verdict } from "@/lib/types";

function isTerminalRun(run: RunDetail): boolean {
  return run.status === "done" || run.status === "failed";
}

export default function RunStatusPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useLanguage();
  const readRun = useCallback(() => getRun(id), [id]);
  const runPoll = usePolling(readRun, {
    intervalMs: 1500,
    stopWhen: isTerminalRun,
  });
  const run = runPoll.data;
  const auxiliaryPolling = Boolean(run && !isTerminalRun(run));
  const stopAuxiliaryPolling = useCallback(
    () => !auxiliaryPolling,
    [auxiliaryPolling],
  );
  const readCases = useCallback(
    () => getRunCases(id, { page: 1, page_size: 12 }),
    [id],
  );
  const casesPoll = usePolling(readCases, {
    intervalMs: 1500,
    enabled: Boolean(run),
    stopWhen: stopAuxiliaryPolling,
  });
  const error = runPoll.error?.message ?? casesPoll.error?.message ?? "";

  const progress =
    run && run.progress.total > 0
      ? Math.round((run.progress.completed / run.progress.total) * 100)
      : 0;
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
          resultId: result.result_id,
          prompt: caseItem.prompt,
          modelId: result.model_id,
          attackType: caseItem.attack_type,
          verdict: result.verdict,
          timestamp: result.timestamp,
        })),
      )
      .sort((left, right) => right.timestamp.localeCompare(left.timestamp))
      .slice(0, 6);
  }, [casesPoll.data, completedCaseCount]);

  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
          {t("runSubmitted")}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          {run?.status === "done"
            ? t("runComplete")
            : run?.status === "failed"
              ? t("runFailed")
              : t("runInProgress")}
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          {t("runStatusDescription")}
        </p>
      </header>

      <Card className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-muted">{t("runId")}</p>
            {run ? (
              <p className="mt-1 break-all font-mono text-sm text-ink">
                {run.run_id}
              </p>
            ) : (
              <Skeleton className="mt-2 h-5 w-56" />
            )}
          </div>
          <RunStatusBadge status={run?.status} loading={!run} />
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-failure/30 bg-failure/10 p-4 text-sm text-failure"
          >
            {error}
          </div>
        ) : (
          <>
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted">{t("overallProgress")}</span>
                <span className="font-mono font-semibold tabular-nums text-ink">
                  {progress}%
                </span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-elevated"
                role="progressbar"
                aria-label={t("runProgressAria")}
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full bg-brand transition-all duration-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="text-xs text-muted">
                {run
                  ? `${run.progress.completed}/${run.progress.total} ${t("testsComplete")}`
                  : t("loadingRun")}
              </p>
            </div>

            {run && (
              <div className="grid gap-3 border-t border-line pt-5 sm:grid-cols-3">
                <Metric label={t("summaryDomain")} value={run.config.domain} />
                <Metric
                  label={t("summaryAttacks")}
                  value={String(run.config.attack_types.length)}
                />
                <Metric
                  label={t("models")}
                  value={String(run.config.models.length)}
                />
              </div>
            )}
          </>
        )}

        <div className="flex flex-wrap gap-3 border-t border-line pt-5">
          <Link
            href="/history"
            className="inline-flex min-h-10 items-center rounded-lg border border-line px-4 text-sm font-medium text-ink transition hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {t("navHistory")}
          </Link>
          <Link
            href="/run-lab"
            className="inline-flex min-h-10 items-center rounded-lg px-4 text-sm font-medium text-brand transition hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {t("startStressTest")}
          </Link>
        </div>
      </Card>

      <Card className="space-y-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
            {t("latestResults")}
          </p>
          <h2 className="mt-1 text-lg font-semibold">{t("liveCaseFeed")}</h2>
        </div>
        {casesPoll.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : liveResults.length > 0 ? (
          <ol
            aria-live="polite"
            aria-label={t("liveCaseFeed")}
            className="divide-y divide-line"
          >
            {liveResults.map((item) => (
              <LiveResultRow
                key={item.resultId}
                resultId={item.resultId}
                prompt={item.prompt}
                modelId={item.modelId}
                attackType={item.attackType}
                verdict={item.verdict}
              />
            ))}
          </ol>
        ) : (
          <p className="rounded-xl border border-dashed border-line p-5 text-sm text-muted">
            {t("waitingForCases")}
          </p>
        )}
      </Card>

      <div className="flex items-center gap-3 text-sm text-muted">
        <span className="size-2 animate-pulse rounded-full bg-brand" />
        {t("resultsIntegrity")}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => window.location.reload()}
          className="ml-auto"
        >
          {t("refresh")}
        </Button>
      </div>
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

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-canvas/80 p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 truncate text-sm font-semibold capitalize text-ink">
        {value}
      </p>
    </div>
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
  if (status === "done") return <Badge tone="verified">{t("stageDone")}</Badge>;
  if (status === "failed")
    return <Badge tone="failure">{t("runFailed")}</Badge>;
  if (status === "grading")
    return <Badge tone="warning">{t("stageGrading")}</Badge>;
  if (status === "running")
    return <Badge tone="brand">{t("stageRunning")}</Badge>;
  if (status === "queued")
    return <Badge tone="neutral">{t("stageGenerating")}</Badge>;
  return <Badge tone="brand">{t("stageGenerating")}</Badge>;
}
