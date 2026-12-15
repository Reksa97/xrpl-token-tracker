import { describe, expect, it } from "vitest";
import { buildHolders, holderBalance } from "./holders.ts";
import type { LedgerSnapshot } from "./types.ts";

describe("buildHolders", () => {
  const snapshots: LedgerSnapshot[] = [
    {
      timestamp: "2024-01-01T00:00:00.000Z",
      lines: [
        { account: "rA", balance: "-10" },
        { account: "rB", balance: "-4" },
        { account: "rC", balance: "2" },
      ],
    },
    {
      timestamp: "2024-01-02T00:00:00.000Z",
      lines: [
        { account: "rA", balance: "-6" },
        { account: "rC", balance: "0" },
      ],
    },
  ];

  it("turns issuer balances into holder balances", () => {
    expect(holderBalance("-12.5")).toBe(12.5);
    expect(holderBalance("3")).toBe(-3);
  });

  it("fills gaps, tracks the peak, and marks the latest balance as now", () => {
    const holders = buildHolders(snapshots);

    expect(holders.startTimestamp).toBe("2024-01-01T00:00:00.000Z");
    expect(holders.endTimestamp).toBe("2024-01-02T00:00:00.000Z");
    expect(holders.timestamps).toEqual([
      "2024-01-01T00:00:00.000Z",
      "2024-01-02T00:00:00.000Z",
    ]);

    expect(holders.accounts.rA).toMatchObject({
      maxHoldings: 10,
      now: 6,
      "2024-01-01T00:00:00.000Z": 10,
      "2024-01-02T00:00:00.000Z": 6,
    });
    expect(holders.accounts.rB).toMatchObject({
      maxHoldings: 4,
      now: 0,
      "2024-01-02T00:00:00.000Z": 0,
    });
    expect(holders.accounts.rC).toMatchObject({
      maxHoldings: 0,
      now: 0,
      "2024-01-01T00:00:00.000Z": -2,
      "2024-01-02T00:00:00.000Z": 0,
    });
  });
});
