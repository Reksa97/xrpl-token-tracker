import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import path from "node:path";
import { parseLedgerAmount } from "../shared/amount.ts";
import {
  ledgerIndexFromFilename,
  parseLedgerArg,
  prefixedJsonFiles,
} from "../shared/files.ts";
import { buildHolders } from "../shared/holders.ts";
import type { LedgerSnapshot, SnapshotLine } from "../shared/types.ts";
import { processNFT } from "./util/nftAirdropTracker.ts";
import {
  fetchTrustLines,
  getLedgerIndexData,
  isLedgerMissing,
  type LedgerClient,
  type ReadOptions,
} from "./util/xrpl.ts";

export const LEDGER_STEP = 1500;
export const LEDGER_PAUSE_MS = 1000;

export const tokens = {
  ellis: {
    address: "rUJtSLHAhacEmcDZ92t4gdD7SUhbJB9bYC",
    prefix: "ellis",
  },
  parry: {
    address: "raFfm8ihTX65ToJCdBE55dg5WvfgJXCHnk",
    prefix: "parry",
  },
} as const;

export type TokenName = keyof typeof tokens;

export function isTokenName(value: string): value is TokenName {
  return Object.hasOwn(tokens, value);
}

export function defaultTokenName(
  mode: string | undefined,
  requested: string | undefined,
): string {
  const text = requested?.trim() ?? "";
  if (text !== "") return text.toLowerCase();
  return mode === "nft" ? "parry" : "ellis";
}

export type CollectorOptions = {
  client?: LedgerClient;
  mode: string | undefined;
  tokenName: string;
  startLedger?: string;
  dataDir?: string;
  publicDir?: string;
  nftDir?: string;
  apiToken?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
  now?: () => Date;
  maxPages?: number;
};

