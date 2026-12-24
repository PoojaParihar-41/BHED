"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-xl py-8">
      <Card className="space-y-4">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-failure">
          Page error
        </p>
        <h1 className="text-2xl font-semibold">This page hit an error.</h1>
        <p className="break-words text-sm leading-6 text-muted">
          {error.message || "An unexpected error occurred."}
        </p>
        {error.digest && (
          <p className="font-mono text-xs text-muted">
            Reference: {error.digest}
          </p>
        )}
        <Button onClick={reset}>Try again</Button>
      </Card>
    </div>
  );
}
