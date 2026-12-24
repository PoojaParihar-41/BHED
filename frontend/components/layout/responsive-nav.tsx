"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const links = [
  { label: "Run Lab", href: "/run-lab" },
  { label: "History", href: "/history" },
  { label: "Settings", href: "/settings" },
];

export function ResponsiveNav() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  function linkClass(href: string): string {
    const active =
      pathname === href ||
      (href === "/run-lab" && pathname.startsWith("/runs"));
    return `rounded-lg px-3 py-2 text-sm font-medium transition ${
      active
        ? "bg-brand-soft text-brand"
        : "text-muted hover:bg-elevated hover:text-ink"
    }`;
  }

  return (
    <div className="page-shell">
      <div className="flex h-[72px] items-center justify-between gap-3">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-3"
          aria-label="BHED home"
          onClick={() => setMenuOpen(false)}
        >
          <span className="grid size-9 place-items-center rounded-xl bg-brand text-sm font-black tracking-tight text-slate-950">
            B
          </span>
          <span className="text-sm font-bold tracking-[0.16em] text-ink">
            BHED
          </span>
        </Link>

        <nav
          aria-label="Main navigation"
          className="hidden items-center gap-1 md:flex"
        >
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={pathname === link.href ? "page" : undefined}
              className={linkClass(link.href)}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <span className="hidden items-center gap-2 text-xs text-muted lg:flex">
          <span className="size-2 rounded-full bg-verified" />
          Diagnostic Lab
        </span>

        <button
          type="button"
          className="grid size-10 shrink-0 place-items-center rounded-lg border border-line text-ink transition hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand md:hidden"
          aria-label={
            menuOpen ? "Close navigation menu" : "Open navigation menu"
          }
          aria-expanded={menuOpen}
          aria-controls="mobile-navigation"
          onClick={() => setMenuOpen((current) => !current)}
        >
          <span aria-hidden="true" className="text-xl leading-none">
            {menuOpen ? "×" : "☰"}
          </span>
        </button>
      </div>

      {menuOpen && (
        <nav
          id="mobile-navigation"
          aria-label="Mobile navigation"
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
              {link.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
