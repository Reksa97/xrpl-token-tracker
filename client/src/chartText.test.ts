import { describe, expect, it } from "vitest";
import { formatDate } from "../../shared/datetime.ts";
import { formatTokenAmount, type ChartRow } from "../../shared/stats.ts";
import { chartDescription, plottedSeries, summarizeSeries } from "./chartText.ts";

const rows: ChartRow[] = [
  { timestamp: "2024-06-01T00:00:00.000Z", median: 2, average: 4, rAlpha: 10 },
  { timestamp: "2024-07-01T00:00:00.000Z", median: 6, average: 8, rAlpha: 1 },
];

describe("chart text", () => {
  it("describes the plotted lines and the snapshot range", () => {
    const text = chartDescription({
      token: "parry",
      start: rows[0].timestamp,
      end: rows[1].timestamp,
      snapshotCount: rows.length,
      selectedCount: 1,
      showMedian: true,
      showAverage: true,
    });
    expect(text).toContain("PARRY holder balances");
    expect(text).toContain(formatDate(new Date(rows[0].timestamp), "dd.MM.yyyy"));
    expect(text).toContain(formatDate(new Date(rows[1].timestamp), "dd.MM.yyyy"));
    expect(text).toContain("2 snapshots");
    expect(text).toContain("the median and the average of positive balances, and 1 selected address");
    expect(text).toContain("The table lists each plotted series");
  });

  it("summarizes the start, end, lowest, and highest of each series", () => {
    const series = plottedSeries({
      showMedian: true,
      showAverage: false,
      addresses: ["rAlpha"],
    });
    expect(series.map((item) => item.label)).toEqual(["Median", "rAlpha"]);
    const [median, alpha] = summarizeSeries(rows, series);
    expect(median).toMatchObject({
      label: "Median",
      start: formatTokenAmount(2),
      end: formatTokenAmount(6),
      lowest: formatTokenAmount(2),
      highest: formatTokenAmount(6),
    });
    expect(alpha).toMatchObject({
      start: formatTokenAmount(10),
      end: formatTokenAmount(1),
      lowest: formatTokenAmount(1),
      highest: formatTokenAmount(10),
    });
  });

  it("marks a series with no numbers as unavailable", () => {
    const [missing] = summarizeSeries(rows, [{ id: "rMissing", label: "rMissing" }]);
    expect(missing).toMatchObject({ start: "n/a", end: "n/a", lowest: "n/a", highest: "n/a" });
  });
});
