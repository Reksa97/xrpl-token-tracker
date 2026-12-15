import { describe, expect, it } from "vitest";
import { ledgerCloseDate } from "./xrpl.ts";

describe("ledgerCloseDate", () => {
  it("converts the Ripple epoch without opening a connection", () => {
    expect(ledgerCloseDate(0).toISOString()).toBe("2000-01-01T00:00:00.000Z");
    expect(ledgerCloseDate(784447410).toISOString()).toBe(
      "2024-11-09T06:03:30.000Z",
    );
  });
});
