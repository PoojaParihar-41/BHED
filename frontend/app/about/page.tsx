import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { AboutPageClient } from "@/components/about/about-page-client";

export const dynamic = "force-dynamic";

async function readMethodology(): Promise<string | null> {
  try {
    return await readFile(
      join(process.cwd(), "..", "docs", "METHODOLOGY.md"),
      "utf8",
    );
  } catch {
    return null;
  }
}

export default async function AboutPage() {
  const methodology = await readMethodology();
  return <AboutPageClient methodology={methodology} />;
}
