import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { LedgerClient } from "./xrpl.ts";
import { fetchNftPages, processNFT } from "./nftAirdropTracker.ts";

const closeTime = 784447410;

function jsonResponse(body: unknown): Response {
  return Response.json(body);
}

describe("NFT collection pages", () => {
  const directories: string[] = [];
  const previousKey = process.env.BITHOMP_API_KEY;

  afterEach(async () => {
    if (previousKey === undefined) delete process.env.BITHOMP_API_KEY;
    else process.env.BITHOMP_API_KEY = previousKey;
    await Promise.all(
      directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  async function tempDir(): Promise<string> {
    const directory = await mkdtemp(path.join(tmpdir(), "xrpl-nft-"));
    directories.push(directory);
    return directory;
  }

  it("follows a marker and then stops on an empty one", async () => {
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      urls.push(String(input));
      if (urls.length === 1) {
        return jsonResponse({
          nfts: [{ owner: "rOne", nftokenID: "A" }],
          marker: "next",
        });
      }
      return jsonResponse({
        nfts: [{ owner: "rTwo", nftokenID: "B" }],
        marker: "",
      });
    };

    const page = await fetchNftPages("rIssuer", 33, "secret-token", fetchImpl, {
      sleep: async () => undefined,
    });
    expect(urls[0]).toBe(
      "https://xrplexplorer.com/api/v2/nfts?issuer=rIssuer&taxon=33&limit=100",
    );
    expect(urls[1]).toContain("marker=next");
    expect(urls.join(" ")).not.toContain("secret-token");
    expect(page.nfts).toHaveLength(2);
    expect(page.response).toMatchObject({ nfts: page.nfts, marker: undefined });
  });

  it("rejects a non-object page, a repeated marker, and a page limit", async () => {
    const objectless = async () => jsonResponse(null);
    await expect(
      fetchNftPages("rIssuer", 33, "secret-token", objectless, { sleep: async () => undefined }),
    ).rejects.toThrow(/not a JSON object/);

    const missingNfts = async () => jsonResponse({ marker: "" });
    await expect(
      fetchNftPages("rIssuer", 33, "secret-token", missingNfts, { sleep: async () => undefined }),
    ).rejects.toThrow(/missing NFTs/);

    const listedNfts = async () => jsonResponse({ nfts: "nope" });
    await expect(
      fetchNftPages("rIssuer", 33, "secret-token", listedNfts, { sleep: async () => undefined }),
    ).rejects.toThrow(/missing NFTs/);

    let repeated = 0;
    const sameMarker = async () => {
      repeated += 1;
      return jsonResponse({ nfts: [], marker: "same" });
    };
    await expect(
      fetchNftPages("rIssuer", 33, "secret-token", sameMarker, { sleep: async () => undefined }),
    ).rejects.toThrow(/repeated marker/);
    expect(repeated).toBe(2);

    let pages = 0;
    const forever = async () => {
      pages += 1;
      return jsonResponse({ nfts: [], marker: `m${pages}` });
    };
    await expect(
      fetchNftPages("rIssuer", 33, "secret-token", forever, {
        maxPages: 2,
        sleep: async () => undefined,
      }),
    ).rejects.toThrow(/page limit/);
    expect(pages).toBe(2);

    const ownerless = async () => jsonResponse({ nfts: [{ nftokenID: "A" }] });
    await expect(
      fetchNftPages("rIssuer", 33, "secret-token", ownerless, { sleep: async () => undefined }),
    ).rejects.toThrow(/missing an owner/);
  });

  it("requires a known collection and an API token before any request", async () => {
    delete process.env.BITHOMP_API_KEY;
    let fetches = 0;
    const fetchImpl = async () => {
      fetches += 1;
      return jsonResponse({});
    };
    const client: LedgerClient = { request: async () => ({ result: {} }) };

    await expect(
      processNFT({ client, tokenName: "ellis", apiToken: "secret-token", fetchImpl }),
    ).rejects.toThrow(/Unknown NFT collection "ellis"/);
    await expect(processNFT({ client, tokenName: "parry", fetchImpl })).rejects.toThrow(
      /BITHOMP_API_KEY is required/,
    );
    expect(fetches).toBe(0);
  });

  it("pages airdrops inside the ledger window and stores the combined file", async () => {
    const nftDir = await tempDir();
    const calls: Record<string, unknown>[] = [];
    const client: LedgerClient = {
      request: async (request) => {
        calls.push(request);
        if (request.command === "ledger") {
          return { result: { ledger_index: 50, ledger: { close_time: closeTime } } };
        }
        const page = calls.filter((call) => call.command === "account_tx").length;
        return {
          result: {
            transactions: [
              {
                validated: true,
                hash: `H${page}`,
                close_time_iso: "2024-01-01T00:00:00.000Z",
                tx_json: { Destination: "rOne" },
                meta: {
                  TransactionResult: "tesSUCCESS",
                  delivered_amount: {
                    currency: "5041525259000000000000000000000000000000",
                    value: "0.1",
                  },
                },
              },
            ],
            marker: page === 1 ? { seq: 2 } : undefined,
          },
        };
      },
    };
    const fetchImpl = async () =>
      jsonResponse({
        nfts: [{ owner: "rOne", nftokenID: "A", metadata: { name: "plain" } }],
      });

    const file = await processNFT({
      client,
      tokenName: " Parry ",
      nftDir,
      apiToken: "secret-token",
      fetchImpl,
      sleep: async () => undefined,
      log: () => undefined,
      now: () => new Date("2024-05-01T00:00:00.000Z"),
    });

    expect(file).toBe(path.join(nftDir, "parrypixel-balances-2024-05-01T00-00-00-000Z.json"));
    const txCalls = calls.filter((call) => call.command === "account_tx");
    expect(txCalls[0]).toMatchObject({
      ledger_index_min: 0,
      ledger_index_max: 50,
      forward: false,
      limit: 30,
    });
    expect(txCalls[1]).toMatchObject({ marker: { seq: 2 } });
    const written = JSON.parse(await readFile(file, "utf8"));
    expect(written.totalNfts).toBe(1);
    expect(written.recentAirdrops.rOne.amount).toBe(0.2);
    expect(JSON.stringify(written)).not.toContain("secret-token");
  });

  it("stops airdrop paging on a missing list, a repeated marker, or the page limit", async () => {
    const fetchImpl = async () => jsonResponse({ nfts: [] });
    const base = {
      tokenName: "parry",
      apiToken: "secret-token",
      fetchImpl,
      sleep: async () => undefined,
      log: () => undefined,
      nftDir: await tempDir(),
    };

    const missing: LedgerClient = {
      request: async (request) => {
        if (request.command === "ledger") {
          return { result: { ledger_index: 10, ledger: { close_time: closeTime } } };
        }
        return { result: {} };
      },
    };
    await expect(processNFT({ ...base, client: missing })).rejects.toThrow(/missing transactions/);

    const empty: LedgerClient = {
      request: async (request) => {
        if (request.command === "ledger") {
          return { result: { ledger_index: 10, ledger: { close_time: closeTime } } };
        }
        return { result: undefined as unknown as Record<string, unknown> };
      },
    };
    await expect(processNFT({ ...base, client: empty })).rejects.toThrow(
      /account_tx response is empty/,
    );

    const repeated: LedgerClient = {
      request: async (request) => {
        if (request.command === "ledger") {
          return { result: { ledger_index: 10, ledger: { close_time: closeTime } } };
        }
        return { result: { transactions: [], marker: { seq: 1 } } };
      },
    };
    await expect(processNFT({ ...base, client: repeated })).rejects.toThrow(/repeated marker/);

    let pages = 0;
    const limited: LedgerClient = {
      request: async (request) => {
        if (request.command === "ledger") {
          return { result: { ledger_index: 10, ledger: { close_time: closeTime } } };
        }
        pages += 1;
        return { result: { transactions: [], marker: { seq: pages } } };
      },
    };
    await expect(processNFT({ ...base, client: limited, maxPages: 1 })).rejects.toThrow(
      /page limit/,
    );
    expect(pages).toBe(1);
  });
});
