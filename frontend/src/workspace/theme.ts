import { useLayoutEffect, useState } from "react";
import "@fontsource-variable/inter";
import "../styles/ws-tokens.css";
import "../styles/ws-base.css";

export const ACCENT_PRESETS = [
  { id: "emerald", label: "Emerald", preview: "#1B6B51" },
  { id: "lime", label: "Lime", preview: "#586420" },
  { id: "cyan", label: "Cyan", preview: "#006874" },
  { id: "blue", label: "Blue", preview: "#3D5F90" },
  { id: "indigo", label: "Indigo", preview: "#585992" },
  { id: "purple", label: "Purple", preview: "#6E528A" },
  { id: "pink", label: "Pink", preview: "#884B6B" },
  { id: "gray", label: "Gray", preview: "#5E5E5E" },
] as const;

export type AccentPreset = (typeof ACCENT_PRESETS)[number]["id"];
export type SchemePreference = "system" | "light" | "dark";

const schemeKey = "taskflow.workspace.scheme";
const accentKey = "taskflow.workspace.accent";
const darkQuery = "(prefers-color-scheme: dark)";

export function readThemePrefs(): {
  scheme: SchemePreference;
  accent: AccentPreset;
} {
  const defaults = { scheme: "system", accent: "emerald" } as const;
  try {
    const scheme = localStorage.getItem(schemeKey);
    const accent = localStorage.getItem(accentKey);
    return {
      scheme:
        scheme === "light" || scheme === "dark" ? scheme : defaults.scheme,
      accent:
        ACCENT_PRESETS.find((p) => p.id === accent)?.id ?? defaults.accent,
    };
  } catch {
    return defaults;
  }
}

function persist(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Keep the in-memory preference when storage is disabled or full.
  }
}

export function applyTheme(scheme: SchemePreference, accent: AccentPreset) {
  const root = document.documentElement.dataset;
  root.scheme =
    scheme === "system"
      ? window.matchMedia?.(darkQuery).matches
        ? "dark"
        : "light"
      : scheme;
  root.accent = accent;
}

export function useWorkspaceTheme() {
  const [{ scheme, accent }, setPrefs] = useState(readThemePrefs);
  useLayoutEffect(() => {
    const media =
      scheme === "system" ? window.matchMedia?.(darkQuery) : undefined;
    const update = () => applyTheme(scheme, accent);
    update();
    media?.addEventListener("change", update);
    return () => {
      media?.removeEventListener("change", update);
      delete document.documentElement.dataset.scheme;
      delete document.documentElement.dataset.accent;
    };
  }, [scheme, accent]);

  return {
    scheme,
    accent,
    setScheme(scheme: SchemePreference) {
      setPrefs((prev) => ({ ...prev, scheme }));
      persist(schemeKey, scheme);
    },
    setAccent(accent: AccentPreset) {
      setPrefs((prev) => ({ ...prev, accent }));
      persist(accentKey, accent);
    },
  };
}
