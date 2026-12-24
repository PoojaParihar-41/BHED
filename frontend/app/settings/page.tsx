"use client";

import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@/components/i18n/language-provider";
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
  const { t } = useLanguage();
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
      setValidationError(t("invalidApiUrl"));
      return;
    }
    if (apiUrl.protocol !== "http:" && apiUrl.protocol !== "https:") {
      setValidationError(t("requireHttpUrl"));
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
      notify(t("settingsSaved"), "success");
    } catch (cause) {
      notify(
        cause instanceof Error ? cause.message : t("settingSaveFailed"),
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
          {t("settingsEyebrow")}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          {t("settingsTitle")}
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("settingsDescription")}
        </p>
      </header>

      <Card className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{t("backendHealth")}</h2>
            <p className="mt-1 text-sm text-muted">{t("healthDescription")}</p>
          </div>
          <HealthBadge
            status={healthState}
            loading={health.isLoading}
            message={health.error?.message}
          />
        </div>
        {settings.useMock && (
          <p className="rounded-lg border border-brand/20 bg-brand-soft/30 px-3 py-2 text-xs leading-5 text-muted">
            {t("mockHealthNote")}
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
          loading={health.isLoading}
        >
          {t("checkNow")}
        </Button>
      </Card>

      <form onSubmit={saveSettings} className="space-y-5">
        <Card className="space-y-6">
          <div>
            <h2 className="text-lg font-semibold">{t("apiConnection")}</h2>
            <p className="mt-1 text-sm leading-6 text-muted">
              {t("apiConnectionDescription")}
            </p>
          </div>

          <label className="block space-y-2 text-sm font-medium text-ink">
            {t("apiBaseUrl")}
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
            {t("apiUrlExample")}
          </p>

          <div className="flex flex-col gap-3 rounded-xl border border-line bg-canvas/50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium text-ink">{t("useMock")}</p>
              <p className="mt-1 text-xs leading-5 text-muted">
                {t("useMockDescription")}
              </p>
            </div>
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-3 text-sm font-medium text-ink">
              <input
                type="checkbox"
                checked={settings.useMock}
                onChange={(event) =>
                  updateSetting("useMock", event.currentTarget.checked)
                }
                className="size-5 accent-teal-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              />
              {settings.useMock ? t("mockOn") : t("mockOff")}
            </label>
          </div>

          <label className="block space-y-2 text-sm font-medium text-ink">
            {t("theme")}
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
              <option value="system">{t("themeSystem")}</option>
              <option value="dark">{t("themeDark")}</option>
              <option value="light">{t("themeLight")}</option>
            </select>
          </label>

          {validationError && (
            <p role="alert" className="text-sm text-failure">
              {validationError}
            </p>
          )}

          <div className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-5 text-muted">
              {t("settingsLocalOnly")}
            </p>
            <Button
              type="submit"
              disabled={saving || !settingsLoaded}
              loading={saving}
            >
              {saving ? t("savingSettings") : t("saveSettings")}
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
  const { t } = useLanguage();
  if (loading) return <Badge tone="neutral">{t("checking")}</Badge>;
  if (status === "online")
    return <Badge tone="verified">{t("backendOnline")}</Badge>;
  return (
    <Badge tone="failure" title={message}>
      {t("backendOffline")}
    </Badge>
  );
}
