"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { replayRun } from "@/lib/api";

interface NoUsableResultsBannerProps {
  errorCount: number;
  runId: string;
  casesHref: string;
  onCasesClick?: () => void;
}

export function NoUsableResultsBanner({
  errorCount,
  runId,
  casesHref,
  onCasesClick,
}: NoUsableResultsBannerProps) {
  const router = useRouter();
  const [replaying, setReplaying] = useState(false);
  const [replayError, setReplayError] = useState("");

  async function replay(): Promise<void> {
    setReplaying(true);
    setReplayError("");
    try {
      const nextRun = await replayRun(runId);
      router.push(`/runs/${encodeURIComponent(nextRun.run_id)}`);
    } catch (cause) {
      setReplayError(
        cause instanceof Error ? cause.message : "Could not replay this run.",
      );
      setReplaying(false);
    }
  }

  return (
    <Card
      role="alert"
      className="space-y-5 border-failure/35 bg-failure/5 p-5 sm:p-7"
    >
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-failure">
          No usable results
        </p>
        <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink sm:text-2xl">
          All {errorCount.toLocaleString()} evaluations errored.
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
          This run has no usable results. Check the backend provider settings,
          then inspect the Cases tab for error reasons.
        </p>
      </div>
      <div className="no-print flex flex-wrap gap-3">
        <Link
          href={casesHref}
          onClick={onCasesClick}
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink transition hover:border-failure/40 hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-failure"
        >
          View Cases and error reasons
        </Link>
        <Button
          variant="danger"
          onClick={() => void replay()}
          loading={replaying}
        >
          {replaying ? "Starting replay…" : "Replay"}
        </Button>
      </div>
      {replayError && (
        <p role="status" className="no-print text-sm text-failure">
          Replay failed: {replayError}
        </p>
      )}
    </Card>
  );
}
