import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BrandMark } from "../../src/components/BrandMark";

const stylesDir = resolve(import.meta.dirname, "../../src/styles");
const tokensCss = readFileSync(resolve(stylesDir, "ws-tokens.css"), "utf8");
const baseCss = readFileSync(resolve(stylesDir, "ws-base.css"), "utf8");
const controlsCss = readFileSync(resolve(stylesDir, "ws-controls.css"), "utf8");

function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(clean.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractBlock(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  expect(start).toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  const body = css.slice(open + 1, close);
  const vars: Record<string, string> = {};
  for (const match of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    vars[match[1]] = match[2].trim().toLowerCase();
  }
  return vars;
}

describe("ui-01 design tokens and accessibility foundation", () => {
  it("aligns Graphite, Nordic, and Graphite Dark tokens with design/main.pen", () => {
    const graphite = extractBlock(tokensCss, ":is(.tf-ws, .public-shell)");
    expect(graphite).toMatchObject({
      "--bg-canvas": "#ffffff",
      "--bg-sidebar": "#f6f6f7",
      "--bg-rail": "#efeff1",
      "--border-hairline": "#e5e7eb",
      "--text-primary": "#141517",
      "--text-secondary": "#525866",
      "--accent-primary": "#1b7a52",
      "--accent-soft": "#e8f5ee",
      "--cal-now": "#ef4444",
    });

    const nordic = extractBlock(
      tokensCss,
      ':root[data-accent="nordic"] :is(.tf-ws, .public-shell)',
    );
    expect(nordic).toMatchObject({
      "--bg-canvas": "#faf8f3",
      "--bg-sidebar": "#f2ede4",
      "--bg-rail": "#eae3d7",
      "--border-hairline": "#ddd5c7",
      "--text-primary": "#1f1b16",
      "--accent-primary": "#b84321",
      "--cal-now": "#dc2626",
    });

    const dark = extractBlock(
      tokensCss,
      ':root[data-scheme="dark"] :is(.tf-ws, .public-shell)',
    );
    expect(dark).toMatchObject({
      "--bg-canvas": "#141517",
      "--bg-sidebar": "#101113",
      "--bg-rail": "#0c0d0f",
      "--border-hairline": "#272a30",
      "--text-primary": "#eceef2",
      "--accent-primary": "#3fb984",
      "--cal-now": "#f87171",
    });
  });

  it("maintains WCAG AA (>= 4.5:1) primary and secondary text contrast across all 4 tones x light/dark", () => {
    const selectors = [
      ":is(.tf-ws, .public-shell)",
      ':root[data-accent="nordic"] :is(.tf-ws, .public-shell)',
      ':root[data-accent="cobalt"] :is(.tf-ws, .public-shell)',
      ':root[data-accent="swiss"] :is(.tf-ws, .public-shell)',
      ':root[data-scheme="dark"] :is(.tf-ws, .public-shell)',
      ':root[data-scheme="dark"][data-accent="nordic"] :is(.tf-ws, .public-shell)',
      ':root[data-scheme="dark"][data-accent="cobalt"] :is(.tf-ws, .public-shell)',
      ':root[data-scheme="dark"][data-accent="swiss"] :is(.tf-ws, .public-shell)',
    ];
    for (const sel of selectors) {
      const vars = extractBlock(tokensCss, sel);
      expect(
        contrastRatio(vars["--text-primary"], vars["--bg-canvas"]),
        `${sel} primary contrast`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars["--text-secondary"], vars["--bg-canvas"]),
        `${sel} secondary contrast`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("uses self-hosted Inter Variable and JetBrains Mono Variable without external font URLs", () => {
    expect(tokensCss).toContain('"Inter Variable"');
    expect(tokensCss).toContain('"JetBrains Mono Variable"');
    expect(tokensCss).not.toMatch(/https?:\/\//i);
  });

  it("restores WCAG AA focus-visible, safe reduced-motion, and 44px mobile touch targets", () => {
    expect(baseCss).not.toContain("0.01ms !important");
    expect(baseCss).not.toMatch(/\.tf-ws\s*:focus-visible\s*\{\s*outline:\s*none;/);
    expect(baseCss).toContain("outline: 2px solid var(--accent-primary)");
    expect(controlsCss).toContain("min-height: 44px");
    expect(controlsCss).toContain(".tf-ws .chip");
    expect(controlsCss).toContain(".tf-ws .chain-btn");
  });

  it("renders BrandMark with custom size and accessibility semantics", () => {
    const { rerender, container } = render(<BrandMark size={28} />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("width", "28");
    expect(svg).toHaveAttribute("height", "28");
    expect(svg).toHaveAttribute("aria-hidden", "true");

    rerender(<BrandMark size={32} decorative={false} />);
    const labelled = screen.getByRole("img", { name: "TaskFlow" });
    expect(labelled).toHaveAttribute("width", "32");
  });
});
