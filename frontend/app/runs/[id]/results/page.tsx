import { notFound } from "next/navigation";
import RunResultsPageClient from "./results-page-client";

function isMockRunId(id: string): boolean {
  return id === "run_demo_001" || /^run_mock_[a-z0-9]+$/i.test(id);
}

export default async function RunResultsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const mockMode = process.env.NEXT_PUBLIC_USE_MOCK !== "false";
  if (mockMode && !isMockRunId(id)) notFound();
  return <RunResultsPageClient id={id} />;
}
