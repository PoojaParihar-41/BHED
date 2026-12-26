import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";
import { LanguageProvider } from "@/components/i18n/language-provider";
import { ResponsiveNav } from "@/components/layout/responsive-nav";
import { SiteFooter } from "@/components/layout/site-footer";
import { ThemeSync } from "@/components/layout/theme-sync";
import { ToastProvider } from "@/components/ui/toast-provider";

const manrope = Manrope({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-display",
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
    <html lang="en" className={manrope.variable}>
      <body className="flex min-h-screen flex-col">
        <LanguageProvider>
          <ToastProvider>
            <ThemeSync />
            <header className="site-chrome relative z-20 border-b border-line/80 bg-canvas/80 backdrop-blur-xl">
              <ResponsiveNav />
            </header>
            <main className="page-shell flex-1 py-8 sm:py-14">{children}</main>
            <div className="site-chrome">
              <SiteFooter />
            </div>
          </ToastProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
