"use client";

import { useLanguage } from "@/components/i18n/language-provider";

export function SiteFooter() {
  const { t } = useLanguage();
  return (
    <footer className="border-t border-line/70">
      <div className="page-shell flex min-h-16 flex-col justify-center gap-1 py-4 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
        <span>{t("footerBrand")}</span>
        <span>{t("footerTagline")}</span>
      </div>
    </footer>
  );
}
