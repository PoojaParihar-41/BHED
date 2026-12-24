import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "BHED — Break the Machine",
  description:
    "A diagnostic lab for stress-testing generative AI in Indian contexts.",
};

const navigation = [
  { label: "Run Lab", href: "/run-lab" },
  { label: "Guided Demo", href: "/guided-demo" },
  { label: "History", href: "/history" },
  { label: "Settings", href: "/settings" },
];

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="flex min-h-screen flex-col">
        <header className="site-chrome border-b border-line/80 bg-canvas/80 backdrop-blur-xl">
          <div className="page-shell flex h-[72px] items-center justify-between gap-8">
            <Link
              href="/"
              className="flex items-center gap-3"
              aria-label="BHED home"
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
              className="flex items-center gap-1"
            >
              {navigation.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-muted transition hover:bg-elevated hover:text-ink sm:px-4"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <span className="hidden items-center gap-2 text-xs text-muted md:flex">
              <span className="size-2 rounded-full bg-verified" />
              Diagnostic Lab
            </span>
          </div>
        </header>
        <main className="page-shell flex-1 py-10 sm:py-14">{children}</main>
        <footer className="site-chrome border-t border-line/70">
          <div className="page-shell flex min-h-16 flex-col justify-center gap-1 py-4 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
            <span>
              BHED · Behavioral &amp; Hallucination Evaluation Diagnostics
            </span>
            <span>Break the machine. Build it back safer.</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
