"use client";

import "./globals.css";
import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="grid min-h-screen place-items-center bg-canvas p-4 text-ink">
        <main className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-failure">
            BHED · Application error
          </p>
          <h1 className="mt-3 text-2xl font-semibold">
            The diagnostic lab encountered an error.
          </h1>
          <p className="mt-3 break-words text-sm leading-6 text-muted">
            {error.message || "An unexpected application error occurred."}
          </p>
          <Button className="mt-5" onClick={reset}>
            Try again
          </Button>
        </main>
      </body>
    </html>
  );
}
