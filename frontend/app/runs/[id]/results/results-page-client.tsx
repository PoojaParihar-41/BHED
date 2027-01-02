"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { CasesTab, CasesTabFallback } from "@/components/results/cases-tab";
import { ResultsOverview } from "@/components/results/overview";
import { AutoPatchPanel } from "@/components/results/auto-patch-panel";
import { MockDataBanner } from "@/components/results/mock-data-banner";
import { ReproducibilityPanel } from "@/components/results/reproducibility-panel";
import {
  NotFinishedState,
  ResultsErrorState,
  ResultsLoadingState,
  TabScaffold,
} from "@/components/results/states";
import { Card } from "@/components/ui/card";
import { useMockData } from "@/hooks/use-mock-data";
import { getRun, getRunCases, getRunSummary, listModels } from "@/lib/api";
import {
  formatRunDate,
  makeModelCards,
  titleCase,
  type ModelResultCard,
} from "@/lib/results";
import type { Model, RunDetail, RunSummary } from "@/lib/types";

type ResultsTab = "overview" | "cases" | "reproducibility" | "auto-patch";

interface ResultsData {
  run: RunDetail;
  summary: RunSummary;
  models: Model[];
  modelVersions: Record<string, string>;
}

const tabs: Array<{
  id: ResultsTab;
  label: string;
  description: string;
}> = [
  {
    id: "overview",
    label: "Overview",
    description:
      "Compare model performance and identify the largest failure patterns.",
  },
  {
    id: "cases",
    label: "Cases",
    description:
      "Inspect the prompts, model responses, and evidence behind each verdict.",
  },
  {
    id: "reproducibility",
    label: "Reproducibility",
    description:
      "Review the run configuration and verify its hash-chained evaluation log.",
  },
  {
    id: "auto-patch",
    label: "Auto-Patch",
    description:
      "Generate guardrails and compare the patched model against this baseline.",
  },
];

export default function RunResultsPageClient({
  id,
  initialTab,
}: {
  id: string;
  initialTab?: string;
}) {
  const selectedTab =
    tabs.find((tab) => tab.id === initialTab)?.id ?? "overview";
  return (
    <RunResultsContent
      key={`${id}:${selectedTab}`}
      id={id}
      initialTab={selectedTab}
    />
  );
}

