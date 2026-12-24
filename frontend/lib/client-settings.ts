export type ThemePreference = "light" | "dark" | "system";

export interface ClientSettings {
  apiBaseUrl: string;
  useMock: boolean;
  theme: ThemePreference;
}

export const SETTINGS_STORAGE_KEY = "bhed:settings";
export const SETTINGS_CHANGED_EVENT = "bhed:settings-changed";

export const DEFAULT_CLIENT_SETTINGS: ClientSettings = {
  apiBaseUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000",
  useMock: process.env.NEXT_PUBLIC_USE_MOCK !== "false",
  theme: "system",
};

function isThemePreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

export function getClientSettings(): ClientSettings {
  if (typeof window === "undefined") return { ...DEFAULT_CLIENT_SETTINGS };

  try {
    const stored = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!stored) return { ...DEFAULT_CLIENT_SETTINGS };

    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== "object")
      return { ...DEFAULT_CLIENT_SETTINGS };

    const candidate = parsed as Partial<ClientSettings>;
    return {
      apiBaseUrl:
        typeof candidate.apiBaseUrl === "string"
          ? candidate.apiBaseUrl
          : DEFAULT_CLIENT_SETTINGS.apiBaseUrl,
      useMock:
        typeof candidate.useMock === "boolean"
          ? candidate.useMock
          : DEFAULT_CLIENT_SETTINGS.useMock,
      theme: isThemePreference(candidate.theme)
        ? candidate.theme
        : DEFAULT_CLIENT_SETTINGS.theme,
    };
  } catch {
    return { ...DEFAULT_CLIENT_SETTINGS };
  }
}

export function saveClientSettings(settings: ClientSettings): void {
  if (typeof window === "undefined") return;

  const normalized: ClientSettings = {
    ...settings,
    apiBaseUrl: settings.apiBaseUrl.trim().replace(/\/+$/, ""),
  };
  window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  applyThemePreference(normalized.theme);
  window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT));
}

export function applyThemePreference(preference: ThemePreference): void {
  if (typeof window === "undefined") return;

  const isSystemDark = window.matchMedia(
    "(prefers-color-scheme: dark)",
  ).matches;
  const resolved =
    preference === "system" ? (isSystemDark ? "dark" : "light") : preference;
  document.documentElement.dataset.theme = resolved;
}
