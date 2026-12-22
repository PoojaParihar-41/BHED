import { Card } from "@/components/ui/card";

export default function SettingsPage() {
  return (
    <section className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
          Workspace
        </p>
        <h1 className="mt-2 text-3xl font-semibold">Settings</h1>
      </div>
      <Card>
        <h2 className="font-semibold">API connection</h2>
        <p className="mt-2 text-sm text-muted">
          Configure <code>NEXT_PUBLIC_API_URL</code> and{" "}
          <code>NEXT_PUBLIC_USE_MOCK</code> in your local environment file.
        </p>
      </Card>
    </section>
  );
}