function snapshotFromJson(file: string, parsed: unknown): LedgerSnapshot {
  if (!parsed || typeof parsed !== "object") {
    throw new Error(`Snapshot ${file} is not an object`);
  }
  const record = parsed as Record<string, unknown>;
  const timestamp = record.timestamp;
  if (typeof timestamp !== "string" || timestamp.trim() === "") {
    throw new Error(`Snapshot ${file} is missing a timestamp`);
  }
  if (!Array.isArray(record.lines)) {
    throw new Error(`Snapshot ${file} is missing trust lines`);
  }

  const lines: SnapshotLine[] = [];
  for (const line of record.lines) {
    const entry =
      line && typeof line === "object" ? (line as Record<string, unknown>) : undefined;
    const account = entry?.account;
    const balance = entry?.balance;
    if (typeof account !== "string" || account.trim() === "") {
      throw new Error(`Snapshot ${file} is missing an account`);
    }
    if (typeof balance !== "string" || parseLedgerAmount(balance) === undefined) {
      throw new Error(`Snapshot ${file} has an invalid balance`);
    }
    lines.push({ account, balance });
  }

  const ledgerIndex = record.ledger_index;
  return {
    timestamp,
    lines,
    ...(typeof ledgerIndex === "number" ? { ledger_index: ledgerIndex } : {}),
  };
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function runCollector(options: CollectorOptions): Promise<void> {
  const tokenName = options.tokenName.trim().toLowerCase();
  if (!isTokenName(tokenName)) {
    throw new Error(
      `Invalid token name. Supported tokens: ${Object.keys(tokens).join(", ")}`,
    );
  }

  const dataDir = options.dataDir ?? "data";
  const publicDir = options.publicDir ?? path.join("client", "public");
  const sleep = options.sleep ?? defaultSleep;
  const log = options.log ?? console.log;
  const errorLog = options.error ?? console.error;
  const readOptions: ReadOptions = { sleep, maxPages: options.maxPages };
  const ledgerClient = (): LedgerClient => {
    if (!options.client) {
      throw new Error("This mode needs a ledger connection");
    }
    return options.client;
  };

  const listTokenFiles = (): string[] => {
    let entries;
    try {
      entries = readdirSync(dataDir, { withFileTypes: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Cannot read snapshots from ${dataDir}: ${message}`, {
        cause: error,
      });
    }
    return prefixedJsonFiles(entries, tokens[tokenName].prefix);
  };

  const storeLedgerState = async (ledgerIndex: number | "validated") => {
    const token = tokens[tokenName];
    const page = await fetchTrustLines(
      ledgerClient(),
      token.address,
      ledgerIndex,
      readOptions,
    );
    const info = await getLedgerIndexData(ledgerClient(), page.ledgerIndex, readOptions);
    if (info.index !== page.ledgerIndex) {
      throw new Error(
        `Ledger ${page.ledgerIndex} response returned index ${info.index}`,
      );
    }

    const stored: Record<string, unknown> = {
      ...page.result,
      lines: page.lines,
      ledger_index: page.ledgerIndex,
      timestamp: info.date.toISOString(),
    };
    delete stored.marker;

    const file = path.join(dataDir, `${token.prefix}-${page.ledgerIndex}.json`);
    log(`Writing ledger ${page.ledgerIndex} at ${stored.timestamp}`);
    await mkdir(dataDir, { recursive: true });
    await writeFile(file, JSON.stringify(stored, null, 2));
  };

  const readSnapshots = async (): Promise<LedgerSnapshot[]> => {
    const snapshots: LedgerSnapshot[] = [];
    for (const file of listTokenFiles()) {
      const raw = await readFile(path.join(dataDir, file), "utf8");
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error(`Could not parse snapshot ${file}`);
      }
      snapshots.push(snapshotFromJson(file, parsed));
    }
    return snapshots;
  };

  const processToken = async () => {
    const holders = buildHolders(await readSnapshots());
    const file = path.join(publicDir, `${tokens[tokenName].prefix}-holders.json`);
    await mkdir(publicDir, { recursive: true });
    await writeFile(file, JSON.stringify(holders, null, 2));
    log(`Wrote ${file}`);
  };

  const previous = async () => {
    let startLedgerIndex = parseLedgerArg(options.startLedger);
    if (startLedgerIndex === undefined) {
      const oldest = listTokenFiles()[0];
      if (oldest) {
        const parsed = ledgerIndexFromFilename(oldest, tokens[tokenName].prefix);
        if (parsed === undefined) {
          throw new Error(`Could not read ledger index from ${oldest}`);
        }
        startLedgerIndex = parsed;
      }
    }
    if (startLedgerIndex === undefined) {
      log("No previous files found, starting from the latest ledger");
      const latest = await getLedgerIndexData(ledgerClient(), "validated", readOptions);
      startLedgerIndex = latest.index;
    }

    let ledgerIndex = startLedgerIndex;
    log(`Starting from ledger ${ledgerIndex}`);
    for (;;) {
      try {
        await storeLedgerState(ledgerIndex);
        ledgerIndex -= LEDGER_STEP;
        if (ledgerIndex < 0) break;
        await sleep(LEDGER_PAUSE_MS);
      } catch (error) {
        if (isLedgerMissing(error)) {
          log(`Ledger ${ledgerIndex} is not available, stopping`);
        } else {
          errorLog(`Error fetching ledger ${ledgerIndex}:`, error);
        }
        break;
      }
    }
    await processToken();
  };

  const newest = async () => {
    const newestFile = listTokenFiles().at(-1);
    if (!newestFile) {
      log("No snapshots yet, storing the validated ledger");
      await storeLedgerState("validated");
    } else {
      const parsed = ledgerIndexFromFilename(newestFile, tokens[tokenName].prefix);
      if (parsed === undefined) {
        throw new Error(`Could not read ledger index from ${newestFile}`);
      }
      let ledgerIndex = parsed;
      log(`Starting from ledger ${ledgerIndex} + ${LEDGER_STEP}`);
      for (;;) {
        ledgerIndex += LEDGER_STEP;
        try {
          await storeLedgerState(ledgerIndex);
          await sleep(LEDGER_PAUSE_MS);
        } catch (error) {
          if (isLedgerMissing(error)) {
            log("Reached the latest available ledger, storing the validated ledger");
            await storeLedgerState("validated");
          } else {
            errorLog(`Error processing ledger ${ledgerIndex}:`, error);
          }
          break;
        }
      }
    }
    await processToken();
  };

  log(`Running in ${options.mode} mode for ${tokenName}`);
  if (options.mode === "current") {
    await storeLedgerState("validated");
  } else if (options.mode === "previous") {
    await previous();
  } else if (options.mode === "process") {
    await processToken();
  } else if (options.mode === "newest") {
    await newest();
  } else if (options.mode === "nft") {
    await processNFT({
      client: ledgerClient(),
      tokenName,
      nftDir: options.nftDir,
      apiToken: options.apiToken,
      fetchImpl: options.fetchImpl,
      sleep,
      log,
      now: options.now,
      maxPages: options.maxPages,
    });
  } else {
    throw new Error("Invalid mode");
  }
}
