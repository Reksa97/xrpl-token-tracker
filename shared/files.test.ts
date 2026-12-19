import { describe, expect, it } from "vitest";
import {
  ledgerIndexFromFilename,
  parseLedgerArg,
  prefixedJsonFiles,
} from "./files.ts";

describe("snapshot filenames", () => {
  it("keeps prefixed json files in filename order", () => {
    const entries = [
      { name: "parry-20.json", isFile: () => true },
      { name: "ellis-10.json", isFile: () => true },
      { name: "ellis-2.json", isFile: () => true },
      { name: "ellis-notes.txt", isFile: () => true },
      { name: "ellis-dir", isFile: () => false },
      { name: "other-ellis-3.json", isFile: () => true },
    ];

    expect(prefixedJsonFiles(entries, "ellis")).toEqual([
      "ellis-2.json",
      "ellis-10.json",
    ]);
    expect(
      prefixedJsonFiles(
        [
          { name: "ellis-99999999.json", isFile: () => true },
          { name: "ellis-100000000.json", isFile: () => true },
          { name: "ellis-notes.json", isFile: () => true },
          { name: "ellisx-4.json", isFile: () => true },
        ],
        "ellis",
      ),
    ).toEqual(["ellis-99999999.json", "ellis-100000000.json"]);
  });

  it("reads a ledger index from a snapshot name", () => {
    expect(ledgerIndexFromFilename("ellis-92453897.json", "ellis")).toBe(
      92453897,
    );
    expect(ledgerIndexFromFilename("ellis-010.json", "ellis")).toBe(10);
    expect(ledgerIndexFromFilename("notes.json", "ellis")).toBeUndefined();
    expect(ledgerIndexFromFilename("not-ellis-10.json", "ellis")).toBeUndefined();
    expect(ledgerIndexFromFilename("ellis-10.json.bak", "ellis")).toBeUndefined();
    expect(ledgerIndexFromFilename("ellis-10a.json", "ellis")).toBeUndefined();
  });

  it("accepts ledger 0 and rejects a partial index", () => {
    expect(parseLedgerArg(undefined)).toBeUndefined();
    expect(parseLedgerArg("  ")).toBeUndefined();
    expect(parseLedgerArg("0")).toBe(0);
    expect(parseLedgerArg(" 1500 ")).toBe(1500);
    expect(() => parseLedgerArg("12abc")).toThrow(/Invalid ledger index/);
    expect(() => parseLedgerArg("-5")).toThrow(/Invalid ledger index/);
    expect(parseLedgerArg("01")).toBe(1);
    expect(() => parseLedgerArg("1e2")).toThrow(/Invalid ledger index/);
    expect(() => parseLedgerArg("9007199254740993")).toThrow(/Invalid ledger index/);
  });

  it("escapes a prefix and skips an index that is not a safe integer", () => {
    expect(ledgerIndexFromFilename("a+b-3.json", "a+b")).toBe(3);
    expect(ledgerIndexFromFilename("ab-3.json", "a+b")).toBeUndefined();
    expect(ledgerIndexFromFilename("aXb-3.json", "a+b")).toBeUndefined();
    expect(ledgerIndexFromFilename("ellis-0.json", "ellis")).toBe(0);
    expect(ledgerIndexFromFilename("ellis-9007199254740993.json", "ellis")).toBeUndefined();
    expect(
      prefixedJsonFiles(
        [
          { name: "ellis-9007199254740993.json", isFile: () => true },
          { name: "ellis-2.json", isFile: () => true },
        ],
        "ellis",
      ),
    ).toEqual(["ellis-2.json"]);
    expect(parseLedgerArg("")).toBeUndefined();
    expect(() => parseLedgerArg("+1")).toThrow(/Invalid ledger index/);
    expect(() => parseLedgerArg("1.0")).toThrow(/Invalid ledger index/);
  });
});
