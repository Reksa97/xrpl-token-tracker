import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  darkTheme,
  lightTheme,
  themeVariableNames,
  type ThemeColors,
} from "./theme.ts";

const stylesheet = readFileSync(new URL("./index.css", import.meta.url), "utf8");
const lightStart = stylesheet.indexOf("prefers-color-scheme: light");
const darkCss = stylesheet.slice(0, lightStart);
const lightCss = stylesheet.slice(lightStart);

function properties(css: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of css.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})/g)) {
    const name = match[1];
    const color = match[2];
    if (!name || !color) continue;
    found.set(name, color.toLowerCase());
  }
  return found;
}

const textKeys = ["text", "muted", "link", "error"] as const;
const lineKeys = ["focus", "border", "median", "average", "highlight"] as const;

function expectTheme(theme: ThemeColors, css: string) {
  const declared = properties(css);
  for (const [key, variable] of Object.entries(themeVariableNames)) {
    expect(declared.get(variable), variable).toBe(theme[key as keyof typeof themeVariableNames]);
  }
  theme.holders.forEach((color, index) => {
    expect(declared.get(`--holder-${index}`)).toBe(color);
    expect(contrastRatio(color, theme.bg)).toBeGreaterThanOrEqual(3);
  });
  for (const key of textKeys) {
    expect(contrastRatio(theme[key], theme.bg), key).toBeGreaterThanOrEqual(4.5);
  }
  expect(contrastRatio(theme.tooltipText, theme.tooltipBg)).toBeGreaterThanOrEqual(4.5);
  for (const key of lineKeys) {
    expect(contrastRatio(theme[key], theme.bg), key).toBeGreaterThanOrEqual(3);
  }
}

describe("theme contrast", () => {
  it("matches the black and white reference ratios", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });

  it("keeps dark-scheme text at 4.5:1 and lines at 3:1", () => {
    expectTheme(darkTheme, darkCss);
  });

  it("keeps light-scheme text at 4.5:1 and lines at 3:1", () => {
    expectTheme(lightTheme, lightCss);
  });
});
