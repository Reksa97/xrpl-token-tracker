import { describe, expect, it } from "vitest";
import type { LedgerClient } from "./xrpl.ts";
import {
  assertReadOnlyCommand,
  fetchTrustLines,
  getLedgerIndexData,
  isLedgerMissing,
  isRetryableXrplError,
  ledgerCloseDate,
  ledgerResult,
  readOnlyRequest,
} from "./xrpl.ts";

function xrplError(code: string, message = code, name = "RippledError"): Error {
  const error = new Error(message);
  error.name = name;
  return Object.assign(error, { data: { error: code } });
}

describe("ledgerCloseDate", () => {
  it("converts the Ripple epoch without opening a connection", () => {
    expect(ledgerCloseDate(0).toISOString()).toBe("2000-01-01T00:00:00.000Z");
    expect(ledgerCloseDate(784447410).toISOString()).toBe(
      "2024-11-09T06:03:30.000Z",
    );
  });
});

describe("XRPL errors", () => {
  it("recognises a missing ledger from the error code or the message", () => {
    expect(isLedgerMissing(xrplError("ledgerNotFound", "The ledger does not exist."))).toBe(true);
    expect(isLedgerMissing(xrplError("lgrNotFound", "missing"))).toBe(true);
    expect(isLedgerMissing(new Error("server said ledgerNotFound"))).toBe(true);
    expect(isLedgerMissing(xrplError("actNotFound", "Account not found."))).toBe(false);
  });

  it("retries busy servers and disconnects, not missing ledgers or bad responses", () => {
    expect(isRetryableXrplError(xrplError("tooBusy", "Server is too busy."))).toBe(true);
    const timeout = new Error("timed out");
    timeout.name = "TimeoutError";
    expect(isRetryableXrplError(timeout)).toBe(true);
    expect(isRetryableXrplError(xrplError("ledgerNotFound", "missing"))).toBe(false);
    const format = new Error("bad shape");
    format.name = "ResponseFormatError";
    expect(isRetryableXrplError(format)).toBe(false);
  });
});

describe("read-only requests", () => {
  it("refuses a command that could submit or change the ledger", async () => {
    const calls: unknown[] = [];
    const client: LedgerClient = {
      request: async (request) => {
        calls.push(request);
        return { result: {} };
      },
    };

    await expect(readOnlyRequest(client, { command: "submit" })).rejects.toThrow(
      /Refusing to send XRPL command/,
    );
    expect(assertReadOnlyCommand("account_lines")).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it("retries tooBusy and then returns the ledger", async () => {
    const delays: number[] = [];
    let attempts = 0;
    const client: LedgerClient = {
      request: async () => {
        attempts += 1;
        if (attempts === 1) throw xrplError("tooBusy", "Server is too busy to process this request.");
        return {
          result: {
            ledger_index: 10,
            ledger: { close_time: 784447410 },
          },
        };
      },
    };

    const info = await getLedgerIndexData(client, 10, {
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    expect(info.index).toBe(10);
    expect(info.date.toISOString()).toBe("2024-11-09T06:03:30.000Z");
    expect(attempts).toBe(2);
    expect(delays).toEqual([200]);
  });

  it("pages trust lines on one pinned ledger and stops on a repeated marker", async () => {
    const calls: Record<string, unknown>[] = [];
    const client: LedgerClient = {
      request: async (request) => {
        calls.push(request);
        if (!request.marker) {
          return {
            result: {
              account: "rIssuer",
              ledger_index: 50,
              marker: "page-2",
              lines: [{ account: "rA", balance: "-1" }],
            },
          };
        }
        return {
          result: {
            ledger_index: 50,
            lines: [{ account: "rB", balance: "-2" }],
          },
        };
      },
    };

    const page = await fetchTrustLines(client, "rIssuer", "validated", {
      sleep: async () => undefined,
    });
    expect(page.ledgerIndex).toBe(50);
    expect(page.lines).toHaveLength(2);
    expect(calls[0]).toMatchObject({ command: "account_lines", ledger_index: "validated" });
    expect(calls[1]).toMatchObject({
      command: "account_lines",
      ledger_index: 50,
      marker: "page-2",
    });
  });

  it("rejects an empty response without retrying it", async () => {
    let calls = 0;
    const missing: LedgerClient = {
      request: async () => {
        calls += 1;
        return { result: undefined as unknown as Record<string, unknown> };
      },
    };
    await expect(
      fetchTrustLines(missing, "rIssuer", 1, { sleep: async () => undefined }),
    ).rejects.toThrow(/account_lines response is empty/);
    expect(() => ledgerResult(undefined, "Ledger")).toThrow(/Ledger response is empty/);
    expect(calls).toBe(1);

    const blank: LedgerClient = {
      request: async () => ({ result: {} }),
    };
    await expect(
      getLedgerIndexData(blank, "validated", { sleep: async () => undefined }),
    ).rejects.toThrow(/missing a ledger index/);
    await expect(
      fetchTrustLines(blank, "rIssuer", "validated", { sleep: async () => undefined }),
    ).rejects.toThrow(/missing a ledger index/);
  });

  it("stops when pagination passes the page limit", async () => {
    let page = 0;
    const client: LedgerClient = {
      request: async () => {
        page += 1;
        return {
          result: {
            ledger_index: 7,
            marker: `m${page}`,
            lines: [],
          },
        };
      },
    };

    await expect(
      fetchTrustLines(client, "rIssuer", 7, { maxPages: 2, sleep: async () => undefined }),
    ).rejects.toThrow(/page limit/);
    expect(page).toBe(2);
  });
});
