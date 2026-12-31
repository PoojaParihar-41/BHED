"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Toast } from "@/components/ui/toast";
import {
  exportRun,
  getRunIntegrity,
  isMockMode,
  replayRun,
  type MockIntegrityScenario,
} from "@/lib/api";
import {
  extractExportHeadHash,
  headHashesMatch,
  sha256Hex,
} from "@/lib/reproducibility";
import { formatRunDate, titleCase } from "@/lib/results";
import type { IntegrityResponse, Model, RunDetail } from "@/lib/types";

type IntegrityState = "idle" | "checking" | "valid" | "tampered" | "error";
type ExportFormat = "json" | "csv";
type ToastTone = "failure" | "success" | "info";

interface ReproducibilityPanelProps {
  run: RunDetail;
  models: Model[];
  modelVersions: Record<string, string>;
}

interface ExportComparison {
  state: "checking" | "match" | "mismatch" | "error";
  fileName: string;
  exportHeadHash?: string;
  fingerprint?: string;
  message?: string;
}

const mockScenarios: Array<{
  value: MockIntegrityScenario;
  label: string;
}> = [
  { value: "valid", label: "Valid chain" },
  { value: "tampered", label: "Tampered at entry 17" },
  { value: "error", label: "Integrity API error" },
];

const maxExportBytes = 10 * 1024 * 1024;

