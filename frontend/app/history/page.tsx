"use client";

import Link from "next/link";
import { Card } from "@/components/ui/card";
import { useLanguage } from "@/components/i18n/language-provider";

export default function HistoryPage() {
  const { t } = useLanguage();

  return (
    <section className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
          {t("historyEyebrow")}
        </p>
        <h1 className="mt-2 text-3xl font-semibold">{t("historyTitle")}</h1>
      </header>
      <Card className="flex min-h-64 flex-col items-center justify-center gap-3 border-dashed text-center">
        <span
          aria-hidden="true"
          className="grid size-12 place-items-center rounded-2xl bg-brand-soft text-2xl text-brand"
        >
          ◈
        </span>
        <p className="text-sm text-muted">{t("noRunsDescription")}</p>
        <Link
          href="/run-lab"
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-4 text-sm font-semibold text-on-brand transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {t("startFirstRun")}
        </Link>
      </Card>
    </section>
  );
}