function RunResultsContent({
  id,
  initialTab,
}: {
  id: string;
  initialTab: ResultsTab;
}) {
  const [data, setData] = useState<ResultsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<ResultsTab>(initialTab);
  const isMock = useMockData(data?.run);

  useEffect(() => {
    let active = true;

    Promise.all([
      getRun(id),
      getRunSummary(id),
      listModels(),
      getRunCases(id, { page: 1, page_size: 1 }),
    ])
      .then(([run, summary, models, cases]) => {
        if (!active) return;

        const modelVersions: Record<string, string> = {};
        for (const item of cases.items) {
          for (const result of item.results) {
            modelVersions[result.model_id] ??= result.model_version;
          }
        }
        setData({ run, summary, models, modelVersions });
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load this run’s results.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  if (loading)
    return (
      <div className="space-y-8">
        <MockDataBanner isMock={isMock} />
        <ResultsLoadingState />
      </div>
    );
  if (error)
    return (
      <div className="space-y-8">
        <MockDataBanner isMock={isMock} />
        <ResultsErrorState message={error} />
      </div>
    );
  if (!data) {
    return (
      <div className="space-y-8">
        <MockDataBanner isMock={isMock} />
        <ResultsErrorState message="No result data was returned for this run." />
      </div>
    );
  }
  if (data.run.status === "failed") {
    return (
      <div className="space-y-8">
        <MockDataBanner isMock={isMock} />
        <ResultsErrorState
          message={
            data.run.error ??
            "This evaluation run failed before results were ready."
          }
        />
      </div>
    );
  }
  if (data.run.status !== "done") {
    return (
      <div className="space-y-8">
        <MockDataBanner isMock={isMock} />
        <NotFinishedState run={data.run} />
      </div>
    );
  }

  const modelCards = makeModelCards(
    data.summary,
    data.models,
    data.modelVersions,
  );
  if (modelCards.length === 0) {
    return (
      <div className="space-y-8">
        <MockDataBanner isMock={isMock} />
        <ResultsErrorState message="This completed run does not include any model summary data." />
      </div>
    );
  }

  const selectedTab = tabs.find((tab) => tab.id === activeTab) ?? tabs[0];
  return (
    <div className="space-y-8">
      <MockDataBanner isMock={isMock} />
      <ResultsHeader run={data.run} modelCards={modelCards} />

      <nav
        role="tablist"
        aria-label="Run result sections"
        className="flex gap-2 overflow-x-auto border-b border-line"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`results-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls="results-tab-panel"
            onClick={() => setActiveTab(tab.id)}
            className={`-mb-px shrink-0 border-b-2 px-4 py-3 text-sm font-semibold transition motion-reduce:transition-none ${
              activeTab === tab.id
                ? "border-brand text-brand"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <section
        id="results-tab-panel"
        role="tabpanel"
        aria-labelledby={`results-tab-${activeTab}`}
        tabIndex={0}
      >
        {activeTab === "overview" ? (
          <ResultsOverview
            run={data.run}
            summary={data.summary}
            modelCards={modelCards}
            models={data.models}
            isMock={isMock}
            onShowCases={() => setActiveTab("cases")}
          />
        ) : activeTab === "cases" ? (
          <Suspense fallback={<CasesTabFallback />}>
            <CasesTab runId={id} models={data.models} />
          </Suspense>
        ) : activeTab === "reproducibility" ? (
          <ReproducibilityPanel
            run={data.run}
            models={data.models}
            modelVersions={data.modelVersions}
          />
        ) : activeTab === "auto-patch" ? (
          <AutoPatchPanel runId={id} modelCards={modelCards} />
        ) : (
          <TabScaffold
            label={selectedTab.label}
            description={selectedTab.description}
          />
        )}
      </section>
    </div>
  );
}

function ResultsHeader({
  run,
  modelCards,
}: {
  run: RunDetail;
  modelCards: ModelResultCard[];
}) {
  return (
    <header className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand">
              BHED / Evaluation readout
            </p>
            <span className="rounded-full border border-verified/25 bg-verified/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-verified">
              complete
            </span>
          </div>
          <h1 className="mt-3 max-w-3xl text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
            Failure is a signal.
            <span className="block text-brand">Here’s what we found.</span>
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-muted sm:text-base">
            A reproducible stress test of model behavior across adversarial
            Indian-context scenarios.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 sm:pt-1">
          <Link
            href={`/runs/${encodeURIComponent(run.run_id)}/report`}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-4 text-sm font-semibold text-on-brand transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas motion-reduce:transition-none"
          >
            Report / PDF
          </Link>
          <Link
            href={`/runs/${encodeURIComponent(run.run_id)}`}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink transition hover:border-brand/40 hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand motion-reduce:transition-none"
          >
            Run status
          </Link>
        </div>
      </div>

      <Card className="grid gap-x-8 gap-y-5 p-5 sm:grid-cols-2 sm:p-6 xl:grid-cols-4">
        <MetadataItem label="Run ID" value={run.run_id} mono />
        <MetadataItem
          label="Domain · created"
          value={`${titleCase(run.config.domain)} · ${formatRunDate(run.created_at)}`}
        />
        <MetadataItem
          label="Seed · temperature"
          value={`${run.config.seed} · ${run.config.temperature.toFixed(1)}`}
        />
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
            Model versions
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {modelCards.map((model) => (
              <span
                key={model.modelId}
                className="max-w-full truncate rounded-lg border border-line bg-elevated px-2.5 py-1.5 text-xs text-ink"
                title={`${model.label} · ${model.version}`}
              >
                {model.label}{" "}
                <span className="font-mono text-muted">{model.version}</span>
              </span>
            ))}
          </div>
        </div>
      </Card>
    </header>
  );
}

function MetadataItem({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
        {label}
      </p>
      <p
        className={`mt-2 truncate text-sm font-semibold text-ink ${mono ? "font-mono" : ""}`}
        title={value}
      >
        {value}
      </p>
    </div>
  );
}
