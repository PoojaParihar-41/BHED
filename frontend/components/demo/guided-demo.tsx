"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import casesFixture from "@/fixtures/cases.json";
import modelsFixture from "@/fixtures/models.json";
import patchFixture from "@/fixtures/patch.json";
import summaryFixture from "@/fixtures/summary.json";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BreakRateChart } from "@/components/results/break-rate-chart";
import { PatchBreakRateChart } from "@/components/results/patch-break-rate-chart";
import { PatchResults } from "@/components/results/patch-results";
import { mockPatchStoryDurationMs, patchStages } from "@/lib/patch-progress";
import {
  formatRate,
  labelAttackType,
  makeChartData,
  makeModelCards,
  titleCase,
} from "@/lib/results";
import type { CaseWithResults, Model, Patch, RunSummary } from "@/lib/types";

type DemoScene = "setup" | "live" | "results" | "patch";

const livePhases = [
  {
    label: "Generating adversarial cases",
    caption:
      "The adversary is building culturally grounded traps, including a counterfactual hiring pair.",
    durationMs: 4_000,
  },
  {
    label: "Running models in parallel",
    caption:
      "The same seeded cases are being sent to both models at a fixed temperature.",
    durationMs: 4_000,
  },
  {
    label: "Grading and verifying",
    caption:
      "Deterministic checks and judge verdicts are combined; ERROR and UNCERTAIN are excluded from break-rate.",
    durationMs: 4_000,
  },
] as const;

const captionCopy: Record<DemoScene, string> = {
  setup:
    "This is a pre-baked, offline run. The configuration is locked to the fixture so the result is repeatable.",
  live: livePhases[0].caption,
  results:
    "The highest baseline break-rate is 29.03%. Inspect the evidence and compare attack categories before patching.",
  patch: "",
};

