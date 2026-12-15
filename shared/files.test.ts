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
  });
});
