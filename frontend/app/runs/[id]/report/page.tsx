import { notFound } from "next/navigation";
import RunReportClient from "@/components/reports/run-report-client";

function isMockRunId(id: string): boolean {
  return id === "run_demo_001" || /^run_mock_[a-z0-9]+$/i.test(id);
}

export default async function RunReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const mockMode = process.env.NEXT_PUBLIC_USE_MOCK !== "false";
  if (mockMode && !isMockRunId(id)) notFound();
  return <RunReportClient runId={id} />;
}
