import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  accumulateNftHolders,
  addAirdropTransactions,
  holdersWithAirdrops,
  parseNftInput,
  toAirdropTransactions,
  type NftInput,
} from "../../shared/nft.ts";
import { readBithompJson } from "./bithomp.ts";
import {
  getLedgerIndexData,
  ledgerResult,
  readOnlyRequest,
  type LedgerClient,
  type ReadOptions,
} from "./xrpl.ts";

const nftCollections: Record<
  string,
  {
    issuer: string;
    airdropAddress: string;
    airdropCurrency: string;
    taxon: number;
    prefix: string;
  }
> = {
  parry: {
    issuer: "rnduQyj5e5KDrJjHrgJc8VkrnaNCJVB4LC",
    airdropAddress: "rPARRYa275XRBtPQ4wTxvHJuzYjNFS6ibR",
    airdropCurrency: "5041525259000000000000000000000000000000",
    taxon: 33,
    prefix: "parrypixel",
  },
};

const AIRDROP_LEDGER_WINDOW = 100_000;
const NFT_PAGE_LIMIT = 100;

export async function fetchNftPages(
  issuer: string,
  taxon: number,
  apiToken: string,
  fetchImpl: typeof fetch = fetch,
  options?: ReadOptions,
): Promise<{ nfts: NftInput[]; response: unknown }> {
  const maxPages = options?.maxPages ?? 100;
  const nfts: NftInput[] = [];
  let marker: string | undefined;
  let response: unknown;
  const seen = new Set<string>();

  for (let page = 1; page <= maxPages; page++) {
    const url = new URL("https://xrplexplorer.com/api/v2/nfts");
    url.searchParams.set("issuer", issuer);
    url.searchParams.set("taxon", String(taxon));
    url.searchParams.set("limit", String(NFT_PAGE_LIMIT));
    if (marker) url.searchParams.set("marker", marker);

    const body = await readBithompJson(url.toString(), apiToken, fetchImpl, options?.sleep);
    if (!body || typeof body !== "object") {
      throw new Error("Bithomp response was not a JSON object");
    }
    response = body;
    const record = body as { nfts?: unknown; marker?: unknown };
    if (!Array.isArray(record.nfts)) {
      throw new Error("Bithomp response is missing NFTs");
    }
    for (const nft of record.nfts) nfts.push(parseNftInput(nft));

    if (typeof record.marker !== "string" || record.marker === "") {
      return { nfts, response: mergeNftResponse(response, nfts) };
    }
    if (seen.has(record.marker)) {
      throw new Error("Bithomp pagination returned a repeated marker");
    }
    seen.add(record.marker);
    marker = record.marker;
  }

  throw new Error("Bithomp pagination exceeded the page limit");
}

function mergeNftResponse(response: unknown, nfts: NftInput[]): unknown {
  if (!response || typeof response !== "object") return { nfts };
  return { ...response, nfts, marker: undefined };
}

async function fetchAirdropTransactions(
  client: LedgerClient,
  account: string,
  ledgerIndex: number,
  options?: ReadOptions,
): Promise<{ transactions: unknown[]; pages: { result: Record<string, unknown> }[] }> {
  const maxPages = options?.maxPages ?? 1000;
  const minLedger = Math.max(0, ledgerIndex - AIRDROP_LEDGER_WINDOW);
  const transactions: unknown[] = [];
  const pages: { result: Record<string, unknown> }[] = [];
  let marker: unknown;
  let previousMarker: string | undefined;

  for (let page = 1; page <= maxPages; page++) {
    const request: Record<string, unknown> = {
      command: "account_tx",
      account,
      limit: 30,
      ledger_index_min: minLedger,
      ledger_index_max: ledgerIndex,
      forward: false,
    };
    if (marker !== undefined) request.marker = marker;
    const response = await readOnlyRequest(client, request, options);
    const result = ledgerResult(response, "account_tx");
    pages.push({ result });
    const batch = result.transactions;
    if (!Array.isArray(batch)) {
      throw new Error("account_tx response is missing transactions");
    }
    transactions.push(...batch);

    const next = result.marker;
    if (next === undefined || next === null || next === "") {
      return { transactions, pages };
    }
    const key = JSON.stringify(next);
    if (key === previousMarker) {
      throw new Error("account_tx pagination returned a repeated marker");
    }
    previousMarker = key;
    marker = next;
  }

  throw new Error("account_tx pagination exceeded the page limit");
}

export async function processNFT(options: {
  client: LedgerClient;
  tokenName?: string;
  nftDir?: string;
  apiToken?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (...args: unknown[]) => void;
  now?: () => Date;
  maxPages?: number;
}): Promise<string> {
  const tokenName = (options.tokenName ?? "parry").trim().toLowerCase();
  const collection = nftCollections[tokenName];
  if (!collection) {
    throw new Error(
      `Unknown NFT collection "${tokenName}". Supported collections: ${Object.keys(nftCollections).join(", ")}`,
    );
  }
  const apiToken = options.apiToken ?? process.env.BITHOMP_API_KEY;
  if (!apiToken) throw new Error("BITHOMP_API_KEY is required");

  const log = options.log ?? console.log;
  const readOptions: ReadOptions = { sleep: options.sleep, maxPages: options.maxPages };
  const nftPage = await fetchNftPages(
    collection.issuer,
    collection.taxon,
    apiToken,
    options.fetchImpl,
    readOptions,
  );
  const { holders: holdersMap, summarized } = accumulateNftHolders(nftPage.nfts);
  const holderList = Object.values(holdersMap);

  const ledger = await getLedgerIndexData(options.client, "validated", readOptions);
  const history = await fetchAirdropTransactions(
    options.client,
    collection.airdropAddress,
    ledger.index,
    readOptions,
  );
  const recentAirdrops = addAirdropTransactions(
    {},
    toAirdropTransactions(history.transactions),
    collection.airdropCurrency,
  );
  const holders = holdersWithAirdrops(holderList, recentAirdrops);

  log(
    `Processing NFTs ${tokenName}: ${summarized.length} NFTs, ${holderList.length} holders, ${history.transactions.length} transactions`,
  );

  const stamp = (options.now ?? (() => new Date()))()
    .toISOString()
    .replace(/[:.]/g, "-");
  const directory = options.nftDir ?? "nft_data";
  const file = path.join(directory, `${collection.prefix}-balances-${stamp}.json`);
  await mkdir(directory, { recursive: true });
  await writeFile(
    file,
    JSON.stringify(
      {
        totalHolders: holderList.length,
        totalNfts: summarized.length,
        transactionsAmount: history.transactions.length,
        holders,
        recentAirdrops,
        airdropStatus: history.pages.at(-1),
        fullApiResponse: nftPage.response,
      },
      null,
      2,
    ),
  );
  return file;
}
