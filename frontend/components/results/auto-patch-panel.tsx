"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Toast } from "@/components/ui/toast";
import { PatchResults } from "@/components/results/patch-results";
import { createPatch, getPatch } from "@/lib/api";
import {
  isPatchTerminal,
  patchStageIndex,
  patchStages,
} from "@/lib/patch-progress";
import type { ModelResultCard } from "@/lib/results";
import type { Patch } from "@/lib/types";

interface AutoPatchPanelProps {
  runId: string;
  modelCards: ModelResultCard[];
}

type ToastState = {
  message: string;
  tone: "failure" | "success";
} | null;

export function AutoPatchPanel({ runId, modelCards }: AutoPatchPanelProps) {
  const defaultModelId = useMemo(
    () =>
      [...modelCards].sort(
        (first, second) => second.summary.break_rate - first.summary.break_rate,
      )[0]?.modelId ?? "",
    [modelCards],
  );
  const [selectedModelId, setSelectedModelId] = useState(defaultModelId);
  const [patchId, setPatchId] = useState<string | null>(null);
  const [patch, setPatch] = useState<Patch | null>(null);
  const [starting, setStarting] = useState(false);
  const [createError, setCreateError] = useState("");
  const [pollError, setPollError] = useState("");
  const [toast, setToast] = useState<ToastState>(null);

  const activePatch = Boolean(
    starting || (patchId && (!patch || !isPatchTerminal(patch.status))),
  );
  const currentStage = patch ? patchStageIndex(patch.status) : 0;
  const worstModel = modelCards.find(
    (model) => model.modelId === defaultModelId,
  );
  const selectedModel =
    modelCards.find((model) => model.modelId === selectedModelId) ??
    modelCards[0];
  const sortedModels = [...modelCards].sort(
    (first, second) => second.summary.break_rate - first.summary.break_rate,
  );

  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!patchId) return;
    const activePatchId = patchId;
    let active = true;
    let timer: number | undefined;

    async function pollPatch(): Promise<void> {
      try {
        const result = await getPatch(activePatchId);
        if (!active) return;
        setPatch(result);
        setPollError("");
        if (!isPatchTerminal(result.status)) {
          timer = window.setTimeout(() => void pollPatch(), 650);
        }
      } catch (cause) {
        if (!active) return;
        setPollError(
          cause instanceof Error
            ? cause.message
            : "Patch status could not be refreshed.",
        );
        timer = window.setTimeout(() => void pollPatch(), 1_500);
      }
    }

    void pollPatch();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [patchId]);

  async function startPatch(): Promise<void> {
    if (!selectedModelId || activePatch) return;
    setStarting(true);
    setCreateError("");
    setPollError("");
    setPatch(null);
    setPatchId(null);

    try {
      const created = await createPatch(runId, selectedModelId);
      setPatchId(created.patch_id);
    } catch (cause) {
      setCreateError(
        cause instanceof Error
          ? cause.message
          : "Could not start the auto-patch run.",
      );
    } finally {
      setStarting(false);
    }
  }

  async function copyValue(value: string, label: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setToast({ message: `${label} copied.`, tone: "success" });
    } catch {
      setToast({
        message: `Clipboard access was blocked while copying ${label.toLowerCase()}.`,
        tone: "failure",
      });
    }
  }

  const patchComplete =
    patch !== null && (patch.status === "done" || patch.status === "completed");
  const patchFailed =
    patch !== null && (patch.status === "failed" || patch.status === "error");
  const storyVisible = starting || patchId !== null;
  const stagePosition =
    currentStage >= 0
      ? `${Math.min(currentStage + 1, patchStages.length)} of ${patchStages.length}`
      : "waiting for backend stage";

  return (
    <div className="space-y-6">
      <Card className="space-y-6 p-5 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
              Guardrail lab / 01
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
              Auto-Patch &amp; Re-Test
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
              Generate a targeted guardrail for one model, re-run the failed
              cases, then inspect the measured improvement and any regressions.
            </p>
          </div>
          <Badge tone="warning">
            Highest baseline break-rate:{" "}
            {worstModel?.label ?? "model unavailable"}
          </Badge>
        </div>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <label className="grid gap-1.5 text-xs font-medium text-muted">
            Model to patch
            <select
              value={selectedModelId}
              onChange={(event) =>
                setSelectedModelId(event.currentTarget.value)
              }
              disabled={activePatch}
              className="min-h-11 rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:opacity-60"
            >
              {sortedModels.map((model) => (
                <option key={model.modelId} value={model.modelId}>
                  {model.label} · {model.summary.break_rate.toFixed(1)}% break
                  rate
                </option>
              ))}
            </select>
          </label>
          <Button
            onClick={() => void startPatch()}
            disabled={!selectedModelId || activePatch}
            aria-busy={starting || activePatch}
          >
            {starting || activePatch ? (
              <>
                <span
                  aria-hidden="true"
                  className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none"
                />
                Patch run in progress…
              </>
            ) : (
              "Auto-Patch & Re-Test"
            )}
          </Button>
        </div>

        {selectedModel && (
          <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-4 text-xs text-muted">
            <span>
              Selected model:{" "}
              <strong className="font-semibold text-ink">
                {selectedModel.label}
              </strong>
            </span>
            <span>
              Baseline break-rate:{" "}
              <strong className="font-mono text-ink">
                {selectedModel.summary.break_rate.toFixed(1)}%
              </strong>
            </span>
            <span>
              {selectedModel.summary.failed} failures across{" "}
              {selectedModel.summary.tests - selectedModel.summary.errors}{" "}
              eligible tests
            </span>
          </div>
        )}
      </Card>

      {createError && (
        <div
          role="alert"
          className="rounded-xl border border-failure/35 bg-failure/10 p-4 text-sm text-failure"
        >
          Could not start patch: {createError}
        </div>
      )}

      {storyVisible && (
        <Card
          className="space-y-6 p-5 sm:p-7"
          aria-busy={activePatch}
          aria-labelledby="patch-progress-heading"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
                Guardrail lab / 02
              </p>
              <h3
                id="patch-progress-heading"
                className="mt-1 text-lg font-semibold text-ink"
              >
                {patchComplete
                  ? "Re-test complete"
                  : patchFailed
                    ? "Patch run stopped"
                    : "Building and measuring the guardrail"}
              </h3>
              {patchId && (
                <p className="mt-1 font-mono text-[11px] text-muted">
                  Patch {patchId}
                </p>
              )}
            </div>
            <Badge
              tone={
                patchComplete ? "verified" : patchFailed ? "failure" : "brand"
              }
            >
              {starting ? "starting" : (patch?.status ?? "queued")}
            </Badge>
          </div>

          {!patchFailed && (
            <>
              <div className="flex items-center justify-between text-xs text-muted">
                <span>
                  {currentStage >= 0 && currentStage < patchStages.length
                    ? patchStages[currentStage].detail
                    : patchComplete
                      ? "Guardrail evaluated against the selected model."
                      : "Waiting for the backend to report its current stage."}
                </span>
                <span className="shrink-0 font-mono tabular-nums">
                  Step {patchComplete ? patchStages.length : stagePosition}
                </span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-elevated"
                role="progressbar"
                aria-label="Auto-patch progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={
                  patchComplete
                    ? 100
                    : currentStage < 0
                      ? undefined
                      : Math.round((currentStage / patchStages.length) * 100)
                }
              >
                <div
                  className={`h-full rounded-full bg-brand transition-[width] duration-700 motion-reduce:transition-none ${
                    currentStage < 0 && !patchComplete
                      ? "w-1/3 animate-pulse motion-reduce:animate-none"
                      : ""
                  }`}
                  style={
                    currentStage < 0 && !patchComplete
                      ? undefined
                      : {
                          width: `${patchComplete ? 100 : Math.max(6, (currentStage / patchStages.length) * 100)}%`,
                        }
                  }
                />
              </div>
              <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {patchStages.map((stage, index) => {
                  const completed = patchComplete || index < currentStage;
                  const current =
                    !patchComplete && !patchFailed && index === currentStage;
                  return (
                    <li
                      key={stage.status}
                      aria-current={current ? "step" : undefined}
                      className={`flex items-start gap-3 rounded-xl border p-3 transition-colors ${
                        completed
                          ? "border-verified/30 bg-verified/5"
                          : current
                            ? "border-brand/40 bg-brand/5"
                            : "border-line bg-canvas/40"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`grid size-6 shrink-0 place-items-center rounded-full border text-xs font-bold ${
                          completed
                            ? "border-verified bg-verified text-on-brand"
                            : current
                              ? "animate-pulse border-brand text-brand motion-reduce:animate-none"
                              : "border-line text-muted"
                        }`}
                      >
                        {completed ? "✓" : index + 1}
                      </span>
                      <span>
                        <span
                          className={`block text-xs font-semibold ${
                            current || completed ? "text-ink" : "text-muted"
                          }`}
                        >
                          {stage.label}
                        </span>
                        <span className="mt-1 block text-[11px] leading-4 text-muted">
                          {stage.detail}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </>
          )}

          {patchFailed && (
            <div
              role="alert"
              className="rounded-xl border border-failure/35 bg-failure/10 p-4 text-sm text-failure"
            >
              The patch pipeline reported status “{patch.status}”. You can
              review the API response or start another attempt.
            </div>
          )}
          {pollError && (
            <p role="status" className="text-xs text-warning">
              Status refresh failed: {pollError} Retrying automatically…
            </p>
          )}
        </Card>
      )}

      {patchComplete && patch && (
        <PatchResults
          patch={patch}
          modelLabel={selectedModel?.label ?? patch.model_id}
          onCopy={(value, label) => void copyValue(value, label)}
        />
      )}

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
