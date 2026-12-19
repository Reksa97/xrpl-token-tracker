import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultTokenName, isTokenName, LEDGER_PAUSE_MS, runCollector } from "./collector.ts";
import type { LedgerClient } from "./util/xrpl.ts";

const currency = "5041525259000000000000000000000000000000";
const closeTime = 784447410;
const closeIso = "2024-11-09T06:03:30.000Z";

function missingLedger(): Error {
  const error = new Error("The ledger specified by the ledger_index does not exist.");
  error.name = "RippledError";
  return Object.assign(error, { data: { error: "ledgerNotFound" } });
}

function tooBusy(): Error {
  const error = new Error("Server is too busy to process this request.");
  error.name = "RippledError";
  return Object.assign(error, { data: { error: "tooBusy" } });
}

function mockClient(
  handler: (request: Record<string, unknown>) => Record<string, unknown> | Promise<Record<string, unknown>>,
) {
  const calls: Record<string, unknown>[] = [];
  const client: LedgerClient = {
    request: async (request) => {
      calls.push(request);
      return { result: await handler(request) };
    },
  };
  return { client, calls };
}

describe("collector", () => {
  const directories: string[] = [];

  afterEach(async () => {
    await Promise.all(
      directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  async function tempDir(): Promise<string> {
    const directory = await mkdtemp(path.join(tmpdir(), "xrpl-collector-"));
    directories.push(directory);
    return directory;
  }

  function quiet(overrides: Partial<Parameters<typeof runCollector>[0]> = {}) {
    return {
      log: () => undefined,
      error: () => undefined,
      sleep: async () => undefined,
      ...overrides,
    };
  }

  it("chooses parry only when the nft mode omits a token", () => {
    expect(defaultTokenName("nft", undefined)).toBe("parry");
    expect(defaultTokenName("current", undefined)).toBe("ellis");
    expect(defaultTokenName("nft", " ELLIS ")).toBe("ellis");
    expect(isTokenName("ellis")).toBe(true);
    expect(isTokenName("parry")).toBe(true);
    expect(isTokenName("other")).toBe(false);
  });

  it("stores every trust-line page on the pinned ledger", async () => {
    const dataDir = await tempDir();
    let linesCalls = 0;
    const { client, calls } = mockClient(async (request) => {
      if (request.command === "ledger") {
        return { ledger_index: request.ledger_index, ledger: { close_time: closeTime } };
      }
      linesCalls += 1;
      if (linesCalls === 1) throw tooBusy();
      if (!request.marker) {
        return {
          account: "rIssuer",
          ledger_index: 80,
          validated: true,
          marker: "page-2",
          lines: [{ account: "rA", balance: "-10" }],
        };
      }
      return {
        ledger_index: 80,
        lines: [{ account: "rB", balance: "-4000000000000000e-26" }],
      };
    });

    await runCollector({
      ...quiet(),
      client,
      mode: "current",
      tokenName: "ELLIS",
      dataDir,
      publicDir: await tempDir(),
    });

    expect(calls.map((call) => call.command)).toEqual([
      "account_lines",
      "account_lines",
      "account_lines",
      "ledger",
    ]);
    expect(calls[2]).toMatchObject({ ledger_index: 80, marker: "page-2" });
    const written = JSON.parse(await readFile(path.join(dataDir, "ellis-80.json"), "utf8"));
    expect(written.timestamp).toBe(closeIso);
    expect(written.marker).toBeUndefined();
    expect(written.lines).toHaveLength(2);
  });

  it("walks backward from the oldest ledger index, not the lexicographic name", async () => {
    const dataDir = await tempDir();
    const publicDir = await tempDir();
    const snapshot = {
      timestamp: "2024-01-01T00:00:00.000Z",
      lines: [{ account: "rA", balance: "-1" }],
    };
    await writeFile(path.join(dataDir, "ellis-100000000.json"), JSON.stringify(snapshot));
    await writeFile(path.join(dataDir, "ellis-99999999.json"), JSON.stringify(snapshot));

    const { client, calls } = mockClient(async (request) => {
      if (request.command === "ledger") {
        return { ledger_index: request.ledger_index, ledger: { close_time: closeTime } };
      }
      if (request.ledger_index === 99999999) {
        return { ledger_index: 99999999, lines: [{ account: "rA", balance: "-3" }] };
      }
      throw missingLedger();
    });

    await runCollector({
      ...quiet(),
      client,
      mode: "previous",
      tokenName: "ellis",
      dataDir,
      publicDir,
    });

    const lineRequests = calls.filter((call) => call.command === "account_lines");
    expect(lineRequests[0]?.ledger_index).toBe(99999999);
    expect(lineRequests.some((call) => call.ledger_index === 100000000)).toBe(false);
    const holders = JSON.parse(
      await readFile(path.join(publicDir, "ellis-holders.json"), "utf8"),
    );
    expect(holders.accounts.rA.now).toBe(3);
  });

  it("treats ledger 0 as a real start and does not request a negative index", async () => {
    const dataDir = await tempDir();
    const { client, calls } = mockClient(async (request) => {
      if (request.command === "ledger") {
        return { ledger_index: 0, ledger: { close_time: 0 } };
      }
      return { ledger_index: 0, lines: [] };
    });

    await runCollector({
      ...quiet(),
      client,
      mode: "previous",
      tokenName: "ellis",
      startLedger: "0",
      dataDir,
      publicDir: await tempDir(),
    });

    expect(calls.some((call) => typeof call.ledger_index === "number" && call.ledger_index < 0)).toBe(
      false,
    );
    expect(calls[0]).toMatchObject({ command: "account_lines", ledger_index: 0 });
  });

  it("stores the validated ledger when a newer ledger is missing", async () => {
    const dataDir = await tempDir();
    const publicDir = await tempDir();
    await writeFile(
      path.join(dataDir, "parry-1000.json"),
      JSON.stringify({
        timestamp: "2024-01-01T00:00:00.000Z",
        lines: [{ account: "rA", balance: "-2" }],
      }),
    );

    const { client, calls } = mockClient(async (request) => {
      if (request.command === "ledger") {
        const index = request.ledger_index === "validated" ? 9000 : request.ledger_index;
        const close = index === 2500 ? closeTime : closeTime + 100;
        return { ledger_index: index, ledger: { close_time: close } };
      }
      if (request.ledger_index === "validated") {
        return { ledger_index: 9000, lines: [{ account: "rA", balance: "-8" }] };
      }
      if (request.ledger_index === 2500) {
        return { ledger_index: 2500, lines: [{ account: "rA", balance: "-9" }] };
      }
      throw missingLedger();
    });

    await runCollector({
      ...quiet(),
      client,
      mode: "newest",
      tokenName: "parry",
      dataDir,
      publicDir,
    });

    expect(calls.some((call) => call.ledger_index === 4000)).toBe(true);
    const mid = JSON.parse(await readFile(path.join(dataDir, "parry-2500.json"), "utf8"));
    const latest = JSON.parse(await readFile(path.join(dataDir, "parry-9000.json"), "utf8"));
    expect(mid.lines[0].balance).toBe("-9");
    expect(latest.timestamp).not.toBe(mid.timestamp);
    const holders = JSON.parse(await readFile(path.join(publicDir, "parry-holders.json"), "utf8"));
    expect(holders.accounts.rA.now).toBe(8);
    expect(holders.accounts.rA.maxHoldings).toBe(9);
  });

  it("rebuilds holders from local snapshots without calling the ledger", async () => {
    const dataDir = await tempDir();
    const publicDir = await tempDir();
    await writeFile(
      path.join(dataDir, "ellis-2.json"),
      JSON.stringify({
        timestamp: "2024-01-02T00:00:00.000Z",
        lines: [{ account: "rA", balance: "-4" }],
      }),
    );
    await writeFile(
      path.join(dataDir, "ellis-1.json"),
      JSON.stringify({
        timestamp: "2024-01-01T00:00:00.000Z",
        lines: [
          { account: "rA", balance: "-10" },
          { account: "rDust", balance: "-4000000000000000e-26" },
        ],
      }),
    );
    const { client, calls } = mockClient(async () => {
      throw new Error("ledger calls are not used");
    });

    await runCollector({
      ...quiet(),
      client,
      mode: "process",
      tokenName: "ellis",
      dataDir,
      publicDir,
    });

    expect(calls).toEqual([]);
    const holders = JSON.parse(await readFile(path.join(publicDir, "ellis-holders.json"), "utf8"));
    expect(holders.accounts.rA).toMatchObject({ now: 4, maxHoldings: 10 });
    expect(holders.accounts.rDust.now).toBe(0);
    expect(holders.accounts.rDust["2024-01-01T00:00:00.000Z"]).toBe(4e-11);
  });

  it("names the snapshot when its balance cannot be parsed", async () => {
    const dataDir = await tempDir();
    await writeFile(
      path.join(dataDir, "ellis-1.json"),
      JSON.stringify({
        timestamp: "2024-01-01T00:00:00.000Z",
        lines: [{ account: "rA", balance: "12abc" }],
      }),
    );

    await expect(
      runCollector({
        ...quiet(),
        client: mockClient(async () => ({})).client,
        mode: "process",
        tokenName: "ellis",
        dataDir,
        publicDir: await tempDir(),
      }),
    ).rejects.toThrow(/ellis-1.json has an invalid balance/);
  });

  it("rejects an unknown mode, token, or partial ledger before any request", async () => {
    const { client, calls } = mockClient(async () => ({}));
    const dirs = { dataDir: await tempDir(), publicDir: await tempDir() };
    await expect(
      runCollector({ ...quiet(), client, mode: "buy", tokenName: "ellis", ...dirs }),
    ).rejects.toThrow(/Invalid mode/);
    await expect(
      runCollector({ ...quiet(), client, mode: "current", tokenName: "other", ...dirs }),
    ).rejects.toThrow(/Invalid token name/);
    await expect(
      runCollector({
        ...quiet(),
        client,
        mode: "previous",
        tokenName: "ellis",
        startLedger: "12abc",
        ...dirs,
      }),
    ).rejects.toThrow(/Invalid ledger index/);
    expect(calls).toEqual([]);
  });

  it("collects paged NFT holders and airdrops without sending the API token to the ledger", async () => {
    const nftDir = await tempDir();
    const urls: string[] = [];
    const logs: unknown[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      if (urls.length === 1) {
        return Response.json({
          issuer: "rnduQyj5e5KDrJjHrgJc8VkrnaNCJVB4LC",
          nfts: [
            {
              owner: "rOne",
              nftokenID: "A",
              metadata: {
                name: "rare",
                attributes: [{ trait_type: "6 Hand", value: "holding the bear" }],
              },
            },
          ],
          marker: "next",
        });
      }
      return Response.json({
        nfts: [{ owner: "rOne", nftokenID: "B", metadata: { name: "plain" } }],
      });
    };
    let txPage = 0;
    const { client, calls } = mockClient(async (request) => {
      if (request.command === "ledger") {
        return { ledger_index: 200000, ledger: { close_time: closeTime } };
      }
      txPage += 1;
      const delivered = {
        currency,
        value: txPage === 1 ? "0.1" : "0.2",
      };
      return {
        transactions: [
          {
            validated: true,
            hash: `H${txPage}`,
            close_time_iso: `2024-0${txPage}-01T00:00:00.000Z`,
            tx_json: { Destination: "rOne" },
            meta: { TransactionResult: "tesSUCCESS", delivered_amount: delivered },
          },
        ],
        marker: txPage === 1 ? { ledger: 1, seq: 2 } : undefined,
      };
    });

    await runCollector({
      ...quiet({ log: (...args) => logs.push(args) }),
      client,
      mode: "nft",
      tokenName: "parry",
      nftDir,
      apiToken: "secret-token",
      fetchImpl: fetchImpl as typeof fetch,
      now: () => new Date("2024-05-01T00:00:00.000Z"),
    });

    expect(urls[1]).toContain("marker=next");
    expect(urls.join(" ")).not.toContain("secret-token");
    expect(JSON.stringify(logs)).not.toContain("secret-token");
    const txCalls = calls.filter((call) => call.command === "account_tx");
    expect(txCalls[1]).toMatchObject({
      ledger_index_min: 100000,
      ledger_index_max: 200000,
      forward: false,
      marker: { ledger: 1, seq: 2 },
    });
    const written = JSON.parse(
      await readFile(
        path.join(nftDir, "parrypixel-balances-2024-05-01T00-00-00-000Z.json"),
        "utf8",
      ),
    );
    expect(written.totalNfts).toBe(2);
    expect(written.holders[0].rareNftAmount).toBe(1);
    expect(written.recentAirdrops.rOne.amount).toBe(0.3);
    expect(written.fullApiResponse.nfts).toHaveLength(2);
  });

  it("does not call Bithomp again after a 401, and ellis has no NFT collection", async () => {
    let fetches = 0;
    const fetchImpl = async () => {
      fetches += 1;
      return new Response("no", { status: 401 });
    };
    const { client, calls } = mockClient(async () => ({}));

    await expect(
      runCollector({
        ...quiet(),
        client,
        mode: "nft",
        tokenName: "parry",
        apiToken: "secret-token",
        fetchImpl: fetchImpl as typeof fetch,
        nftDir: await tempDir(),
      }),
    ).rejects.toThrow(/status 401/);
    expect(fetches).toBe(1);
    expect(calls).toEqual([]);

    await expect(
      runCollector({
        ...quiet(),
        client,
        mode: "nft",
        tokenName: "ellis",
        apiToken: "secret-token",
        fetchImpl: fetchImpl as typeof fetch,
        nftDir: await tempDir(),
      }),
    ).rejects.toThrow(/Unknown NFT collection "ellis"/);
    expect(fetches).toBe(1);
  });

  it("starts from the validated ledger when no snapshot exists", async () => {
    const dataDir = await tempDir();
    const publicDir = await tempDir();
    const logs: string[] = [];
    const { client, calls } = mockClient(async (request) => {
      if (request.command === "ledger") {
        const index = request.ledger_index === "validated" ? 40 : request.ledger_index;
        return { ledger_index: index, ledger: { close_time: closeTime } };
      }
      return { ledger_index: 40, lines: [{ account: "rA", balance: "-2" }] };
    });

    await runCollector({
      ...quiet({
        log: (...args) => {
          logs.push(args.map(String).join(" "));
        },
      }),
      client,
      mode: "previous",
      tokenName: "ellis",
      dataDir,
      publicDir,
    });
    expect(logs.some((line) => line.includes("No previous files found"))).toBe(true);
    expect(calls[0]).toMatchObject({ command: "ledger", ledger_index: "validated" });

    const newestDir = await tempDir();
    const newestPublic = await tempDir();
    const newestLogs: string[] = [];
    const newest = mockClient(async (request) => {
      if (request.command === "ledger") {
        return { ledger_index: 40, ledger: { close_time: closeTime } };
      }
      return { ledger_index: 40, lines: [{ account: "rA", balance: "-2" }] };
    });
    await runCollector({
      ...quiet({
        log: (...args) => {
          newestLogs.push(args.map(String).join(" "));
        },
      }),
      client: newest.client,
      mode: "newest",
      tokenName: "ellis",
      dataDir: newestDir,
      publicDir: newestPublic,
    });
    expect(newestLogs.some((line) => line.includes("No snapshots yet"))).toBe(true);
    expect(newest.calls[0]).toMatchObject({ command: "account_lines", ledger_index: "validated" });
    const holders = JSON.parse(await readFile(path.join(newestPublic, "ellis-holders.json"), "utf8"));
    expect(holders.accounts.rA.now).toBe(2);
  });

  it("refuses a ledger mode without a client and reports a bad snapshot file", async () => {
    const dataDir = await tempDir();
    const publicDir = await tempDir();
    await expect(
      runCollector({ ...quiet(), mode: "current", tokenName: "ellis", dataDir, publicDir }),
    ).rejects.toThrow(/needs a ledger connection/);

    await expect(
      runCollector({
        ...quiet(),
        mode: "process",
        tokenName: "ellis",
        dataDir: path.join(dataDir, "missing"),
        publicDir,
      }),
    ).rejects.toThrow(/Cannot read snapshots/);

    await writeFile(path.join(dataDir, "ellis-1.json"), "{");
    await expect(
      runCollector({ ...quiet(), mode: "process", tokenName: "ellis", dataDir, publicDir }),
    ).rejects.toThrow(/Could not parse snapshot ellis-1.json/);

    await writeFile(path.join(dataDir, "ellis-1.json"), "null");
    await expect(
      runCollector({ ...quiet(), mode: "process", tokenName: "ellis", dataDir, publicDir }),
    ).rejects.toThrow(/ellis-1.json is not an object/);

    await writeFile(path.join(dataDir, "ellis-1.json"), JSON.stringify({ timestamp: " " }));
    await expect(
      runCollector({ ...quiet(), mode: "process", tokenName: "ellis", dataDir, publicDir }),
    ).rejects.toThrow(/missing a timestamp/);

    await writeFile(
      path.join(dataDir, "ellis-1.json"),
      JSON.stringify({ timestamp: "2024-01-01T00:00:00.000Z" }),
    );
    await expect(
      runCollector({ ...quiet(), mode: "process", tokenName: "ellis", dataDir, publicDir }),
    ).rejects.toThrow(/missing trust lines/);

    await writeFile(
      path.join(dataDir, "ellis-1.json"),
      JSON.stringify({
        timestamp: "2024-01-01T00:00:00.000Z",
        lines: [null],
      }),
    );
    await expect(
      runCollector({ ...quiet(), mode: "process", tokenName: "ellis", dataDir, publicDir }),
    ).rejects.toThrow(/missing an account/);

    await writeFile(
      path.join(dataDir, "ellis-1.json"),
      JSON.stringify({
        timestamp: "2024-01-01T00:00:00.000Z",
        lines: [{ account: "  ", balance: "-1" }],
      }),
    );
    await expect(
      runCollector({ ...quiet(), mode: "process", tokenName: "ellis", dataDir, publicDir }),
    ).rejects.toThrow(/ellis-1.json is missing an account/);
  });

  it("stops on a ledger mismatch or a transport error and still rebuilds local snapshots", async () => {
    const dataDir = await tempDir();
    const publicDir = await tempDir();
    await writeFile(
      path.join(dataDir, "ellis-10.json"),
      JSON.stringify({
        timestamp: "2024-01-01T00:00:00.000Z",
        lines: [{ account: "rA", balance: "-6" }],
      }),
    );
    const errors: unknown[] = [];
    const mismatched = mockClient(async (request) => {
      if (request.command === "ledger") {
        return { ledger_index: 11, ledger: { close_time: closeTime } };
      }
      return { ledger_index: 10, lines: [] };
    });
    await expect(
      runCollector({
        ...quiet({
          error: (...args) => {
            errors.push(args);
          },
        }),
        client: mismatched.client,
        mode: "current",
        tokenName: "ellis",
        dataDir,
        publicDir,
      }),
    ).rejects.toThrow(/Ledger 10 response returned index 11/);
    expect(errors).toEqual([]);

    const failed = mockClient(async () => {
      throw new Error("transport down");
    });
    await runCollector({
      ...quiet({
        error: (...args) => {
          errors.push(args);
        },
      }),
      client: failed.client,
      mode: "previous",
      tokenName: "ellis",
      startLedger: "10",
      dataDir,
      publicDir,
    });
    expect(errors.some((entry) => String(entry).includes("transport down"))).toBe(true);
    const holders = JSON.parse(await readFile(path.join(publicDir, "ellis-holders.json"), "utf8"));
    expect(holders.accounts.rA.now).toBe(6);

    await rm(path.join(publicDir, "ellis-holders.json"));
    const forwardErrors: unknown[] = [];
    await runCollector({
      ...quiet({
        error: (...args) => {
          forwardErrors.push(args);
        },
      }),
      client: failed.client,
      mode: "newest",
      tokenName: "ellis",
      dataDir,
      publicDir,
    });
    expect(forwardErrors.some((entry) => String(entry).includes("transport down"))).toBe(true);
    const rebuilt = JSON.parse(await readFile(path.join(publicDir, "ellis-holders.json"), "utf8"));
    expect(rebuilt.accounts.rA.maxHoldings).toBe(6);

    const empty = await tempDir();
    const emptyPublic = await tempDir();
    await runCollector({
      ...quiet(),
      mode: "process",
      tokenName: "ellis",
      dataDir: empty,
      publicDir: emptyPublic,
    });
    expect(JSON.parse(await readFile(path.join(emptyPublic, "ellis-holders.json"), "utf8"))).toEqual({
      timestamps: [],
      accounts: {},
    });
  });

  it("pauses between stored ledgers and does not retry a missing ledger", async () => {
    const dataDir = await tempDir();
    const publicDir = await tempDir();
    const delays: number[] = [];
    let lineCalls = 0;
    const { client, calls } = mockClient(async (request) => {
      if (request.command === "ledger") {
        return { ledger_index: request.ledger_index, ledger: { close_time: closeTime } };
      }
      lineCalls += 1;
      if (request.ledger_index === 3000) {
        return { ledger_index: 3000, lines: [{ account: "rA", balance: "-4" }] };
      }
      throw missingLedger();
    });

    await runCollector({
      ...quiet({
        sleep: async (ms) => {
          delays.push(ms);
        },
      }),
      client,
      mode: "previous",
      tokenName: "ellis",
      startLedger: "3000",
      dataDir,
      publicDir,
    });

    expect(lineCalls).toBe(2);
    expect(calls.filter((call) => call.command === "account_lines")).toHaveLength(2);
    expect(delays).toEqual([LEDGER_PAUSE_MS]);
    const holders = JSON.parse(await readFile(path.join(publicDir, "ellis-holders.json"), "utf8"));
    expect(holders.accounts.rA.now).toBe(4);
  });
});
