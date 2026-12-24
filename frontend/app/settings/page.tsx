"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast-provider";
import { usePolling } from "@/hooks/use-polling";
import { getHealth } from "@/lib/api";
import {
  DEFAULT_CLIENT_SETTINGS,
  getClientSettings,
  saveClientSettings,
  type ClientSettings,
} from "@/lib/client-settings";

export default function SettingsPage() {
  const { notify } = useToast();
  const [settings, setSettings] = useState<ClientSettings>({
    ...DEFAULT_CLIENT_SETTINGS,
  });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [healthBaseUrl, setHealthBaseUrl] = useState(
    DEFAULT_CLIENT_SETTINGS.apiBaseUrl,
  );
  const [saving, setSaving] = useState(false);
  const [healthRevision, setHealthRevision] = useState(0);
  const [validationError, setValidationError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const storedSettings = getClientSettings();
      setSettings(storedSettings);
      setHealthBaseUrl(storedSettings.apiBaseUrl);
      setSettingsLoaded(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const readHealth = useCallback(
    () => getHealth({ forceNetwork: true, baseUrl: healthBaseUrl }),
    [healthBaseUrl],
  );
  const health = usePolling(readHealth, {
    intervalMs: 15000,
    maxBackoffMs: 60000,
    enabled: settingsLoaded,
    refreshKey: healthRevision,
  });

  const healthState =
    !health.error && health.data?.status === "ok" ? "online" : "offline";

  function updateSetting<K extends keyof ClientSettings>(
    key: K,
    value: ClientSettings[K],
  ) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  async function saveSettings(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidationError("");

    let apiUrl: URL;
    try {
      apiUrl = new URL(settings.apiBaseUrl);
    } catch {
      setValidationError(
        "Enter a valid API base URL, including http:// or https://.",
      );
      return;
    }
    if (apiUrl.protocol !== "http:" && apiUrl.protocol !== "https:") {
      setValidationError("The API base URL must use HTTP or HTTPS.");
      return;
    }

    setSaving(true);
    try {
      const nextSettings: ClientSettings = {
        ...settings,
        apiBaseUrl: apiUrl.toString().replace(/\/+$/, ""),
      };
      saveClientSettings(nextSettings);
      setSettings(nextSettings);
      setHealthBaseUrl(nextSettings.apiBaseUrl);
      setHealthRevision((revision) => revision + 1);
      notify("Settings saved on this device.", "success");
    } catch (cause) {
      notify(
        cause instanceof Error
          ? cause.message
          : "Could not save settings to local storage.",
        "failure",
      );
    } finally {
      setSaving(false);
    }
  }

  function checkBackendNow() {
    setHealthRevision((revision) => revision + 1);
  }

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
          Workspace
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          Configure this browser’s API connection, mock behavior, and display
          theme.
        </p>
      </header>

      <Card className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Backend health</h2>
            <p className="mt-1 text-sm text-muted">
              Checks the configured backend at <code>/api/health</code>.
            </p>
          </div>
          <HealthBadge
            status={healthState}
            loading={health.isLoading}
            message={health.error?.message}
          />
        </div>
        {settings.useMock && (
          <p className="rounded-lg border border-brand/20 bg-brand-soft/30 px-3 py-2 text-xs leading-5 text-muted">
            Mock mode is enabled for application data. This health check still
            calls the backend directly.
          </p>
        )}
        {health.error && (
          <p role="status" className="text-xs leading-5 text-failure">
            {health.error.message}
          </p>
        )}
        <Button
          variant="secondary"
          size="sm"
          onClick={checkBackendNow}
          disabled={!settingsLoaded}
        >
          Check connection now
        </Button>
      </Card>

      <form onSubmit={saveSettings} className="space-y-5">
        <Card className="space-y-6">
          <div>
            <h2 className="text-lg font-semibold">API connection</h2>
            <p className="mt-1 text-sm leading-6 text-muted">
              The base URL is saved locally in this browser and used by the
              typed API client.
            </p>
          </div>

          <label className="block space-y-2 text-sm font-medium text-ink">
            API base URL
            <input
              type="url"
              inputMode="url"
              autoComplete="url"
              value={settings.apiBaseUrl}
              onChange={(event) =>
                updateSetting("apiBaseUrl", event.currentTarget.value)
              }
              placeholder="http://localhost:8000"
              className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/20"
              aria-describedby="api-url-help"
              required
            />
          </label>
          <p id="api-url-help" className="-mt-4 text-xs leading-5 text-muted">
            Example: http://localhost:8000
          </p>

          <div className="flex flex-col gap-3 rounded-xl border border-line bg-canvas/50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium text-ink">Use mock API data</p>
              <p className="mt-1 text-xs leading-5 text-muted">
                Use deterministic fixtures until backend integration is ready.
              </p>
            </div>
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-3 text-sm font-medium text-ink">
              <input
                type="checkbox"
                checked={settings.useMock}
                onChange={(event) =>
                  updateSetting("useMock", event.currentTarget.checked)
                }
                className="size-5 accent-teal-400"
              />
              {settings.useMock ? "Mock mode on" : "Mock mode off"}
            </label>
          </div>

          <label className="block space-y-2 text-sm font-medium text-ink">
            Theme
            <select
              value={settings.theme}
              onChange={(event) =>
                updateSetting(
                  "theme",
                  event.currentTarget.value as ClientSettings["theme"],
                )
              }
              className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            >
              <option value="system">System preference</option>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>

          {validationError && (
            <p role="alert" className="text-sm text-failure">
              {validationError}
            </p>
          )}

          <div className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-5 text-muted">
              Settings are stored in localStorage and are not sent to BHED.
            </p>
            <Button type="submit" disabled={saving || !settingsLoaded}>
              {saving ? "Saving…" : "Save settings"}
            </Button>
          </div>
        </Card>
      </form>
    </section>
  );
}

function HealthBadge({
  status,
  loading,
  message,
}: {
  status: "online" | "offline";
  loading: boolean;
  message?: string;
}) {
  if (loading) return <Badge tone="neutral">Checking…</Badge>;
  if (status === "online") return <Badge tone="verified">Backend online</Badge>;
  return (
    <Badge tone="failure" title={message}>
      Backend offline
    </Badge>
  );
}
