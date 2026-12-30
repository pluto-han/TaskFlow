import type { StorageMode } from "./driver";

export const STORAGE_MODE_KEY = "taskflow:storage-mode";

export function getDefaultStorageMode(): StorageMode {
  if (import.meta.env.VITE_DEFAULT_STORAGE_MODE === "local") return "local";
  if (import.meta.env.VITE_DEFAULT_STORAGE_MODE === "remote") return "remote";
  return import.meta.env.MODE === "test" ? "remote" : "local";
}

export function getStorageMode(): StorageMode {
  try {
    const stored = window.localStorage.getItem(STORAGE_MODE_KEY);
    if (stored === "local" || stored === "remote") return stored;
  } catch {
    /* Fall back to build default if localStorage is unavailable. */
  }
  return getDefaultStorageMode();
}

export function setStorageMode(mode: StorageMode): void {
  try {
    window.localStorage.setItem(STORAGE_MODE_KEY, mode);
  } catch {
    /* Ignore storage failures. */
  }
}

export function clearStorageModeOverride(): void {
  try {
    window.localStorage.removeItem(STORAGE_MODE_KEY);
  } catch {
    /* Ignore storage failures. */
  }
}
