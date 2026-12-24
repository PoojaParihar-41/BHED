import Link from "next/link";
import { Card } from "@/components/ui/card";

export default function NotFoundPage() {
  return (
    <div className="mx-auto max-w-xl py-8">
      <Card className="space-y-4 text-center">
        <p className="font-mono text-sm font-semibold text-brand">
          404 · NOT FOUND
        </p>
        <h1 className="text-2xl font-semibold">This lab path doesn’t exist.</h1>
        <p className="text-sm leading-6 text-muted">
          The page may have moved, or this run link may be incomplete.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link
            href="/guided-demo"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-4 text-sm font-semibold text-on-brand transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Play offline demo
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-ink transition hover:bg-elevated"
          >
            Return to BHED
          </Link>
        </div>
      </Card>
    </div>
  );
}
