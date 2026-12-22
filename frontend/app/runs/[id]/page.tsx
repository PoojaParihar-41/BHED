"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getRun } from "@/lib/api";
import type { RunDetail } from "@/lib/types";

export default function RunStatusPage() {
  const { id } = useParams<{ id: string }>();
  const [run, setRun] = useState<RunDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getRun(id)
      .then((detail) => {
        if (active) setRun(detail);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error ? cause.message : "Could not load this run.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    if (!run || run.status === "done" || run.status === "failed") return;

    const timer = window.setTimeout(() => {
      getRun(id)
        .then(setRun)
        .catch((cause: unknown) => {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not refresh this run.",
          );
        });
    }, 900);

    return () => window.clearTimeout(timer);
  }, [id, run]);

  const progress =
    run && run.progress.total > 0
      ? Math.round((run.progress.completed / run.progress.total) * 100)
      : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
          Run submitted
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Stress test in progress
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          Your configuration is saved. BHED is generating cases, querying the
          selected models, and preparing the evaluations.
        </p>
      </header>

      <Card className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-muted">Run ID</p>
            {run ? (
              <p className="mt-1 break-all font-mono text-sm text-ink">
                {run.run_id}
              </p>
            ) : (
              <Skeleton className="mt-2 h-5 w-56" />
            )}
          </div>
          <Badge tone={run?.status === "done" ? "verified" : "brand"}>
            {run?.status ?? "loading"}
          </Badge>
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
                <span className="text-muted">Evaluation progress</span>
                <span className="font-mono font-semibold tabular-nums text-ink">
                  {progress}%
                </span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-elevated"
                role="progressbar"
                aria-label="Run progress"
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
                  ? `${run.progress.completed} of ${run.progress.total} tests complete`
                  : "Connecting to the evaluation run…"}
              </p>
            </div>

            {run && (
              <div className="grid gap-3 border-t border-line pt-5 sm:grid-cols-3">
                <Metric label="Domain" value={run.config.domain} />
                <Metric
                  label="Attack types"
                  value={String(run.config.attack_types.length)}
                />
                <Metric
                  label="Models"
                  value={String(run.config.models.length)}
                />
              </div>
            )}
          </>
        )}

        <div className="flex flex-wrap gap-3 border-t border-line pt-5">
          <Link
            href="/history"
            className="inline-flex min-h-10 items-center rounded-lg border border-line px-4 text-sm font-medium text-ink transition hover:bg-elevated"
          >
            View run history
          </Link>
          <Link
            href="/run-lab"
            className="inline-flex min-h-10 items-center rounded-lg px-4 text-sm font-medium text-brand transition hover:bg-brand-soft"
          >
            Configure another run
          </Link>
        </div>
      </Card>

      <div className="flex items-center gap-3 text-sm text-muted">
        <span className="size-2 animate-pulse rounded-full bg-brand" />
        Results and hash-chain integrity will be available when the run
        finishes.
        <Button
          variant="ghost"
          size="sm"
          onClick={() => window.location.reload()}
          className="ml-auto"
        >
          Refresh
        </Button>
      </div>
    </div>
  );
}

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
