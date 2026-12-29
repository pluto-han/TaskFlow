import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { BrandMark } from "../../src/components/BrandMark";
import { PublicLayout } from "../../src/layouts/PublicLayout";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({ user: null }),
}));

const stylesDir = resolve(import.meta.dirname, "../../src/styles");
const tokensCss = readFileSync(resolve(stylesDir, "ws-tokens.css"), "utf8");
const baseCss = readFileSync(resolve(stylesDir, "ws-base.css"), "utf8");
const controlsCss = readFileSync(resolve(stylesDir, "ws-controls.css"), "utf8");
const shellCss = readFileSync(resolve(stylesDir, "ws-shell.css"), "utf8");
const listsCss = readFileSync(resolve(stylesDir, "ws-lists.css"), "utf8");
const globalCss = readFileSync(resolve(stylesDir, "../styles.css"), "utf8");

function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "").slice(0, 6);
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
  it("aligns all 90 Pencil color tokens across Graphite, Nordic, and Graphite Dark", () => {
    const graphite = extractBlock(tokensCss, ":is(.tf-ws, .public-shell)");
    expect(graphite).toMatchObject({
      "--bg-canvas": "#ffffff",
      "--bg-sidebar": "#f6f6f7",
      "--bg-rail": "#efeff1",
      "--bg-subtle": "#f3f4f6",
      "--bg-selected": "#eaecef",
      "--bg-elevated": "#ffffff",
      "--border-hairline": "#e5e7eb",
      "--border-strong": "#d1d5db",
      "--text-primary": "#141517",
      "--text-secondary": "#525866",
      "--text-muted": "#7b8190",
      "--accent-primary": "#1b7a52",
      "--accent-soft": "#e8f5ee",
      "--accent-ink": "#11593b",
      "--btn-primary-bg": "#141517",
      "--btn-primary-ink": "#ffffff",
      "--status-danger": "#dc2626",
      "--status-danger-bg": "#feecec",
      "--status-warn": "#b45309",
      "--status-warn-bg": "#fef3c7",
      "--status-agent": "#2563eb",
      "--status-agent-bg": "#eff6ff",
      "--cal-meeting-bg": "#f3f4f6",
      "--cal-meeting-border": "#9ca3af",
      "--cal-thesis-bg": "#eef2ff",
      "--cal-thesis-border": "#6366f1",
      "--cal-now": "#ef4444",
      "--rail-line": "#cbd5e1",
      "--graph-bg": "#f9fafb",
      "--graph-group-bg": "#ffffffc8",
      "--brand-mark-bg": "#1b7a52",
    });

    const nordic = extractBlock(
      tokensCss,
      ':root[data-accent="nordic"] :is(.tf-ws, .public-shell)',
    );
    expect(nordic).toMatchObject({
      "--bg-canvas": "#faf8f3",
      "--bg-sidebar": "#f2ede4",
      "--bg-rail": "#eae3d7",
      "--bg-subtle": "#efe9df",
      "--bg-selected": "#e7dfd2",
      "--bg-elevated": "#fdfbf7",
      "--border-hairline": "#ddd5c7",
      "--border-strong": "#c8bfaf",
      "--text-primary": "#1f1b16",
      "--text-secondary": "#5e554a",
      "--text-muted": "#7d7366",
      "--accent-primary": "#b84321",
      "--accent-soft": "#f6e5de",
      "--accent-ink": "#7d2a12",
      "--btn-primary-bg": "#1f1b16",
      "--btn-primary-ink": "#faf8f3",
      "--status-danger": "#b42318",
      "--status-danger-bg": "#fbeae8",
      "--status-warn": "#9a5b13",
      "--status-warn-bg": "#faedd6",
      "--status-agent": "#2e5b88",
      "--status-agent-bg": "#e8eff6",
      "--cal-meeting-bg": "#eae4d9",
      "--cal-meeting-border": "#9a8f7e",
      "--cal-thesis-bg": "#eceaf2",
      "--cal-thesis-border": "#6d5e8c",
      "--cal-now": "#dc2626",
      "--rail-line": "#c6bcac",
      "--graph-bg": "#f5f1e8",
      "--graph-group-bg": "#faf8f3c8",
    });

    const dark = extractBlock(
      tokensCss,
      ':root[data-scheme="dark"] :is(.tf-ws, .public-shell)',
    );
    expect(dark).toMatchObject({
      "--bg-canvas": "#141517",
      "--bg-sidebar": "#101113",
      "--bg-rail": "#0c0d0f",
      "--bg-subtle": "#1c1e22",
      "--bg-selected": "#24272d",
      "--bg-elevated": "#1b1d21",
      "--border-hairline": "#272a30",
      "--border-strong": "#363a42",
      "--text-primary": "#eceef2",
      "--text-secondary": "#9ba1ae",
      "--text-muted": "#6d7380",
      "--accent-primary": "#3fb984",
      "--accent-soft": "#152b22",
      "--accent-ink": "#6ee7b7",
      "--btn-primary-bg": "#eceef2",
      "--btn-primary-ink": "#141517",
      "--status-danger": "#f87171",
      "--status-danger-bg": "#2e1618",
      "--status-warn": "#fbbf24",
      "--status-warn-bg": "#2b2111",
      "--status-agent": "#60a5fa",
      "--status-agent-bg": "#162338",
      "--cal-meeting-bg": "#1e2025",
      "--cal-meeting-border": "#4b505c",
      "--cal-thesis-bg": "#1d1e30",
      "--cal-thesis-border": "#818cf8",
      "--cal-now": "#f87171",
      "--rail-line": "#3a3f4b",
      "--graph-bg": "#0e0f11",
      "--graph-group-bg": "#16181ce0",
      "--brand-mark-bg": "#3fb984",
    });
  });

  it("maintains WCAG AA (>= 4.5:1) contrast for primary, secondary, and legacy faint text on canvas & elevated surfaces", () => {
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
      for (const bgKey of ["--bg-canvas", "--bg-elevated"] as const) {
        const bg = vars[bgKey];
        expect(
          contrastRatio(vars["--text-primary"], bg),
          `${sel} primary on ${bgKey}`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(vars["--text-secondary"], bg),
          `${sel} secondary on ${bgKey}`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(vars["--on-surface-faint"], bg),
          `${sel} on-surface-faint on ${bgKey}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("uses self-hosted Inter Variable and JetBrains Mono Variable without external font URLs", () => {
    expect(tokensCss).toContain('"Inter Variable"');
    expect(tokensCss).toContain('"JetBrains Mono Variable"');
    expect(tokensCss).not.toMatch(/https?:\/\//i);
  });

  it("provides focus-within/focus-visible indicators, safe reduced-motion, and 44px mobile touch rules", () => {
    expect(baseCss).not.toContain("0.01ms !important");
    expect(baseCss).not.toMatch(/\.tf-ws\s*:focus-visible\s*\{\s*outline:\s*none;/);
    expect(baseCss).toContain("outline: 2px solid var(--accent-primary)");
    expect(shellCss).toContain(".tf-ws .sb-inner .search:focus-within");
    expect(shellCss).toContain(".tf-ws .sb-new-box:focus-within");
    expect(listsCss).toContain(".tf-ws .qa-field:focus-within");
    expect(globalCss).toContain(
      '.public-shell .field input:not([type="checkbox"]):focus-visible',
    );
    expect(controlsCss).toContain(".tf-ws .d-chips .set-chip");
    expect(controlsCss).toContain(".tf-ws .quick-days .chip");
    expect(controlsCss).toContain(".tf-ws .set-chip-x");
    expect(controlsCss).toContain(".tf-ws .seg button");
  });

  it("renders moss-green BrandMark standalone and inside PublicLayout", () => {
    const { rerender, container } = render(<BrandMark size={28} />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("width", "28");
    expect(svg).toHaveAttribute("height", "28");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg?.querySelector("rect")).toHaveAttribute(
      "fill",
      "var(--brand-mark-bg, #1B7A52)",
    );

    rerender(<BrandMark size={32} decorative={false} />);
    expect(screen.getByRole("img", { name: "TaskFlow" })).toHaveAttribute(
      "width",
      "32",
    );

    const { container: layoutContainer } = render(
      <MemoryRouter>
        <PublicLayout>
          <div>Content</div>
        </PublicLayout>
      </MemoryRouter>,
    );
    const brandSvg = layoutContainer.querySelector(".brand-mark svg");
    expect(brandSvg).toHaveAttribute("width", "28");
    expect(brandSvg?.querySelector("rect")).toHaveAttribute(
      "fill",
      "var(--brand-mark-bg, #1B7A52)",
    );
  });
});
