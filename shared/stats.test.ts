import { describe, expect, it } from "vitest";
import {
  buildChartData,
  calculateAverage,
  calculateMedian,
  filterAddresses,
  getColorFromAddress,
  getSupply,
  parseOptionalAmount,
  sortAddresses,
  topHolderEntries,
  validateAmountRange,
} from "./stats.ts";
import type { Holders } from "./types.ts";

const holders: Holders = {
  timestamps: ["2024-01-01T00:00:00.000Z", "2024-01-02T00:00:00.000Z"],
  accounts: {
    rSmall: {
      maxHoldings: 10,
      now: 4,
      "2024-01-01T00:00:00.000Z": 10,
      "2024-01-02T00:00:00.000Z": 4,
    },
    rLarge: {
      maxHoldings: 50,
      now: 40,
      "2024-01-01T00:00:00.000Z": 20,
      "2024-01-02T00:00:00.000Z": 40,
    },
    rTied: {
      maxHoldings: 30,
      now: 4,
      "2024-01-01T00:00:00.000Z": 0,
      "2024-01-02T00:00:00.000Z": 4,
    },
    rEmpty: {
      maxHoldings: 0,
      now: 0,
      "2024-01-01T00:00:00.000Z": 0,
      "2024-01-02T00:00:00.000Z": 0,
    },
  },
};

describe("holder statistics", () => {
  it("knows the published supplies", () => {
    expect(getSupply("ellis")).toBe(58_900_000);
    expect(getSupply("parry")).toBe(549_000_000);
    expect(getSupply("other")).toBe(0);
  });

  it("ignores zero and negative balances in the median", () => {
    expect(calculateMedian([0, -5, 10, 30, 20])).toBe(20);
    expect(calculateMedian([8, 2])).toBe(5);
    expect(calculateMedian([8])).toBeUndefined();
    expect(calculateMedian([0, 0])).toBeUndefined();
  });

  it("averages only positive balances", () => {
    expect(calculateAverage([0, -2, 10, 30])).toBe(20);
    expect(calculateAverage([0, -1])).toBeUndefined();
  });

  it("builds one chart row per timestamp", () => {
    const rows = buildChartData(holders);
    expect(rows).toHaveLength(2);
    expect(rows[1]?.median).toBe(4);
    expect(rows[1]?.average).toBe(16);
    expect(rows[1]?.rLarge).toBe(40);
    expect(rows[0]?.rEmpty).toBe(0);
  });

  it("filters current or peak holdings with exclusive bounds", () => {
    expect(filterAddresses(holders.accounts, 5, undefined, false)).toEqual([
      "rLarge",
    ]);
    expect(filterAddresses(holders.accounts, undefined, 10, false).sort()).toEqual(
      ["rEmpty", "rSmall", "rTied"],
    );
    expect(filterAddresses(holders.accounts, 3, 40, false).sort()).toEqual([
      "rSmall",
      "rTied",
    ]);
    expect(filterAddresses(holders.accounts, 10, 40, true)).toEqual(["rTied"]);
    expect(filterAddresses(holders.accounts, undefined, undefined, false)).toHaveLength(
      4,
    );
  });

  it("sorts by current balance and then by peak balance", () => {
    expect(sortAddresses(holders.accounts)).toEqual([
      "rLarge",
      "rTied",
      "rSmall",
      "rEmpty",
    ]);
  });

  it("rejects an empty, reversed, or non-numeric amount range", () => {
    expect(validateAmountRange("", "")).toBe("");
    expect(validateAmountRange("10", "")).toBe("");
    expect(validateAmountRange("nope", "3")).toBe("Invalid minimum number");
    expect(validateAmountRange("1", "x")).toBe("Invalid maximum number");
    expect(validateAmountRange("5", "5")).toBe("Minimum must be less than maximum");
    expect(parseOptionalAmount("")).toBeUndefined();
    expect(parseOptionalAmount(" 12.5 ")).toBe(12.5);
    expect(parseOptionalAmount("nope")).toBeUndefined();
  });

  it("keeps a stable color for an address", () => {
    const color = getColorFromAddress("rLarge");
    expect(color).toBe(getColorFromAddress("rLarge"));
    expect(color).toMatch(/^hsl\(-?\d+, 70%, 50%\)$/);
  });

  it("keeps the ten largest holders in the tooltip", () => {
    const entries = [
      { dataKey: "median", value: 100, name: "median" },
      { dataKey: "average", value: 90, name: "average" },
      { dataKey: "rA", value: 1, name: "rA" },
      { dataKey: "rB", value: 5, name: "rB" },
      { dataKey: "rC", value: 3, name: "rC" },
    ];
    expect(topHolderEntries(entries).map((entry) => entry.dataKey)).toEqual([
      "rB",
      "rC",
      "rA",
    ]);
    expect(topHolderEntries(entries, 1)).toHaveLength(1);
  });
});
