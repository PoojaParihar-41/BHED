import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { LanguageProvider } from "@/components/i18n/language-provider";
import { ResponsiveNav } from "@/components/layout/responsive-nav";
import { SiteFooter } from "@/components/layout/site-footer";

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
        <LanguageProvider>
          <header className="border-b border-line/80 bg-canvas/80 backdrop-blur-xl">
            <ResponsiveNav />
          </header>
          <main className="page-shell flex-1 py-8 sm:py-14">{children}</main>
          <SiteFooter />
        </LanguageProvider>
      </body>
    </html>
  );
}
