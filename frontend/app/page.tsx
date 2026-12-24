"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useLanguage } from "@/components/i18n/language-provider";
import type { TranslationKey } from "@/lib/i18n";

const pipeline = [
  {
    number: "01",
    nameKey: "pipelineAdversary",
    descriptionKey: "pipelineAdversaryDesc",
    icon: "⌁",
  },
  {
    number: "02",
    nameKey: "pipelineArena",
    descriptionKey: "pipelineArenaDesc",
    icon: "◈",
  },
  {
    number: "03",
    nameKey: "pipelineVerifier",
    descriptionKey: "pipelineVerifierDesc",
    icon: "✓",
  },
  {
    number: "04",
    nameKey: "pipelinePatcher",
    descriptionKey: "pipelinePatcherDesc",
    icon: "↗",
  },
] satisfies {
  number: string;
  nameKey: TranslationKey;
  descriptionKey: TranslationKey;
  icon: string;
}[];

export default function HomePage() {
  const { t } = useLanguage();

  return (
    <div className="space-y-16 sm:space-y-20">
      <section className="relative overflow-hidden rounded-[2rem] border border-line bg-surface/80 px-6 py-12 shadow-glow sm:px-12 sm:py-16 lg:px-16">
        <div className="pointer-events-none absolute -right-20 -top-28 size-96 rounded-full bg-brand/10 blur-3xl" />
        <div className="relative max-w-3xl space-y-6">
          <Badge tone="brand">{t("homeEyebrow")}</Badge>
          <h1 className="text-4xl font-semibold leading-[1.08] tracking-tight text-ink sm:text-6xl">
            {t("homeHeadlineA")}
            <br />
            <span className="text-brand">{t("homeHeadlineB")}</span>
          </h1>
          <p className="max-w-2xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
            {t("homeDescription")}
          </p>
          <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center">
            <Link
              href="/run-lab"
              className="inline-flex min-h-12 items-center justify-center gap-3 rounded-xl bg-brand px-5 text-sm font-bold text-on-brand transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
            >
              {t("homeStart")}
              <span aria-hidden="true" className="text-lg">
                →
              </span>
            </Link>
            <Link
              href="/guided-demo"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-canvas/70 px-5 text-sm font-semibold text-ink transition hover:border-brand/50 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              Play Guided Demo
              <span aria-hidden="true">▶</span>
            </Link>
            <span className="text-xs text-muted">{t("homeSubline")}</span>
          </div>
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-8 right-12 hidden size-40 rotate-12 rounded-[2rem] border border-brand/20 bg-brand/5 lg:grid lg:place-items-center"
        >
          <span className="grid size-24 place-items-center rounded-3xl border border-brand/30 bg-canvas text-5xl text-brand shadow-glow">
            ⌘
          </span>
        </div>
      </section>

      <section className="space-y-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
              {t("pipelineEyebrow")}
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              {t("pipelineTitle")}
            </h2>
          </div>
          <p className="max-w-md text-sm leading-6 text-muted">
            {t("pipelineDescription")}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {pipeline.map((step, index) => (
            <div key={step.nameKey} className="relative">
              <Card className="h-full min-h-48 p-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-brand">
                    {step.number}
                  </span>
                  <span
                    aria-hidden="true"
                    className="grid size-10 place-items-center rounded-xl bg-brand-soft text-xl text-brand"
                  >
                    {step.icon}
                  </span>
                </div>
                <h3 className="mt-5 text-base font-semibold">
                  {t(step.nameKey)}
                </h3>
                <p className="mt-2 text-sm leading-6 text-muted">
                  {t(step.descriptionKey)}
                </p>
              </Card>
              {index < pipeline.length - 1 && (
                <span
                  aria-hidden="true"
                  className="absolute -right-3 top-1/2 z-10 hidden -translate-y-1/2 text-xl text-brand/70 xl:block"
                >
                  →
                </span>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col items-start justify-between gap-5 rounded-2xl border border-line bg-elevated/60 p-6 sm:flex-row sm:items-center sm:p-8">
        <div>
          <p className="text-lg font-semibold">{t("homeBottomTitle")}</p>
          <p className="mt-1 text-sm text-muted">
            {t("homeBottomDescription")}
          </p>
        </div>
        <Link
          href="/run-lab"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-brand/40 px-4 text-sm font-semibold text-brand transition hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {t("homeOpenLab")} <span aria-hidden="true">→</span>
        </Link>
        <Link
          href="/guided-demo"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold text-ink transition hover:bg-surface"
        >
          Offline demo <span aria-hidden="true">→</span>
        </Link>
      </section>
    </div>
  );
}
