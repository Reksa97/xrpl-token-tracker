import { describe, expect, it } from "vitest";
import { ledgerIndexFromFilename, prefixedJsonFiles } from "./files.ts";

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
      "ellis-10.json",
      "ellis-2.json",
    ]);
  });

  it("reads a ledger index from a snapshot name", () => {
    expect(ledgerIndexFromFilename("ellis-92453897.json", "ellis")).toBe(
      92453897,
    );
    expect(ledgerIndexFromFilename("notes.json", "ellis")).toBeUndefined();
  });
});
