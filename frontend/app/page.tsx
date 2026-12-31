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
      <section className="relative overflow-hidden rounded-[2rem] border border-line/70 bg-surface px-6 py-10 shadow-glow sm:px-12 sm:py-14 md:grid md:min-h-[430px] md:grid-cols-[1fr_0.85fr] md:items-center lg:px-16">
        <div className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-brand/10 blur-3xl" />
        <div className="relative z-10 max-w-3xl space-y-5 sm:space-y-6">
          <Badge tone="brand">{t("homeEyebrow")}</Badge>
          <h1 className="max-w-3xl text-5xl font-extrabold uppercase leading-[0.93] tracking-[-0.075em] text-ink sm:text-5xl lg:text-[4.5rem]">
            {t("homeHeadlineA")}
            <br />
            <span className="text-brand">{t("homeHeadlineB")}</span>
          </h1>
          <p className="max-w-xl text-sm leading-6 text-muted sm:text-base sm:leading-7">
            {t("homeDescription")}
          </p>
          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
            <Link
              href="/run-lab"
              className="inline-flex min-h-12 items-center justify-center gap-3 rounded-full bg-brand px-6 text-sm font-bold text-on-brand shadow-sm transition hover:-translate-y-0.5 hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
            >
              {t("homeStart")}
              <span aria-hidden="true" className="text-lg">
                →
              </span>
            </Link>
            <Link
              href="/guided-demo"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-line bg-canvas/70 px-5 text-sm font-semibold text-ink transition hover:border-brand/50 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              Play Guided Demo
              <span aria-hidden="true">▶</span>
            </Link>
          </div>
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
            {t("homeSubline")}
          </p>
        </div>
        <div
          aria-hidden="true"
          className="relative mx-auto mt-8 hidden aspect-square w-full max-w-[390px] md:mt-0 md:block"
        >
          <div className="absolute inset-4 rounded-full border border-line" />
          <div className="absolute inset-12 rounded-full border border-dashed border-brand/40" />
          <div className="absolute left-[13%] top-[13%] size-16 rounded-full bg-brand shadow-[0_18px_45px_rgb(244_81_18_/_28%)]" />
          <div className="absolute bottom-[15%] right-[9%] size-28 rounded-full border-[18px] border-brand/80 bg-elevated shadow-glow" />
          <div className="absolute inset-x-[22%] top-[36%] rotate-[-17deg] rounded-2xl border border-line bg-canvas/95 p-5 shadow-glow">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold tracking-[0.2em] text-muted">
                BHED / 01
              </span>
              <span className="size-2 rounded-full bg-brand" />
            </div>
            <div className="mt-6 space-y-2">
              <span className="block h-2 w-4/5 rounded-full bg-ink/80" />
              <span className="block h-2 w-3/5 rounded-full bg-muted/50" />
              <span className="mt-4 block h-7 w-24 rounded-full bg-brand" />
            </div>
          </div>
          <span className="absolute right-[8%] top-[14%] font-mono text-xs text-brand">
            01 / 04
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

      <section className="flex flex-col items-start justify-between gap-5 rounded-[1.5rem] bg-[#171512] p-6 text-white shadow-xl sm:flex-row sm:items-center sm:p-8">
        <div>
          <p className="text-lg font-semibold">{t("homeBottomTitle")}</p>
          <p className="mt-1 text-sm text-white/70">
            {t("homeBottomDescription")}
          </p>
        </div>
        <Link
          href="/run-lab"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-on-brand transition hover:-translate-y-0.5 hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {t("homeOpenLab")} <span aria-hidden="true">→</span>
        </Link>
        <Link
          href="/guided-demo"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-white/30 px-4 text-sm font-semibold text-white transition hover:bg-white/10"
        >
          Offline demo <span aria-hidden="true">→</span>
        </Link>
      </section>
    </div>
  );
}