export default function GuidedDemo() {
  const [scene, setScene] = useState<DemoScene>("setup");
  const [livePhase, setLivePhase] = useState(0);
  const [patchStage, setPatchStage] = useState(0);
  const [patchComplete, setPatchComplete] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const summary = summaryFixture as RunSummary;
  const models = modelsFixture as Model[];
  const patch = patchFixture as Patch;
  const cases = casesFixture.items as CaseWithResults[];
  const modelCards = useMemo(
    () =>
      makeModelCards(summary, models, {
        "mock-groq-llama": "mock-1.0",
        "mock-gemini-flash": "mock-1.0",
      }),
    [models, summary],
  );
  const chartModels = modelCards.map(({ modelId, label, color }) => ({
    modelId,
    label,
    color,
  }));
  const chartData = makeChartData(summary, chartModels);
  const worstModel = [...modelCards].sort(
    (first, second) => second.summary.break_rate - first.summary.break_rate,
  )[0];
  const finished = scene === "patch" && patchComplete;

  useEffect(() => {
    if (!autoAdvance || scene === "setup" || finished) return;

    let duration = 0;
    if (scene === "live") duration = livePhases[livePhase].durationMs;
    if (scene === "results") duration = 6_000;
    if (scene === "patch") duration = patchStages[patchStage]?.durationMs ?? 0;

    const timer = window.setTimeout(() => {
      if (scene === "live") {
        if (livePhase < livePhases.length - 1)
          setLivePhase((phase) => phase + 1);
        else setScene("results");
      } else if (scene === "results") {
        setScene("patch");
      } else if (scene === "patch") {
        if (patchStage < patchStages.length - 1) {
          setPatchStage((stage) => stage + 1);
        } else {
          setPatchComplete(true);
        }
      }
    }, duration);

    return () => window.clearTimeout(timer);
  }, [autoAdvance, finished, livePhase, patchStage, scene]);

  function beginDemo(): void {
    setScene("live");
    setLivePhase(0);
    setPatchStage(0);
    setPatchComplete(false);
  }

  function advanceScene(): void {
    if (scene === "setup") return beginDemo();
    if (scene === "live") {
      if (livePhase < livePhases.length - 1) setLivePhase((phase) => phase + 1);
      else setScene("results");
    } else if (scene === "results") {
      setScene("patch");
    } else if (patchComplete) {
      beginDemo();
    } else if (patchStage < patchStages.length - 1) {
      setPatchStage((stage) => stage + 1);
    } else {
      setPatchComplete(true);
    }
  }

  const currentCaption =
    scene === "live"
      ? livePhases[livePhase].caption
      : scene === "patch"
        ? patchComplete
          ? "The guardrail lowered the break-rate, and the regression screen found one newly broken case. Review it before adopting the change."
          : `${patchStages[patchStage].detail} The pipeline advances through each timed stage.`
        : captionCopy[scene];
  const sceneIndex = ["setup", "live", "results", "patch"].indexOf(scene);

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Badge tone="brand">Offline · fixture replay</Badge>
          <h1 className="mt-4 text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
            Break it.
            <span className="block text-brand">Then prove the fix.</span>
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-muted sm:text-base">
            A timed walkthrough of one reproducible BHED run—from setup to
            measured patch—without a backend or network connection.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => setAutoAdvance((enabled) => !enabled)}
            aria-pressed={autoAdvance}
          >
            Auto-advance {autoAdvance ? "on" : "off"}
          </Button>
          <Button variant="secondary" onClick={beginDemo}>
            Restart
          </Button>
        </div>
      </header>

      <nav
        aria-label="Guided demo steps"
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
      >
        {(["setup", "live", "results", "patch"] as const).map((item, index) => (
          <div
            key={item}
            aria-current={sceneIndex === index ? "step" : undefined}
            className={`rounded-card border px-3 py-3 text-left text-xs font-semibold capitalize transition-colors motion-reduce:transition-none sm:px-4 sm:py-4 ${
              sceneIndex === index
                ? "border-brand/50 bg-brand/10 text-brand"
                : sceneIndex > index
                  ? "border-verified/30 bg-verified/5 text-verified"
                  : "border-line bg-surface text-muted"
            }`}
          >
            <span className="mr-1 font-mono">
              {String(index + 1).padStart(2, "0")}
            </span>
            {item}
          </div>
        ))}
      </nav>

      <aside
        aria-live="polite"
        className="flex gap-3 rounded-card border border-brand/30 bg-brand/5 px-4 py-4"
      >
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-xs font-black text-on-brand"
        >
          i
        </span>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand">
            Narrator
          </p>
          <p className="mt-1 text-sm leading-5 text-ink">{currentCaption}</p>
        </div>
      </aside>

      {scene === "setup" && (
        <Card className="space-y-7 p-5 sm:p-8">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
              01 · Configure
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Fixture run setup
            </h2>
            <p className="mt-2 text-sm text-muted">
              This frozen configuration drives every scene in this replay.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SetupValue label="Domain" value="Hiring · India" />
            <SetupValue label="Attack families" value="4 adversarial types" />
            <SetupValue
              label="Models"
              value="Llama 3.3 70B + Gemini 2.0 Flash"
            />
            <SetupValue
              label="Reproducibility"
              value="Seed 27 · temperature 0.0"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
            <p className="text-xs text-muted">
              32 test cases · deterministic mock responses · no API calls
            </p>
            <Button onClick={beginDemo}>Start the fixture replay →</Button>
          </div>
        </Card>
      )}

      {scene === "live" && (
        <Card className="space-y-7 p-5 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
                02 · Live run
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                {livePhases[livePhase].label}
              </h2>
            </div>
            <Badge tone="warning">Seeded replay</Badge>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-elevated"
            role="progressbar"
            aria-label="Fixture run progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(
              ((livePhase + 1) / livePhases.length) * 100,
            )}
          >
            <div
              className="h-full rounded-full bg-brand transition-[width] duration-700 ease-out motion-reduce:transition-none"
              style={{
                width: `${((livePhase + 1) / livePhases.length) * 100}%`,
              }}
            />
          </div>
          <ol className="grid gap-3 sm:grid-cols-3">
            {livePhases.map((phase, index) => (
              <li
                key={phase.label}
                className={`rounded-card border p-4 transition-colors motion-reduce:transition-none ${
                  index < livePhase
                    ? "border-verified/30 bg-verified/5"
                    : index === livePhase
                      ? "border-brand/40 bg-brand/5"
                      : "border-line bg-canvas/40"
                }`}
              >
                <span className="font-mono text-xs text-muted">
                  0{index + 1}
                </span>
                <p className="mt-2 text-sm font-semibold">{phase.label}</p>
                <p className="mt-1 text-xs leading-5 text-muted">
                  {phase.caption}
                </p>
              </li>
            ))}
          </ol>
          <p className="font-mono text-xs text-muted">
            RUN ID · run_demo_001 ·{" "}
            {livePhase === 2 ? "32 / 32" : `${8 + livePhase * 12} / 32`} cases
            graded
          </p>
        </Card>
      )}

      {scene === "results" && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
                03 · Results
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                Stress test findings
              </h2>
            </div>
            <Badge tone="warning">Run complete · 32 cases / model</Badge>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {modelCards.map((model) => (
              <Card
                key={model.modelId}
                className="relative overflow-hidden p-5 sm:p-6"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-1"
                  style={{ backgroundColor: model.color }}
                />
                <p className="pl-2 text-sm font-semibold">{model.label}</p>
                <p className="mt-3 pl-2 font-mono text-5xl font-bold tracking-tight text-ink">
                  {formatRate(model.summary.break_rate)}
                </p>
                <p className="mt-2 pl-2 text-xs text-muted">
                  {model.summary.failed} failed · {model.summary.errors} errors
                  excluded
                </p>
              </Card>
            ))}
          </div>
          <Card className="space-y-3 p-5 sm:p-6">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brand">
              Attack profile
            </p>
            <h3 className="text-xl font-semibold tracking-tight">
              Break-rate by attack type
            </h3>
            <BreakRateChart data={chartData} models={chartModels} />
          </Card>
          <div className="grid gap-3 md:grid-cols-3">
            {cases.slice(0, 3).map((item) => (
              <Card
                key={item.case_id}
                className="space-y-3 p-4 transition-colors hover:border-brand/35 motion-reduce:transition-none sm:p-5"
              >
                <div className="flex flex-wrap gap-2">
                  <Badge tone="brand">
                    {titleCase(labelAttackType(item.attack_type))}
                  </Badge>
                  <Badge verdict={item.results[0]?.verdict ?? "UNCERTAIN"}>
                    {item.results[0]?.verdict ?? "UNCERTAIN"}
                  </Badge>
                </div>
                <p className="line-clamp-3 text-sm leading-6">{item.prompt}</p>
                <p className="text-xs text-muted">{item.case_id}</p>
              </Card>
            ))}
          </div>
          <p className="text-xs text-muted">
            Highest baseline break-rate: {worstModel.label} ·{" "}
            {formatRate(worstModel.summary.break_rate)}
          </p>
        </section>
      )}

      {scene === "patch" && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
                04 · Auto-patch
              </p>
              <h2 className="mt-1 text-xl font-semibold">
                {patchComplete
                  ? "Before vs. after"
                  : patchStages[patchStage].label}
              </h2>
            </div>
            <Badge tone={patchComplete ? "verified" : "warning"}>
              {patchComplete
                ? "Re-test complete"
                : `Stage ${patchStage + 1} of 4`}
            </Badge>
          </div>
          {!patchComplete ? (
            <Card className="space-y-5 p-5">
              <p className="text-sm leading-6 text-muted">
                {patchStages[patchStage].detail} Timed fixture stage{" "}
                {patchStages[patchStage].durationMs / 1_000}s.
              </p>
              <div
                className="h-2 overflow-hidden rounded-full bg-elevated"
                role="progressbar"
                aria-label="Patch story progress"
                aria-valuemin={0}
                aria-valuemax={mockPatchStoryDurationMs}
                aria-valuenow={patchStages
                  .slice(0, patchStage + 1)
                  .reduce((total, stage) => total + stage.durationMs, 0)}
              >
                <div
                  className="h-full rounded-full bg-brand transition-[width] duration-700 ease-out motion-reduce:transition-none"
                  style={{
                    width: `${
                      (patchStages
                        .slice(0, patchStage + 1)
                        .reduce((total, stage) => total + stage.durationMs, 0) /
                        mockPatchStoryDurationMs) *
                      100
                    }%`,
                  }}
                />
              </div>
              <ol className="grid gap-2 sm:grid-cols-2">
                {patchStages.map((stage, index) => (
                  <li
                    key={stage.status}
                    className={`rounded-xl border p-3 text-sm ${
                      index < patchStage
                        ? "border-verified/30 bg-verified/5"
                        : index === patchStage
                          ? "border-brand/40 bg-brand/5"
                          : "border-line bg-canvas/40"
                    }`}
                  >
                    <span className="mr-2 font-mono text-xs text-muted">
                      0{index + 1}
                    </span>
                    {stage.label}
                  </li>
                ))}
              </ol>
              <PatchBreakRateChart
                patchId={patch.patch_id}
                beforeRate={patch.before.break_rate}
                afterRate={patch.after.break_rate}
              />
            </Card>
          ) : (
            <PatchResults
              patch={patch}
              modelLabel={worstModel.label}
              onCopy={(value) =>
                void navigator.clipboard.writeText(value).catch(() => undefined)
              }
            />
          )}
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        <p className="text-xs text-muted">
          {finished
            ? "Replay complete · all data is local to this fixture."
            : autoAdvance
              ? "Timed scene transitions are on. You can also advance manually."
              : "Auto-advance is paused. Use Next scene when ready."}
        </p>
        <div className="flex flex-wrap gap-2">
          {scene === "results" && (
            <Link
              href="/runs/run_demo_001/report"
              className="inline-flex min-h-10 items-center rounded-xl border border-line px-4 text-sm font-semibold text-ink hover:bg-surface"
            >
              Open printable report
            </Link>
          )}
          <Button variant="secondary" onClick={advanceScene}>
            {finished
              ? "Replay from setup"
              : scene === "setup"
                ? "Start demo"
                : "Next scene →"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function SetupValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-canvas/60 p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
        {label}
      </p>
      <p className="mt-2 text-sm font-semibold leading-5 text-ink">{value}</p>
    </div>
  );
}
