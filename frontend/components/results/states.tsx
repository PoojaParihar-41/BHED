import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { clamp, titleCase } from "@/lib/results";
import type { RunDetail } from "@/lib/types";

export function ResultsLoadingState() {
  return (
    <div
      className="space-y-8"
      aria-busy="true"
      aria-label="Loading run results"
    >
      <header className="space-y-4">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-14 w-80 max-w-full" />
        <Skeleton className="h-4 w-full max-w-xl" />
      </header>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-24 rounded-card" />
        ))}
      </div>
      <Skeleton className="h-12 w-full" />
      <div className="grid gap-3 md:grid-cols-2">
        <Skeleton className="h-56 rounded-card" />
        <Skeleton className="h-56 rounded-card" />
      </div>
    </div>
  );
}

export function ResultsErrorState({ message }: { message: string }) {
  return (
    <Card className="mx-auto max-w-2xl space-y-5 border-failure/30 p-6 sm:p-8">
      <div>
        <Badge tone="failure">Unable to show results</Badge>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">
          This run could not be loaded
        </h1>
        <p role="alert" className="mt-2 text-sm leading-6 text-muted">
          {message}
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => window.location.reload()}>
          Try again
        </Button>
        <Link
          href="/history"
          className="inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-semibold text-brand transition hover:bg-brand-soft"
        >
          Run history
        </Link>
      </div>
    </Card>
  );
}

export function NotFinishedState({ run }: { run: RunDetail }) {
  const progress =
    run.progress.total > 0
      ? clamp((run.progress.completed / run.progress.total) * 100, 0, 100)
      : 0;

  return (
    <Card className="mx-auto max-w-2xl space-y-6 p-6 sm:p-8">
      <div>
        <Badge tone="warning">{titleCase(run.status)}</Badge>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">
          Results are still being prepared
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          The overview becomes available when all model evaluations finish. This
          run is {titleCase(run.status).toLowerCase()}.
        </p>
      </div>
      <div className="space-y-3">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted">Evaluation progress</span>
          <span className="font-mono font-semibold tabular-nums text-ink">
            {Math.round(progress)}%
          </span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-elevated"
          role="progressbar"
          aria-label="Run progress"
          aria-valuenow={Math.round(progress)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-brand transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${progress}%` }}
          />
        </div>
        <p className="text-xs text-muted">
          {run.progress.completed} of {run.progress.total} tests complete
        </p>
      </div>
      <div className="flex flex-wrap gap-3 border-t border-line pt-5">
        <Button variant="secondary" onClick={() => window.location.reload()}>
          Refresh results
        </Button>
        <Link
          href={`/runs/${encodeURIComponent(run.run_id)}`}
          className="inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-semibold text-brand transition hover:bg-brand-soft"
        >
          View run status
        </Link>
      </div>
    </Card>
  );
}

export function TabScaffold({
  label,
  description,
}: {
  label: string;
  description: string;
}) {
  return (
    <Card className="mx-auto max-w-2xl p-6 text-center sm:p-10">
      <span
        aria-hidden="true"
        className="mx-auto grid size-12 place-items-center rounded-2xl bg-brand-soft text-xl text-brand"
      >
        ◈
      </span>
      <h2 className="mt-4 text-xl font-semibold">{label}</h2>
      <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-muted">
        {description}
      </p>
    </Card>
  );
}
