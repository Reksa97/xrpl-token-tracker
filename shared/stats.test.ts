import { describe, expect, it } from "vitest";
import {
  buildChartData,
  calculateAverage,
  calculateMedian,
  amountRangeState,
  filterAction,
  filterAddresses,
  formatTokenAmount,
  getColorFromAddress,
  getSupply,
  initialSelection,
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
    expect(validateAmountRange("0x10", "")).toBe("Invalid minimum number");
    expect(validateAmountRange("Infinity", "2")).toBe("Invalid minimum number");
    expect(validateAmountRange("1", "1.2.3")).toBe("Invalid maximum number");
    expect(parseOptionalAmount("")).toBeUndefined();
    expect(parseOptionalAmount(" 12.5 ")).toBe(12.5);
    expect(parseOptionalAmount("0")).toBe(0);
    expect(parseOptionalAmount("nope")).toBeUndefined();
    expect(parseOptionalAmount("0x10")).toBeUndefined();
    const reversed = amountRangeState("5", "5");
    expect(reversed.minInvalid).toBe(true);
    expect(reversed.maxInvalid).toBe(true);
    expect(amountRangeState("nope", "3").maxInvalid).toBe(false);
    expect(amountRangeState("1", "x").minInvalid).toBe(false);
  });

  it("keeps a stable color in the green range", () => {
    const color = getColorFromAddress("rLarge");
    expect(color).toBe(getColorFromAddress("rLarge"));
    expect(color).toMatch(/^hsl\(1[2-7]\d, 70%, 50%\)$/);
    expect(getColorFromAddress("")).toBe("hsl(120, 70%, 50%)");
  });

  it("formats billions with a B and leaves non-finite values blank", () => {
    expect(formatTokenAmount(1_500_000_000)).toBe("1.5B");
    expect(formatTokenAmount(Number.NaN)).toBe("");
  });

  it("picks the initial addresses and decides when a filter edit applies", () => {
    const many: Holders["accounts"] = {};
    for (let index = 0; index < 12; index++) {
      many[`r${index}`] = { now: index, maxHoldings: index };
    }
    expect(initialSelection(many, "")).toEqual(
      ["r11", "r10", "r9", "r8", "r7", "r6", "r5", "r4", "r3", "r2"],
    );
    expect(initialSelection(many, "r0")).toContain("r0");
    expect(initialSelection(many, "rMissing")).not.toContain("rMissing");
    expect(filterAction("", "", "", "")).toBe("ignore");
    expect(filterAction("", "", "0", "")).toBe("apply");
    expect(filterAction("10", "20", "10", "")).toBe("apply");
    expect(filterAction("10", "", "", "")).toBe("restore");
  });

  it("keeps the input order and treats a missing balance as outside a bound", () => {
    const values = [4, 1, 3, 2];
    expect(calculateMedian(values)).toBe(2.5);
    expect(values).toEqual([4, 1, 3, 2]);
    expect(calculateMedian([-1, 0, 4])).toBeUndefined();
    expect(calculateAverage([])).toBeUndefined();
    expect(formatTokenAmount(Number.POSITIVE_INFINITY)).toBe("");
    expect(formatTokenAmount(-1500)).toBe("−1.5k");

    const accounts: Holders["accounts"] = {
      rMissing: { maxHoldings: 5 },
      rOk: { now: 3, maxHoldings: 3 },
    };
    expect(filterAddresses(accounts, 1, undefined, false)).toEqual(["rOk"]);
    expect(filterAddresses(accounts, undefined, undefined, false).sort()).toEqual([
      "rMissing",
      "rOk",
    ]);
    expect(filterAddresses(accounts, undefined, 10, true)).toEqual(["rMissing", "rOk"]);
    expect(sortAddresses({
      a: { maxHoldings: 1 },
      b: { maxHoldings: 5 },
    })).toEqual(["b", "a"]);
    expect(sortAddresses({
      a: { now: 1, maxHoldings: 1 },
      b: { now: 1, maxHoldings: 1 },
    })).toEqual(["a", "b"]);

    const rows = buildChartData({ timestamps: ["t"], accounts: { rA: { now: 1 } } });
    expect(rows[0]).toMatchObject({ rA: 0, median: undefined, average: undefined });
    expect(amountRangeState("", "")).toEqual({
      message: "",
      minInvalid: false,
      maxInvalid: false,
    });
    expect(filterAction("nope", "", "", "")).toBe("ignore");
    expect(filterAction("10", "", "nope", "")).toBe("restore");
    expect(initialSelection(holders.accounts, "rLarge", 1)).toEqual(["rLarge"]);
    expect(topHolderEntries([
      { dataKey: "rA", value: "10" },
      { dataKey: "rB", value: "2" },
      { dataKey: "average", value: "100" },
    ], 1).map((entry) => entry.dataKey)).toEqual(["rA"]);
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

  it("treats equal bounds as exclusive and accepts a scientific amount", () => {
    expect(filterAddresses(holders.accounts, 4, undefined, false)).toEqual(["rLarge"]);
    expect(filterAddresses(holders.accounts, undefined, 4, false)).toEqual(["rEmpty"]);
    expect(filterAddresses(holders.accounts, 4, 40, false)).toEqual([]);
    expect(validateAmountRange("1e1", "1e2")).toBe("");
    expect(parseOptionalAmount("1e1")).toBe(10);
    expect(amountRangeState("1e1", "1e1").message).toBe("Minimum must be less than maximum");
    expect(filterAction("1e1", "", "", "")).toBe("restore");
    expect(calculateAverage([5])).toBe(5);
    expect(calculateMedian([1, 2, 3, 4])).toBe(2.5);
  });
});
