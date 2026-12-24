import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ResponsiveNav } from "@/components/layout/responsive-nav";
import { ThemeSync } from "@/components/layout/theme-sync";
import { ToastProvider } from "@/components/ui/toast-provider";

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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="flex min-h-screen flex-col">
        <ToastProvider>
          <ThemeSync />
          <header className="relative z-20 border-b border-line/80 bg-canvas/80 backdrop-blur-xl">
            <ResponsiveNav />
          </header>
          <main className="page-shell flex-1 py-8 sm:py-14">{children}</main>
          <footer className="border-t border-line/70">
            <div className="page-shell flex min-h-16 flex-col justify-center gap-1 py-4 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
              <span>
                BHED · Behavioral &amp; Hallucination Evaluation Diagnostics
              </span>
              <span>Break the machine. Build it back safer.</span>
            </div>
          </footer>
        </ToastProvider>
      </body>
    </html>
  );
}
