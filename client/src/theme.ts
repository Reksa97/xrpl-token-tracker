/** Colors shared by the stylesheet. Text needs 4.5:1 and lines need 3:1. */
export type ThemeColors = {
  bg: string;
  text: string;
  muted: string;
  link: string;
  error: string;
  focus: string;
  border: string;
  median: string;
  average: string;
  highlight: string;
  tooltipBg: string;
  tooltipText: string;
  holders: readonly string[];
};

export const darkTheme: ThemeColors = {
  bg: "#1c1e22",
  text: "#f4f5f7",
  muted: "#c7c8d1",
  link: "#c9d4ff",
  error: "#ffb3b8",
  focus: "#ffd166",
  border: "#a1a3b0",
  median: "#7dd3fc",
  average: "#fde68a",
  highlight: "#f9a8d4",
  tooltipBg: "#2c3038",
  tooltipText: "#f4f5f7",
  holders: [
    "#e49d8b",
    "#f4c47b",
    "#f4f47b",
    "#c4f47b",
    "#93f47b",
    "#7bf493",
    "#7bf4c4",
    "#7bf4f4",
    "#7bc4f4",
    "#e48be4",
  ],
};

export const lightTheme: ThemeColors = {
  bg: "#ffffff",
  text: "#1a1c1f",
  muted: "#3f4654",
  link: "#1e3a8a",
  error: "#9f1239",
  focus: "#1d4ed8",
  border: "#5c6573",
  median: "#075985",
  average: "#92400e",
  highlight: "#9d174d",
  tooltipBg: "#1f2937",
  tooltipText: "#f8fafc",
  holders: [
    "#841f1f",
    "#84471f",
    "#84701f",
    "#1f7084",
    "#14458f",
    "#0c0c97",
    "#440c97",
    "#701f84",
    "#841f70",
    "#841f47",
  ],
};

export const themeVariableNames = {
  bg: "--bg",
  text: "--text",
  muted: "--muted",
  link: "--link",
  error: "--error",
  focus: "--focus",
  border: "--border",
  median: "--series-median",
  average: "--series-average",
  highlight: "--series-highlight",
  tooltipBg: "--tooltip-bg",
  tooltipText: "--tooltip-text",
} as const;

function channel(hex: string, offset: number): number {
  const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance for a #rrggbb color. */
export function relativeLuminance(hex: string): number {
  const red = channel(hex, 1);
  const green = channel(hex, 3);
  const blue = channel(hex, 5);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG contrast ratio. Order does not matter. */
export function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}
