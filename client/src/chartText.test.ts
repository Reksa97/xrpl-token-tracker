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
    const start = rows[0]?.timestamp;
    const end = rows[1]?.timestamp;
    const text = chartDescription({
      token: "parry",
      start,
      end,
      snapshotCount: rows.length,
      selectedCount: 1,
      showMedian: true,
      showAverage: true,
    });
    expect(text).toContain("PARRY holder balances");
    expect(text).toContain(formatDate(new Date(start ?? ""), "dd.MM.yyyy"));
    expect(text).toContain(formatDate(new Date(end ?? ""), "dd.MM.yyyy"));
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

  it("describes a chart with no dates, one snapshot, or no selected addresses", () => {
    expect(
      chartDescription({
        token: "ellis",
        snapshotCount: 1,
        selectedCount: 0,
        showMedian: false,
        showAverage: true,
      }),
    ).toContain("across the stored snapshots. 1 snapshot. The chart plots the average of positive balances.");
    expect(
      chartDescription({
        token: "ellis",
        start: "not-a-date",
        end: rows[1]?.timestamp,
        snapshotCount: 0,
        selectedCount: 2,
        showMedian: false,
        showAverage: false,
      }),
    ).toContain("0 snapshots. The chart plots 2 selected addresses.");

    const [median, average, alpha] = summarizeSeries(
      [
        { timestamp: "a", median: Number.NaN, average: 0, rAlpha: Number.POSITIVE_INFINITY },
        { timestamp: "b", median: 4, average: Number.POSITIVE_INFINITY, rAlpha: 1 },
      ],
      plottedSeries({ showMedian: true, showAverage: true, addresses: ["rAlpha"] }),
    );
    expect(median).toMatchObject({
      start: formatTokenAmount(4),
      end: formatTokenAmount(4),
      lowest: formatTokenAmount(4),
      highest: formatTokenAmount(4),
    });
    expect(average).toMatchObject({
      start: formatTokenAmount(0),
      end: formatTokenAmount(0),
    });
    expect(alpha).toMatchObject({
      start: formatTokenAmount(1),
      end: formatTokenAmount(1),
    });
  });
});
