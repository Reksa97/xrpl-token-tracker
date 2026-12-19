import { describe, expect, it } from "vitest";
import {
  addLedgerAmounts,
  normalizeLedgerAmount,
  parseLedgerAmount,
} from "./amount.ts";

describe("ledger amounts", () => {
  it("normalizes decimals and rippled scientific notation", () => {
    expect(normalizeLedgerAmount("  12.50 ")).toBe("12.5");
    expect(normalizeLedgerAmount("1e2")).toBe("100");
    expect(normalizeLedgerAmount("1.5e1")).toBe("15");
    expect(normalizeLedgerAmount("-4000000000000000e-26")).toBe("-0.00000000004");
    expect(normalizeLedgerAmount("00.10")).toBe("0.1");
    expect(normalizeLedgerAmount("-0")).toBe("0");
    expect(parseLedgerAmount("-4000000000000000e-26")).toBe(-4e-11);
  });

  it("rejects partial, hex, and non-finite text", () => {
    for (const value of ["", "  ", "12abc", "1.2.3", "0x10", "Infinity", "NaN", "--1", "1e", "1e+97"]) {
      expect(parseLedgerAmount(value)).toBeUndefined();
    }
  });

  it("adds decimals exactly before they become binary floats", () => {
    expect(addLedgerAmounts("0.1", "0.2")).toBe("0.3");
    expect(addLedgerAmounts("50000", "20000")).toBe("70000");
    expect(addLedgerAmounts("1e2", "0.5")).toBe("100.5");
    expect(addLedgerAmounts("5", "-2")).toBe("3");
    expect(addLedgerAmounts("1", "-1")).toBe("0");
    expect(addLedgerAmounts("12abc", "1")).toBeUndefined();
    expect(parseLedgerAmount(addLedgerAmounts("0.1", "0.2") ?? "")).toBe(0.3);
  });

  it("accepts a leading sign, a leading dot, and the exponent bounds", () => {
    expect(normalizeLedgerAmount("+12.50")).toBe("12.5");
    expect(normalizeLedgerAmount(".5")).toBe("0.5");
    expect(normalizeLedgerAmount("5.")).toBe("5");
    expect(normalizeLedgerAmount("-.5")).toBe("-0.5");
    expect(normalizeLedgerAmount("1E-2")).toBe("0.01");
    expect(normalizeLedgerAmount("1e+2")).toBe("100");
    expect(normalizeLedgerAmount("  +0.0 ")).toBe("0");
    expect(normalizeLedgerAmount("1e+96")).toBe(`1${"0".repeat(96)}`);
    expect(parseLedgerAmount("+.25")).toBe(0.25);
    expect(parseLedgerAmount("1e-96")).toBe(1e-96);
    expect(addLedgerAmounts("1.50", "0.5")).toBe("2");
    expect(addLedgerAmounts("-0.1", "-0.2")).toBe("-0.3");
    expect(addLedgerAmounts(" 1 ", "2")).toBe("3");
    expect(addLedgerAmounts("1", "12abc")).toBeUndefined();
    expect(addLedgerAmounts("", "1")).toBeUndefined();
  });

  it("rejects amounts that are too long or too extreme", () => {
    expect(parseLedgerAmount("1".repeat(41))).toBeUndefined();
    expect(parseLedgerAmount("1".repeat(40))).toBe(Number("1".repeat(40)));
    expect(parseLedgerAmount("1e-97")).toBeUndefined();
    expect(parseLedgerAmount("1e+")).toBeUndefined();
    expect(normalizeLedgerAmount(".")).toBeUndefined();
  });

  it("keeps exponent and scale edges exact, and rejects a non-finite chart value", () => {
    expect(normalizeLedgerAmount("1e-96")).toBe(`0.${"0".repeat(95)}1`);
    expect(normalizeLedgerAmount("-1.20e+2")).toBe("-120");
    expect(normalizeLedgerAmount("000")).toBe("0");
    expect(parseLedgerAmount("1e96")).toBe(1e96);
    expect(addLedgerAmounts("1.25", "2.75")).toBe("4");
    expect(addLedgerAmounts("1e-2", "2e-2")).toBe("0.03");
    expect(addLedgerAmounts("1e96", "1")).toBe(`1${"0".repeat(95)}1`);
    expect(addLedgerAmounts("1e+97", "1")).toBeUndefined();
  });
});
