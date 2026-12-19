import { describe, expect, it } from "vitest";
import { buildHolders, holderBalance, parseHolders } from "./holders.ts";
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

  it("parses rippled scientific notation and keeps a real zero", () => {
    const holders = buildHolders([
      {
        timestamp: "2024-02-01T00:00:00.000Z",
        lines: [
          { account: "rDust", balance: "-4000000000000000e-26" },
          { account: "rZero", balance: "0" },
          { account: "rDup", balance: "-10" },
          { account: "rDup", balance: "-4" },
        ],
      },
    ]);

    expect(holders.accounts.rDust?.now).toBe(4e-11);
    expect(holders.accounts.rZero?.now).toBe(0);
    expect(holders.accounts.rDup).toMatchObject({ now: 4, maxHoldings: 10 });
  });

  it("uses the latest timestamp when snapshots arrive out of order", () => {
    const holders = buildHolders([...snapshots].reverse());
    expect(holders.timestamps).toEqual([
      "2024-01-01T00:00:00.000Z",
      "2024-01-02T00:00:00.000Z",
    ]);
    expect(holders.accounts.rA?.now).toBe(6);
    expect(holders.endTimestamp).toBe("2024-01-02T00:00:00.000Z");
  });

  it("rejects a partial balance, a missing timestamp, and missing lines", () => {
    expect(() =>
      buildHolders([
        { timestamp: "2024-01-01T00:00:00.000Z", lines: [{ account: "rA", balance: "12abc" }] },
      ]),
    ).toThrow(/Invalid ledger balance/);
    expect(() => buildHolders([{ lines: [] }])).toThrow(/missing a timestamp/);
    expect(() =>
      buildHolders([{ timestamp: "2024-01-01T00:00:00.000Z", lines: undefined as never }]),
    ).toThrow(/missing trust lines/);
    expect(buildHolders([])).toEqual({ timestamps: [], accounts: {} });
  });

  it("rejects a broken snapshot before it mixes balances", () => {
    expect(() => buildHolders([null as unknown as LedgerSnapshot])).toThrow(
      /Snapshot 1 is not an object/,
    );
    expect(() =>
      buildHolders([{ timestamp: "   ", lines: [] }]),
    ).toThrow(/missing a timestamp/);
    expect(() =>
      buildHolders([
        {
          timestamp: "2024-01-01T00:00:00.000Z",
          lines: [{ account: "", balance: "-1" }],
        },
      ]),
    ).toThrow(/missing an account/);
    expect(() =>
      buildHolders([
        {
          timestamp: "2024-01-01T00:00:00.000Z",
          lines: [{ account: "rA", balance: 1 as unknown as string }],
        },
      ]),
    ).toThrow(/missing a balance for rA/);
    expect(() =>
      buildHolders([
        {
          timestamp: "2024-01-01T00:00:00.000Z",
          lines: [null as unknown as LedgerSnapshot["lines"][number]],
        },
      ]),
    ).toThrow(/missing an account/);

    const huge = "x".repeat(90);
    expect(() => holderBalance(huge)).toThrow(
      new RegExp(`Invalid ledger balance "${"x".repeat(80)}…"`),
    );
    expect(holderBalance("0")).toBe(0);
    expect(holderBalance("-0")).toBe(0);
  });

  it("keeps one timestamp when two snapshots share it, and records an empty snapshot", () => {
    const timestamp = "2024-04-01T00:00:00.000Z";
    const holders = buildHolders([
      { timestamp, lines: [{ account: "rA", balance: "-10" }] },
      {
        timestamp,
        lines: [
          { account: "rA", balance: "-4" },
          { account: "rB", balance: "-1" },
        ],
      },
      { timestamp: "2024-05-01T00:00:00.000Z", lines: [] },
    ]);

    expect(holders.timestamps).toEqual([timestamp, "2024-05-01T00:00:00.000Z"]);
    expect(holders.accounts.rA).toMatchObject({
      maxHoldings: 10,
      now: 0,
      [timestamp]: 4,
    });
    expect(holders.accounts.rB).toMatchObject({ now: 0, maxHoldings: 1, [timestamp]: 1 });
    expect(holders.endTimestamp).toBe("2024-05-01T00:00:00.000Z");
  });
});

describe("parseHolders", () => {
  it("accepts a published holders file and keeps finite balances", () => {
    const holders = parseHolders({
      startTimestamp: "2024-01-01T00:00:00.000Z",
      endTimestamp: "2024-01-02T00:00:00.000Z",
      timestamps: ["2024-01-01T00:00:00.000Z", "2024-01-02T00:00:00.000Z"],
      accounts: {
        rA: { now: 4, maxHoldings: 10, "2024-01-01T00:00:00.000Z": 10 },
      },
    });
    expect(holders.accounts.rA).toMatchObject({ now: 4, maxHoldings: 10 });
    expect(holders.startTimestamp).toBe("2024-01-01T00:00:00.000Z");
  });

  it("rejects a missing account map, a non-numeric balance, and a blank timestamp", () => {
    expect(() => parseHolders(null)).toThrow(/not an object/);
    expect(() => parseHolders({ timestamps: [] })).toThrow(/missing accounts/);
    expect(() => parseHolders({ accounts: [] , timestamps: [] })).toThrow(/missing accounts/);
    expect(() => parseHolders({ accounts: {}, timestamps: "nope" })).toThrow(/missing timestamps/);
    expect(() => parseHolders({ accounts: {}, timestamps: [" "] })).toThrow(/invalid timestamp/);
    expect(() =>
      parseHolders({ accounts: { rA: { now: "4" } }, timestamps: [] }),
    ).toThrow(/invalid balance for rA/);
    expect(() =>
      parseHolders({ accounts: { rA: { now: Number.NaN } }, timestamps: [] }),
    ).toThrow(/invalid balance for rA/);
    expect(() => parseHolders({ accounts: { "": { now: 1 } }, timestamps: [] })).toThrow(
      /empty account/,
    );
    expect(() => parseHolders({ accounts: { rA: null }, timestamps: [] })).toThrow(
      /invalid account rA/,
    );
  });
});
