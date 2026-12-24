"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useLanguage } from "@/components/i18n/language-provider";

const links = [
  { key: "navRunLab", href: "/run-lab" },
  { key: "navGuidedDemo", href: "/guided-demo" },
  { key: "navHistory", href: "/history" },
  { key: "navSettings", href: "/settings" },
  { key: "navAbout", href: "/about" },
] as const;

export function ResponsiveNav() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const { language, toggleLanguage, t } = useLanguage();

  function linkClass(href: string): string {
    const active =
      pathname === href ||
      (href === "/run-lab" &&
        (pathname === "/" || pathname.startsWith("/runs")));
    return `rounded-lg px-3 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
      active
        ? "bg-brand-soft text-brand"
        : "text-muted hover:bg-elevated hover:text-ink"
    }`;
  }

  const languageLabel =
    language === "en"
      ? `हि: ${t("switchToHindi")}`
      : `EN: ${t("switchToEnglish")}`;

  return (
    <div className="page-shell">
      <div className="flex h-[72px] items-center justify-between gap-2">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-3"
          onClick={() => setMenuOpen(false)}
        >
          <span className="grid size-9 place-items-center rounded-xl bg-brand text-sm font-black tracking-tight text-on-brand">
            B
          </span>
          <span className="text-sm font-bold tracking-[0.16em] text-ink">
            BHED
          </span>
        </Link>

        <nav
          aria-label={t("mainNavigation")}
          className="hidden items-center gap-1 md:flex"
        >
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={pathname === link.href ? "page" : undefined}
              className={linkClass(link.href)}
            >
              {t(link.key)}
            </Link>
          ))}
        </nav>

        <span className="hidden items-center gap-2 text-xs text-muted lg:flex">
          <span className="size-2 rounded-full bg-verified" />
          {t("diagnosticLab")}
        </span>

        <div className="ml-auto flex shrink-0 items-center gap-2 md:ml-0">
          <button
            type="button"
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-line px-2 text-xs font-semibold text-ink transition hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            onClick={toggleLanguage}
            aria-label={languageLabel}
            title={languageLabel}
          >
            {language === "en" ? "हि" : "EN"}
          </button>
          <button
            type="button"
            className="grid size-10 place-items-center rounded-lg border border-line text-ink transition hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand md:hidden"
            aria-label={menuOpen ? t("menuClose") : t("menuOpen")}
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            onClick={() => setMenuOpen((current) => !current)}
          >
            <span aria-hidden="true" className="text-xl leading-none">
              {menuOpen ? "×" : "☰"}
            </span>
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav
          id="mobile-navigation"
          aria-label={t("mainNavigation")}
          className="grid gap-1 border-t border-line py-3 md:hidden"
        >
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={pathname === link.href ? "page" : undefined}
              className={linkClass(link.href)}
              onClick={() => setMenuOpen(false)}
            >
              {t(link.key)}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
