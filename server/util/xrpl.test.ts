import type { Client } from "xrpl";
import { describe, expect, it } from "vitest";
import type { LedgerClient } from "./xrpl.ts";
import { RetryableError } from "./retry.ts";
import {
  assertReadOnlyCommand,
  fetchTrustLines,
  getLedgerIndexData,
  getLedgerIndexTime,
  isLedgerMissing,
  isRetryableXrplError,
  ledgerCloseDate,
  ledgerResult,
  readOnlyRequest,
  toLedgerClient,
  xrplErrorCode,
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
    expect(isLedgerMissing(null)).toBe(false);
    expect(isLedgerMissing({ data: { error: "ledgerNotFound" } })).toBe(true);
    expect(xrplErrorCode(null)).toBeUndefined();
    expect(xrplErrorCode("tooBusy")).toBeUndefined();
    expect(xrplErrorCode({ data: null })).toBeUndefined();
    expect(xrplErrorCode({ data: { error: "" } })).toBeUndefined();
    expect(xrplErrorCode({ data: { error: 1 } })).toBeUndefined();
    expect(xrplErrorCode({ data: { error: "tooBusy" } })).toBe("tooBusy");
  });

  it("retries busy servers and disconnects, not missing ledgers or bad responses", () => {
    expect(isRetryableXrplError(xrplError("tooBusy", "Server is too busy."))).toBe(true);
    for (const code of ["noNetwork", "timeout", "slowDown", "disconnected", "serverBusy"]) {
      expect(isRetryableXrplError(xrplError(code))).toBe(true);
    }
    for (const name of [
      "NotConnectedError",
      "DisconnectedError",
      "TimeoutError",
      "RippledNotInitializedError",
      "ConnectionError",
    ]) {
      const error = new Error("down");
      error.name = name;
      expect(isRetryableXrplError(error)).toBe(true);
    }
    expect(isRetryableXrplError(new RetryableError("again"))).toBe(true);
    const timeout = new Error("timed out");
    timeout.name = "TimeoutError";
    expect(isRetryableXrplError(timeout)).toBe(true);
    expect(isRetryableXrplError(xrplError("ledgerNotFound", "missing"))).toBe(false);
    const format = new Error("bad shape");
    format.name = "ResponseFormatError";
    expect(isRetryableXrplError(format)).toBe(false);
    expect(isRetryableXrplError("tooBusy")).toBe(false);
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
    expect(() => assertReadOnlyCommand(undefined)).toThrow(/Refusing to send XRPL command/);
    expect(() => assertReadOnlyCommand(1)).toThrow(/"1"/);
    expect(assertReadOnlyCommand("account_lines")).toBeUndefined();
    expect(assertReadOnlyCommand("ledger")).toBeUndefined();
    expect(assertReadOnlyCommand("account_tx")).toBeUndefined();
    expect(calls).toEqual([]);

    const transportCalls: unknown[] = [];
    const adapted = toLedgerClient({
      request: async (request) => {
        transportCalls.push(request);
        return { result: { ledger_index: 1 } };
      },
    } as Pick<Client, "request">);
    await expect(adapted.request({ command: "submit" })).rejects.toThrow(/Refusing/);
    await expect(adapted.request({ command: "ledger", ledger_index: 1 })).resolves.toMatchObject({
      result: { ledger_index: 1 },
    });
    expect(transportCalls).toEqual([{ command: "ledger", ledger_index: 1 }]);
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

  it("pages trust lines on one pinned ledger", async () => {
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
    expect(() => ledgerResult({ result: [] }, "Ledger")).toThrow(/Ledger response is empty/);

    const undated: LedgerClient = {
      request: async () => ({ result: { ledger_index: 4, ledger: {} } }),
    };
    await expect(getLedgerIndexData(undated, 4)).rejects.toThrow(/missing a close time/);
    const fractional: LedgerClient = {
      request: async () => ({
        result: { ledger_index: 4.5, ledger: { close_time: 0 } },
      }),
    };
    await expect(getLedgerIndexData(fractional, 4)).rejects.toThrow(/missing a ledger index/);

    const dated: LedgerClient = {
      request: async () => ({
        result: { ledger_index: 4, ledger: { close_time: 0 } },
      }),
    };
    await expect(getLedgerIndexTime(dated, 4)).resolves.toEqual(new Date("2000-01-01T00:00:00.000Z"));
  });

  it("stops trust-line pages on an empty marker, a repeated marker, or a moved ledger", async () => {
    const stopped: LedgerClient = {
      request: async () => ({
        result: { ledger_index: 5, marker: null, lines: [{ account: "rA", balance: "-1" }] },
      }),
    };
    await expect(fetchTrustLines(stopped, "rIssuer", 5)).resolves.toMatchObject({
      ledgerIndex: 5,
      lines: [{ account: "rA", balance: "-1" }],
    });

    const blankMarker: LedgerClient = {
      request: async () => ({ result: { ledger_index: 5, marker: "", lines: [] } }),
    };
    await expect(fetchTrustLines(blankMarker, "rIssuer", 5)).resolves.toMatchObject({
      lines: [],
    });

    const missingLines: LedgerClient = {
      request: async () => ({ result: { ledger_index: 5, lines: "nope" } }),
    };
    await expect(fetchTrustLines(missingLines, "rIssuer", 5)).rejects.toThrow(/missing trust lines/);

    const repeated: LedgerClient = {
      request: async () => ({ result: { ledger_index: 5, marker: "m", lines: [] } }),
    };
    await expect(fetchTrustLines(repeated, "rIssuer", 5)).rejects.toThrow(/repeated marker/);

    let page = 0;
    const moved: LedgerClient = {
      request: async () => {
        page += 1;
        return {
          result: {
            ledger_index: page === 1 ? 5 : 6,
            marker: "next",
            lines: [],
          },
        };
      },
    };
    await expect(fetchTrustLines(moved, "rIssuer", 5)).rejects.toThrow(
      /Trust line page returned ledger 6, expected 5/,
    );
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

  it("retries tooBusy until the attempts run out, and never retries a missing ledger", async () => {
    const delays: number[] = [];
    let busyCalls = 0;
    const busy: LedgerClient = {
      request: async () => {
        busyCalls += 1;
        throw xrplError("tooBusy", "Server is too busy.");
      },
    };
    await expect(
      getLedgerIndexData(busy, 10, {
        sleep: async (ms) => {
          delays.push(ms);
        },
      }),
    ).rejects.toThrow(/too busy/i);
    expect(busyCalls).toBe(4);
    expect(delays).toEqual([200, 500, 1000]);

    let missingCalls = 0;
    const missing: LedgerClient = {
      request: async () => {
        missingCalls += 1;
        throw xrplError("ledgerNotFound", "The ledger does not exist.");
      },
    };
    await expect(
      fetchTrustLines(missing, "rIssuer", 10, { sleep: async () => undefined }),
    ).rejects.toThrow(/does not exist/);
    expect(missingCalls).toBe(1);
  });
});
