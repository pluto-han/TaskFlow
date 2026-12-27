import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  ACCENT_PRESETS,
  readThemePrefs,
  useWorkspaceTheme,
} from "../../src/workspace/theme";

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("follows system changes without storing defaults", () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  const write = vi.spyOn(Storage.prototype, "setItem");
  const { result, unmount } = renderHook(useWorkspaceTheme);
  expect(result.current.scheme).toBe("system");
  expect(document.documentElement.dataset).toMatchObject({
    scheme: "light",
    accent: "emerald",
  });
  expect(localStorage.length).toBe(0);
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  expect(document.documentElement.dataset.scheme).toBe("dark");
  expect(write).not.toHaveBeenCalled();
  unmount();
  media.dispatchEvent(new Event("change"));
  expect(document.documentElement.dataset.scheme).toBeUndefined();
});

it("persists only explicitly selected preferences", () => {
  const { result } = renderHook(useWorkspaceTheme);
  act(() => result.current.setScheme("dark"));
  expect(localStorage.length).toBe(1);
  act(() => result.current.setAccent("blue"));
  const prefs = { scheme: "dark", accent: "blue" };
  expect(document.documentElement.dataset).toMatchObject(prefs);
  expect(readThemePrefs()).toEqual(prefs);
});

it("ignores invalid preferences without repairing storage on mount", () => {
  localStorage.setItem("taskflow.workspace.scheme", "auto");
  localStorage.setItem("taskflow.workspace.accent", "red");
  const write = vi.spyOn(Storage.prototype, "setItem");
  expect(renderHook(useWorkspaceTheme).result.current).toMatchObject({
    scheme: "system",
    accent: "emerald",
  });
  expect(write).not.toHaveBeenCalled();
});

it("works in memory with blocked storage", () => {
  vi.stubGlobal("localStorage", undefined);
  const { result } = renderHook(useWorkspaceTheme);
  expect(result.current.accent).toBe("emerald");
  act(() => result.current.setAccent("pink"));
  expect(document.documentElement.dataset.accent).toBe("pink");
  vi.unstubAllGlobals();
});

it("offers the eight design presets", () => {
  expect(ACCENT_PRESETS.map((p) => p.id)).toEqual([
    "emerald",
    "lime",
    "cyan",
    "blue",
    "indigo",
    "purple",
    "pink",
    "gray",
  ]);
});
