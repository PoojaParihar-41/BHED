"use client";

import { useEffect } from "react";
import {
  applyThemePreference,
  getClientSettings,
  SETTINGS_CHANGED_EVENT,
} from "@/lib/client-settings";

export function ThemeSync() {
  useEffect(() => {
    const syncTheme = () => applyThemePreference(getClientSettings().theme);
    syncTheme();
    window.addEventListener(SETTINGS_CHANGED_EVENT, syncTheme);

    const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
    colorScheme.addEventListener("change", syncTheme);

    return () => {
      window.removeEventListener(SETTINGS_CHANGED_EVENT, syncTheme);
      colorScheme.removeEventListener("change", syncTheme);
    };
  }, []);

  return null;
}
