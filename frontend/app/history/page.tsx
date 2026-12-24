"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast-provider";
import { listRuns, getRunSummary, replayRun } from "@/lib/api";
import type { RunListItem, RunStatus } from "@/lib/types";

type RunFilter = "all" | RunStatus;

export default function HistoryPage() {
  const router = useRouter();
  const { notify } = useToast();
  const [runs, setRuns] = useState<RunListItem[]>([]);
  const [worstRates, setWorstRates] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<RunFilter>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [replayingId, setReplayingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");

  const loadRuns = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const loadedRuns = await listRuns();
      setRuns(loadedRuns);
      setLoading(false);

      const rates: Record<string, number> = {};
      let nextIndex = 0;
      let hadSummaryErrors = false;
      const worker = async () => {
        while (nextIndex < loadedRuns.length) {
          const run = loadedRuns[nextIndex];
          nextIndex += 1;
          try {
            const summary = await getRunSummary(run.id);
            const modelSummaries = Object.values(summary.overall);
            if (modelSummaries.length > 0) {
              rates[run.id] = Math.max(
                ...modelSummaries.map((model) => model.break_rate),
              );
            }
          } catch {
            hadSummaryErrors = true;
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(3, loadedRuns.length) }, () => worker()),
      );
      setWorstRates(rates);
      if (hadSummaryErrors) {
        notify("Some run summaries could not be loaded.", "failure");
      }
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Could not load run history.";
      setLoadError(message);
      notify(message, "failure");
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadRuns(), 0);
    return () => window.clearTimeout(timer);
  }, [loadRuns]);

  const filteredRuns = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return runs.filter((run) => {
      const matchesStatus =
        statusFilter === "all" || run.status === statusFilter;
      const searchable = [run.id, run.domain, run.status, ...run.models]
        .join(" ")
        .toLocaleLowerCase();
      return matchesStatus && (!query || searchable.includes(query));
    });
  }, [runs, search, statusFilter]);

  async function replay(runId: string) {
    setReplayingId(runId);
    try {
      const result = await replayRun(runId);
      router.push(`/runs/${encodeURIComponent(result.run_id)}`);
    } catch (cause) {
      notify(
        cause instanceof Error ? cause.message : "Could not replay this run.",
        "failure",
      );
    } finally {
      setReplayingId(null);
    }
  }

  async function refreshHistory() {
    setRefreshing(true);
    await loadRuns();
    setRefreshing(false);
  }

  return (
    <section className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
            Run archive
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            History
          </h1>
          <p className="mt-2 text-sm text-muted">
            Browse evaluations, inspect their break rates, or replay a run.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => void refreshHistory()}
          disabled={loading || refreshing}
        >
          {refreshing ? "Refreshing…" : "Refresh history"}
        </Button>
      </header>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
        <label className="space-y-2 text-sm font-medium text-ink">
          Search runs
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder="Search ID, domain, or model"
            className="min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink outline-none placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </label>
        <Select
          id="history-status"
          label="Status"
          value={statusFilter}
          onChange={(event) =>
            setStatusFilter(event.currentTarget.value as RunFilter)
          }
          options={[
            { label: "All statuses", value: "all" },
            { label: "Queued", value: "queued" },
            { label: "Generating", value: "generating" },
            { label: "Running", value: "running" },
            { label: "Grading", value: "grading" },
            { label: "Done", value: "done" },
            { label: "Failed", value: "failed" },
          ]}
        />
      </div>

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-52 w-full" />
          <Skeleton className="h-52 w-full" />
        </div>
      ) : loadError ? (
        <EmptyState
          title="Could not load run history"
          description={loadError}
          action={
            <Button onClick={() => void refreshHistory()}>Try again</Button>
          }
        />
      ) : filteredRuns.length === 0 ? (
        <EmptyState
          title={runs.length === 0 ? "No runs yet" : "No matching runs"}
          description={
            runs.length === 0
              ? "Launch your first stress test to start building a reproducible evaluation history."
              : "Try changing your search or status filter."
          }
          action={
            runs.length === 0 ? (
              <Link
                href="/run-lab"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-4 text-sm font-semibold text-slate-950 transition hover:brightness-110"
              >
                Start a stress test
              </Link>
            ) : (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearch("");
                  setStatusFilter("all");
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filteredRuns.map((run) => (
            <Card key={run.id} className="flex min-w-0 flex-col gap-5 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold capitalize">
                    {run.domain} evaluation
                  </h2>
                  <p className="mt-1 break-all font-mono text-[11px] text-muted">
                    {run.id}
                  </p>
                </div>
                <RunStatusBadge status={run.status} />
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm">
                <div className="min-w-0">
                  <dt className="text-xs text-muted">Created</dt>
                  <dd className="mt-1 text-ink">
                    {formatDate(run.created_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Batch size</dt>
                  <dd className="mt-1 text-ink">{run.batch_size} tests</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-muted">Models</dt>
                  <dd
                    className="mt-1 truncate text-ink"
                    title={run.models.join(", ")}
                  >
                    {run.models.join(", ")}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Worst break-rate</dt>
                  <dd
                    className={`mt-1 font-semibold tabular-nums ${
                      (worstRates[run.id] ?? 0) > 0
                        ? "text-failure"
                        : "text-verified"
                    }`}
                  >
                    {worstRates[run.id] === undefined
                      ? "—"
                      : `${worstRates[run.id].toFixed(1)}%`}
                  </dd>
                </div>
              </dl>

              <div className="mt-auto flex flex-wrap gap-2 border-t border-line pt-4">
                <Link
                  href={`/runs/${encodeURIComponent(run.id)}`}
                  className="inline-flex min-h-10 items-center justify-center rounded-lg bg-brand px-4 text-sm font-semibold text-slate-950 transition hover:brightness-110"
                >
                  Open run
                </Link>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void replay(run.id)}
                  disabled={replayingId === run.id}
                >
                  {replayingId === run.id ? "Replaying…" : "Replay"}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

function RunStatusBadge({ status }: { status: RunStatus }) {
  if (status === "done") return <Badge tone="verified">Done</Badge>;
  if (status === "failed") return <Badge tone="failure">Failed</Badge>;
  if (status === "grading") return <Badge tone="warning">Grading</Badge>;
  return <Badge tone="brand">{status}</Badge>;
}

function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="mx-auto flex min-h-64 max-w-2xl flex-col items-center justify-center gap-3 border-dashed text-center">
      <span
        aria-hidden="true"
        className="grid size-12 place-items-center rounded-2xl bg-brand-soft text-2xl text-brand"
      >
        ◈
      </span>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-md text-sm leading-6 text-muted">{description}</p>
      {action}
    </Card>
  );
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
}
