import { useLayoutEffect, useState } from "react";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "../styles/ws-tokens.css";
import "../styles/ws-base.css";

export const ACCENT_PRESETS = [
  {
    id: "graphite",
    label: "Graphite Studio (Default)",
    description: "Neutral graphite & moss",
    preview: "#1B7A52",
    surfacePreview: "#FFFFFF",
    darkPreview: "#3FB984",
    darkSurfacePreview: "#141517",
  },
  {
    id: "nordic",
    label: "Nordic Paper",
    description: "Warm paper & terracotta",
    preview: "#B84321",
    surfacePreview: "#FAF8F3",
    darkPreview: "#E06D4A",
    darkSurfacePreview: "#161513",
  },
  {
    id: "cobalt",
    label: "Cobalt Ink",
    description: "Deep ink & cobalt",
    preview: "#1D5FD6",
    surfacePreview: "#F5F7FA",
    darkPreview: "#4C8BF5",
    darkSurfacePreview: "#0B0D14",
  },
  {
    id: "swiss",
    label: "Swiss Daylight",
    description: "Pure neutral & ochre",
    preview: "#A85108",
    surfacePreview: "#FFFFFF",
    darkPreview: "#E08A2E",
    darkSurfacePreview: "#141415",
  },
] as const;

export const THEME_PRESETS = ACCENT_PRESETS;

export type AccentPreset = (typeof ACCENT_PRESETS)[number]["id"];
export type SchemePreference = "system" | "light" | "dark";

const schemeKey = "taskflow.workspace.scheme";
const accentKey = "taskflow.workspace.accent";
const darkQuery = "(prefers-color-scheme: dark)";

export function readThemePrefs(): {
  scheme: SchemePreference;
  accent: AccentPreset;
} {
  const defaults = { scheme: "system", accent: "graphite" } as const;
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