export function ReproducibilityPanel({
  run,
  models,
  modelVersions,
}: ReproducibilityPanelProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [integrityState, setIntegrityState] = useState<IntegrityState>("idle");
  const [integrity, setIntegrity] = useState<IntegrityResponse | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [integrityError, setIntegrityError] = useState("");
  const [mockScenario, setMockScenario] =
    useState<MockIntegrityScenario>("valid");
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [comparison, setComparison] = useState<ExportComparison | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    tone: ToastTone;
  } | null>(null);

  const dismissToast = useCallback(() => setToast(null), []);

  async function checkIntegrity(): Promise<void> {
    setIntegrityState("checking");
    setIntegrity(null);
    setIntegrityError("");
    setCheckedAt(null);
    setComparison(null);

    try {
      const result = await getRunIntegrity(
        run.run_id,
        isMockMode() ? mockScenario : undefined,
      );
      setIntegrity(result);
      setCheckedAt(new Date().toISOString());
      setIntegrityState(result.valid ? "valid" : "tampered");
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "The integrity check could not be completed.";
      setIntegrityError(message);
      setIntegrityState("error");
      setToast({
        message: `Integrity check failed: ${message}`,
        tone: "failure",
      });
    }
  }

  async function copyText(value: string, label: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setToast({ message: `${label} copied to clipboard.`, tone: "success" });
    } catch {
      setToast({
        message: `Clipboard access was blocked while copying ${label.toLowerCase()}.`,
        tone: "failure",
      });
    }
  }

  async function downloadExport(format: ExportFormat): Promise<void> {
    setExporting(format);
    try {
      const blob = await exportRun(run.run_id, format);
      if (blob.size === 0) throw new Error("The export was empty.");

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `bhed-${safeFileName(run.run_id)}.${format}`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      setToast({
        message: `${format.toUpperCase()} export downloaded.`,
        tone: "success",
      });
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "Could not download the export.";
      setToast({
        message: `${format.toUpperCase()} export failed: ${message}`,
        tone: "failure",
      });
    } finally {
      setExporting(null);
    }
  }

  async function replayThisRun(): Promise<void> {
    setReplaying(true);
    try {
      const replay = await replayRun(run.run_id);
      router.push(`/runs/${encodeURIComponent(replay.run_id)}`);
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Could not replay this run.";
      setToast({ message: `Replay failed: ${message}`, tone: "failure" });
      setReplaying(false);
    }
  }

  async function compareExportFile(file: File): Promise<void> {
    if (file.size > maxExportBytes) {
      setComparison({
        state: "error",
        fileName: file.name,
        message: "Choose a JSON export smaller than 10 MB.",
      });
      return;
    }
    if (!integrity?.head_hash) {
      setComparison({
        state: "error",
        fileName: file.name,
        message: "Run an Integrity Check first to load the server head hash.",
      });
      return;
    }

    setComparison({ state: "checking", fileName: file.name });
    try {
      const fileText = await file.text();
      const parsedExport: unknown = JSON.parse(fileText);
      const exportHeadHash = extractExportHeadHash(parsedExport);
      if (!exportHeadHash) {
        throw new Error(
          "No head_hash or entry_hash values were found in this JSON export.",
        );
      }

      const [fingerprint, matches] = await Promise.all([
        sha256Hex(await file.arrayBuffer()),
        headHashesMatch(exportHeadHash, integrity.head_hash),
      ]);
      setComparison({
        state: matches ? "match" : "mismatch",
        fileName: file.name,
        exportHeadHash,
        fingerprint,
        message: matches
          ? "Export head hash matches the server chain head."
          : "Export head hash does not match the server chain head.",
      });
    } catch (cause) {
      setComparison({
        state: "error",
        fileName: file.name,
        message:
          cause instanceof Error
            ? cause.message
            : "Could not read or compare this JSON export.",
      });
    }
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file) void compareExportFile(file);
  }

  const commands = makeReproductionCommands(run.run_id);
  const hasIntegrityResult =
    integrityState === "valid" || integrityState === "tampered";
  const modelLabels = run.config.models.map((modelId) => {
    const model = models.find((candidate) => candidate.model_id === modelId);
    return {
      modelId,
      label: model?.label ?? modelId,
      version: modelVersions[modelId] ?? "version unavailable",
    };
  });

  return (
    <div className="space-y-6">
      <Card className="space-y-6 p-5 sm:p-7">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
            Proof / 01
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
            Run configuration
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            The parameters and model builds used to produce this evaluation.
          </p>
        </div>

        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <ConfigValue label="Run ID" value={run.run_id} mono />
          <ConfigValue label="Domain" value={titleCase(run.config.domain)} />
          <ConfigValue
            label="Attack types"
            value={run.config.attack_types.map(titleCase).join(", ")}
          />
          <ConfigValue
            label="Batch size"
            value={String(run.config.batch_size)}
          />
          <ConfigValue label="Seed" value={String(run.config.seed)} mono />
          <ConfigValue
            label="Temperature"
            value={run.config.temperature.toFixed(2)}
            mono
          />
          <div className="sm:col-span-2 xl:col-span-1">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-muted">
              Created at (UTC)
            </dt>
            <dd className="mt-1 text-sm font-medium text-ink">
              <time dateTime={run.created_at}>
                {formatRunDate(run.created_at)}
              </time>
              <span className="mt-1 block break-all font-mono text-[11px] text-muted">
                {run.created_at}
              </span>
            </dd>
          </div>
        </dl>

        <div className="border-t border-line pt-5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Model versions
          </p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {modelLabels.map(({ modelId, label, version }) => (
              <li
                key={modelId}
                className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-line bg-elevated/60 px-3 py-3"
              >
                <span className="truncate text-sm font-semibold text-ink">
                  {label}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-muted">
                  {version}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Card>

      <Card className="space-y-6 p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
              Proof / 02
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
              Integrity check
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
              Verify the server’s append-only evaluation log and compare an
              exported file against its chain head.
            </p>
          </div>
          {isMockMode() && (
            <label className="grid gap-1.5 text-xs font-medium text-muted">
              Mock outcome
              <select
                value={mockScenario}
                onChange={(event) => {
                  setMockScenario(event.target.value as MockIntegrityScenario);
                  setIntegrityState("idle");
                  setIntegrity(null);
                  setIntegrityError("");
                  setCheckedAt(null);
                  setComparison(null);
                }}
                className="min-h-10 rounded-lg border border-line bg-elevated px-3 text-sm text-ink"
              >
                {mockScenarios.map((scenario) => (
                  <option key={scenario.value} value={scenario.value}>
                    {scenario.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="rounded-card border border-line bg-canvas/70 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                Server head hash
              </p>
              <p
                className="mt-3 break-all font-mono text-xs leading-6 text-ink sm:text-sm"
                aria-live="polite"
              >
                {integrity?.head_hash ??
                  "Run an integrity check to load the head hash"}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={!integrity?.head_hash}
              onClick={() =>
                integrity?.head_hash &&
                void copyText(integrity.head_hash, "Head hash")
              }
            >
              Copy hash
            </Button>
          </div>
          {integrity && (
            <p className="mt-2 text-xs text-muted">
              {integrity.entries} log entries
              {checkedAt
                ? ` · checked ${new Date(checkedAt).toLocaleString()}`
                : ""}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            onClick={() => void checkIntegrity()}
            disabled={integrityState === "checking"}
            aria-busy={integrityState === "checking"}
          >
            {integrityState === "checking" ? (
              <>
                <span
                  aria-hidden="true"
                  className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none"
                />
                Checking chain…
              </>
            ) : (
              "Run Integrity Check"
            )}
          </Button>
          <span className="text-xs text-muted">
            {isMockMode()
              ? "Choose a mock outcome to demo verified, tampered, and API-error states."
              : "Checks the server integrity endpoint for this run."}
          </span>
        </div>

        {integrityState === "checking" && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-brand/30 bg-brand/5 p-4 text-sm text-brand"
          >
            Verifying the recorded hash chain…
          </div>
        )}
        {hasIntegrityResult && integrity && (
          <div
            key={`${integrityState}-${checkedAt}`}
            role={integrityState === "valid" ? "status" : "alert"}
            className={`integrity-result-enter flex items-start gap-3 rounded-xl border p-4 ${
              integrityState === "valid"
                ? "border-verified/35 bg-verified/10 text-verified"
                : "border-failure/35 bg-failure/10 text-failure"
            }`}
          >
            <span
              aria-hidden="true"
              className="grid size-7 shrink-0 place-items-center rounded-full border border-current font-bold"
            >
              {integrityState === "valid" ? "✓" : "!"}
            </span>
            <div>
              <p className="font-semibold">
                {integrityState === "valid"
                  ? `Chain verified (${integrity.entries} entries)`
                  : `Tampered at entry #${entryNumber(integrity.broken_at)}`}
              </p>
              <p className="mt-1 text-xs leading-5 opacity-90">
                {integrityState === "valid"
                  ? "The server reports that every recorded link is intact."
                  : "The server found a broken hash-chain link. Do not treat this export as a verified proof."}
              </p>
            </div>
          </div>
        )}
        {integrityState === "error" && (
          <div
            key={`integrity-error-${checkedAt ?? integrityError}`}
            role="alert"
            className="integrity-result-enter rounded-xl border border-failure/35 bg-failure/10 p-4 text-sm text-failure"
          >
            Integrity check failed: {integrityError}
          </div>
        )}

        <section aria-labelledby="compare-export-heading" className="space-y-3">
          <div>
            <h3
              id="compare-export-heading"
              className="text-sm font-semibold text-ink"
            >
              Compare an exported JSON
            </h3>
            <p className="mt-1 text-xs leading-5 text-muted">
              Drop a BHED JSON export here. Its head hash is compared locally to
              the server value with Web Crypto SHA-256.
            </p>
          </div>
          <div
            onDragOver={(event) => event.preventDefault()}
            onDrop={handleDrop}
            className="rounded-card border border-dashed border-brand/50 bg-brand/5 p-5 text-center transition-colors focus-within:ring-2 focus-within:ring-brand hover:bg-brand/10 motion-reduce:transition-none sm:p-7"
          >
            <p className="text-sm font-medium text-ink">
              Drop a <code className="font-mono">.json</code> export to compare
            </p>
            <p className="mt-1 text-xs text-muted">
              Up to 10 MB · processed in this browser only
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              aria-label="Choose a BHED JSON export"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void compareExportFile(file);
                event.currentTarget.value = "";
              }}
            />
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              onClick={() => fileInputRef.current?.click()}
            >
              Choose JSON file
            </Button>
          </div>
          {comparison && (
            <div
              key={`${comparison.state}-${comparison.fileName}`}
              aria-live="polite"
              className={`integrity-result-enter rounded-xl border p-4 text-sm ${
                comparison.state === "match"
                  ? "border-verified/35 bg-verified/10 text-verified"
                  : comparison.state === "mismatch" ||
                      comparison.state === "error"
                    ? "border-failure/35 bg-failure/10 text-failure"
                    : "border-brand/30 bg-brand/5 text-brand"
              }`}
            >
              <p className="font-semibold">
                {comparison.state === "checking"
                  ? `Checking ${comparison.fileName}…`
                  : comparison.message}
              </p>
              {comparison.exportHeadHash && (
                <p className="mt-2 break-all font-mono text-xs">
                  Export head: {comparison.exportHeadHash}
                </p>
              )}
              {comparison.fingerprint && (
                <p className="mt-2 break-all font-mono text-[11px] opacity-80">
                  File SHA-256: {comparison.fingerprint}
                </p>
              )}
            </div>
          )}
        </section>
      </Card>

      <Card className="space-y-5 p-5 sm:p-7">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
            Proof / 03
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
            Download or replay
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            Export this run for offline review, or start a new live run with the
            same configuration and seed.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            disabled={exporting !== null}
            onClick={() => void downloadExport("json")}
            aria-busy={exporting === "json"}
          >
            {exporting === "json" ? "Preparing JSON…" : "Download JSON"}
          </Button>
          <Button
            variant="secondary"
            disabled={exporting !== null}
            onClick={() => void downloadExport("csv")}
            aria-busy={exporting === "csv"}
          >
            {exporting === "csv" ? "Preparing CSV…" : "Download CSV"}
          </Button>
          <Button
            onClick={() => void replayThisRun()}
            disabled={replaying}
            aria-busy={replaying}
          >
            {replaying ? "Starting replay…" : "Replay this run"}
          </Button>
        </div>
      </Card>

      <Card className="space-y-5 p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
              Proof / 04
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
              How to reproduce
            </h2>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void copyText(commands, "Reproduction commands")}
          >
            Copy commands
          </Button>
        </div>
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-card border border-line bg-canvas p-4 font-mono text-xs leading-6 text-ink sm:p-5">
          <code>{commands}</code>
        </pre>
        <p className="text-xs leading-5 text-muted">
          Start the backend and frontend command blocks in separate terminals
          from the repository root. Download this run’s JSON export, then pass
          its local path to the offline verifier command.
        </p>
      </Card>

      {toast && (
        <Toast
          message={toast.message}
          tone={toast.tone}
          onDismiss={dismissToast}
        />
      )}
    </div>
  );
}

function ConfigValue({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-line/70 bg-canvas/40 p-3.5">
      <dt className="text-[11px] font-medium uppercase tracking-wider text-muted">
        {label}
      </dt>
      <dd
        className={`mt-1 break-words text-sm font-semibold text-ink ${mono ? "font-mono" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}

function entryNumber(brokenAt: string | null): string {
  if (!brokenAt) return "unknown";
  return brokenAt.match(/\d+/u)?.[0] ?? brokenAt;
}

function safeFileName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/gu, "_");
}

function makeReproductionCommands(runId: string): string {
  return [
    "# Terminal 1 — from the repository root",
    "cd backend",
    '$env:MOCK_LLM = "true"',
    "python -m uvicorn app.main:app --reload",
    "",
    "# Terminal 2 — from the repository root",
    "cd frontend",
    '$env:NEXT_PUBLIC_USE_MOCK = "true"',
    "npm run dev",
    "",
    "# Verify the downloaded JSON export — from the repository root",
    `python backend/scripts/verify_log.py "<path-to-bhed-${safeFileName(runId)}.json>"`,
  ].join("\n");
}
