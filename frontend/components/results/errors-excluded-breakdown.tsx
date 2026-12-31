"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { loadErrorReasonCounts } from "@/lib/error-reasons";
import type { ErrorReasonCount } from "@/lib/results";

interface ErrorsExcludedBreakdownProps {
  runId: string;
  summaryErrorCount: number;
  initialBreakdown?: ErrorReasonCount[];
}

interface BreakdownRequest {
  runId: string;
  reasons?: ErrorReasonCount[];
  error?: string;
}

export function ErrorsExcludedBreakdown({
  runId,
  summaryErrorCount,
  initialBreakdown,
}: ErrorsExcludedBreakdownProps) {
  const [request, setRequest] = useState<BreakdownRequest | null>(null);

  useEffect(() => {
    if (initialBreakdown !== undefined) return;
    let active = true;
    loadErrorReasonCounts(runId)
      .then((reasons) => {
        if (active) setRequest({ runId, reasons });
      })
      .catch((cause: unknown) => {
        if (active) {
          setRequest({
            runId,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not load error reasons for this run.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [initialBreakdown, runId]);

  const currentRequest = request?.runId === runId ? request : undefined;
  const reasons = initialBreakdown ?? currentRequest?.reasons;
  const loading = reasons === undefined && !currentRequest?.error;
  const errorHref = `/runs/${encodeURIComponent(runId)}/results?tab=cases&verdict=ERROR#results-tab-cases`;

  return (
    <Card className="space-y-4 border-line p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">
            Errors excluded
          </p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight">
            Error reasons
          </h2>
          <p className="mt-1 text-xs leading-5 text-muted">
            The summary counts {summaryErrorCount} ERROR test
            {summaryErrorCount === 1 ? "" : "s"} excluded from the break-rate
            denominator.
          </p>
        </div>
        <Link
          href={errorHref}
          className="no-print inline-flex min-h-9 items-center rounded-lg border border-line bg-elevated px-3 text-xs font-semibold text-ink transition hover:border-brand/40 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          View ERROR cases →
        </Link>
      </div>

      {loading ? (
        <p className="text-sm text-muted" aria-live="polite">
          Loading error reasons…
        </p>
      ) : currentRequest?.error ? (
        <p role="status" className="text-sm text-muted">
          {currentRequest.error}
        </p>
      ) : reasons?.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {reasons.map(({ reason, count }) => (
            <li
              key={reason}
              className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5 text-sm"
            >
              <span className="min-w-0 flex-1 break-words text-ink">
                {reason}
              </span>
              <span className="shrink-0 font-mono text-xs tabular-nums text-muted">
                {count} error{count === 1 ? "" : "s"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          {summaryErrorCount > 0
            ? `No case-level ERROR reasons were returned, though the summary records ${summaryErrorCount} excluded ERROR test${summaryErrorCount === 1 ? "" : "s"}.`
            : "No ERROR result reasons were returned for this run."}
        </p>
      )}
    </Card>
  );
}
