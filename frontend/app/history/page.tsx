import { Card } from "@/components/ui/card";

export default function HistoryPage() {
  return (
    <section className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
          Run archive
        </p>
        <h1 className="mt-2 text-3xl font-semibold">History</h1>
      </div>
      <Card>
        <p className="text-sm text-muted">
          Run history will appear here as evaluations are saved.
        </p>
      </Card>
    </section>
  );
}
