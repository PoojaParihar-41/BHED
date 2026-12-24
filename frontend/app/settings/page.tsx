"use client";

import { Card } from "@/components/ui/card";
import { useLanguage } from "@/components/i18n/language-provider";

export default function SettingsPage() {
  const { t } = useLanguage();

  return (
    <section className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
          {t("settingsEyebrow")}
        </p>
        <h1 className="mt-2 text-3xl font-semibold">{t("settingsTitle")}</h1>
      </header>
      <Card>
        <h2 className="font-semibold">{t("apiConnection")}</h2>
        <p className="mt-2 text-sm text-muted">{t("settingsDescription")}</p>
        <p className="mt-3 text-xs text-muted">{t("settingsEnvHint")}</p>
      </Card>
    </section>
  );
}
