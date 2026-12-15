import { formatDate } from "../../shared/datetime.ts";
import { formatTokenAmount, type ChartRow } from "../../shared/stats.ts";

export const SELECT_KEYBOARD_HELP =
  "Use the arrow keys to move between addresses. Hold Shift to extend the selection.";

export const CHART_KEYBOARD_HELP =
  "When the chart is focused, the left and right arrow keys move between snapshots.";

export type PlottedSeries = {
  id: string;
  label: string;
};

export type SeriesSummary = {
  id: string;
  label: string;
  start: string;
  end: string;
  lowest: string;
  highest: string;
};

export function plottedSeries(options: {
  showMedian: boolean;
  showAverage: boolean;
  addresses: string[];
}): PlottedSeries[] {
  const series: PlottedSeries[] = [];
  if (options.showMedian) series.push({ id: "median", label: "Median" });
  if (options.showAverage) series.push({ id: "average", label: "Average" });
  for (const address of options.addresses) {
    series.push({ id: address, label: address });
  }
  return series;
}

function seriesValues(rows: ChartRow[], id: string): number[] {
  const values: number[] = [];
  for (const row of rows) {
    const value = row[id];
    if (typeof value === "number" && Number.isFinite(value)) values.push(value);
  }
  return values;
}

function formatPoint(value: number | undefined): string {
  if (value === undefined) return "n/a";
  const formatted = formatTokenAmount(value);
  return formatted === "" ? "n/a" : formatted;
}

/** Start, end, lowest, and highest for each line on the chart. */
export function summarizeSeries(rows: ChartRow[], series: PlottedSeries[]): SeriesSummary[] {
  return series.map((item) => {
    const values = seriesValues(rows, item.id);
    if (values.length === 0) {
      return { ...item, start: "n/a", end: "n/a", lowest: "n/a", highest: "n/a" };
    }
    return {
      ...item,
      start: formatPoint(values[0]),
      end: formatPoint(values[values.length - 1]),
      lowest: formatPoint(Math.min(...values)),
      highest: formatPoint(Math.max(...values)),
    };
  });
}

function joinAnd(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function formatIsoDate(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const formatted = formatDate(new Date(iso), "dd.MM.yyyy");
  return formatted === "" ? undefined : formatted;
}

/** Text alternative for the balance chart. */
export function chartDescription(input: {
  token: string;
  start?: string;
  end?: string;
  snapshotCount: number;
  selectedCount: number;
  showMedian: boolean;
  showAverage: boolean;
}): string {
  const token = input.token.toUpperCase();
  const start = formatIsoDate(input.start);
  const end = formatIsoDate(input.end);
  const range = start && end ? `from ${start} to ${end}` : "across the stored snapshots";
  const summaries = [
    input.showMedian ? "the median" : "",
    input.showAverage ? "the average" : "",
  ].filter(Boolean);
  const addresses = `${input.selectedCount} selected ${
    input.selectedCount === 1 ? "address" : "addresses"
  }`;
  let plotted = addresses;
  if (summaries.length > 0 && input.selectedCount > 0) {
    plotted = `${joinAnd(summaries)} of positive balances, and ${addresses}`;
  } else if (summaries.length > 0) {
    plotted = `${joinAnd(summaries)} of positive balances`;
  }
  const snapshots = `${input.snapshotCount} ${input.snapshotCount === 1 ? "snapshot" : "snapshots"}`;
  return `${token} holder balances ${range}. ${snapshots}. The chart plots ${plotted}. The table lists each plotted series.`;
}
