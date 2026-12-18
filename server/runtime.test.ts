import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { isDirectRun } from "./runtime.ts";

describe("isDirectRun", () => {
  it("matches only the resolved entry URL", () => {
    const entry = process.argv[1];
    expect(entry).toBeTruthy();
    if (!entry) return;
    const entryUrl = pathToFileURL(path.resolve(entry)).href;
    expect(isDirectRun(entryUrl)).toBe(true);
    expect(isDirectRun("file:///tmp/other.ts")).toBe(false);

    process.argv[1] = "";
    try {
      expect(isDirectRun(entryUrl)).toBe(false);
    } finally {
      process.argv[1] = entry;
    }
  });
});
