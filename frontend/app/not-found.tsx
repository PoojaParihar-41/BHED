import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

export default function NotFound() {
  return (
    <Card className="mx-auto max-w-xl space-y-4 p-7 text-center sm:p-10">
      <Badge tone="warning">404 · Not found</Badge>
      <h1 className="text-3xl font-semibold tracking-tight">Run not found</h1>
      <p className="text-sm leading-6 text-muted">
        This run ID is not available in the current fixture or connected
        environment.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link
          href="/guided-demo"
          className="inline-flex min-h-11 items-center rounded-xl bg-brand px-4 text-sm font-bold text-slate-950"
        >
          Play offline demo
        </Link>
        <Link
          href="/history"
          className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-sm font-semibold text-ink"
        >
          Run history
        </Link>
      </div>
    </Card>
  );
}
