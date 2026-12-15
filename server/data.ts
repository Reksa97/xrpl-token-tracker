import { readdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { Client } from "xrpl";
import { prefixedJsonFiles, ledgerIndexFromFilename } from "../shared/files.ts";
import { buildHolders } from "../shared/holders.ts";
import type { LedgerSnapshot } from "../shared/types.ts";
import { getLedgerIndexTime } from "./util/xrpl.ts";
import { processNFT } from "./util/nftAirdropTracker.ts";
import { isDirectRun } from "./runtime.ts";

const ledgerStep = 1500;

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

function listTokenFiles(tokenName: TokenName): string[] {
  const entries = readdirSync("data", { withFileTypes: true });
  return prefixedJsonFiles(entries, tokens[tokenName].prefix);
}

const current = async (client: Client, tokenName: TokenName) => {
  const token = tokens[tokenName].address;
  const response = await client.request({
    command: "account_lines",
    account: token,
    ledger_index: "validated",
    limit: 400,
  });

  const result = { ...response.result, timestamp: new Date().toISOString() };
  await writeFile(
    `data/${tokens[tokenName].prefix}-${Date.now()}.json`,
    JSON.stringify(result, null, 2),
  );
};

const storeLedgerState = async (
  client: Client,
  tokenName: TokenName,
  ledgerIndex: number | "validated",
) => {
  const token = tokens[tokenName].address;
  const response = await client.request({
    command: "account_lines",
    account: token,
    ledger_index: ledgerIndex,
    limit: 400,
  });

  const timeThen =
    ledgerIndex === "validated"
      ? new Date()
      : await getLedgerIndexTime(client, ledgerIndex);
  const result = { ...response.result, timestamp: timeThen.toISOString() };

  console.log(
    `Writing ledger ${result.ledger_index} at ${timeThen.toISOString()}`,
  );
  await writeFile(
    `data/${tokens[tokenName].prefix}-${result.ledger_index}.json`,
    JSON.stringify(result, null, 2),
  );
};

const previous = async (client: Client, tokenName: TokenName) => {
  const token = tokens[tokenName].address;
  let startLedgerIndex = process.argv[4]
    ? parseInt(process.argv[4], 10)
    : undefined;
  if (!token) {
    throw new Error("Token address is required");
  }

  if (!startLedgerIndex) {
    const files = listTokenFiles(tokenName);
    const oldestFile = files[0];
    if (oldestFile) {
      const parsed = ledgerIndexFromFilename(oldestFile, tokenName);
      if (parsed === undefined) {
        throw new Error(`Could not read ledger index from ${oldestFile}`);
      }
      startLedgerIndex = parsed;
    }
    if (!startLedgerIndex) {
      console.log("No previous files found, starting from the latest ledger");
      const ledgerResponse = await client.request({
        command: "ledger",
        ledger_index: "validated",
      });
      startLedgerIndex = ledgerResponse.result.ledger_index;
    }
  }

  let ledgerIndex = startLedgerIndex;
  console.log(`Starting from ledger ${ledgerIndex}`);

  for (;;) {
    try {
      await storeLedgerState(client, tokenName, ledgerIndex);
      ledgerIndex -= ledgerStep;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    } catch (error) {
      console.error(`Error fetching ledger ${ledgerIndex}:`, error);
      break;
    }
  }
};

async function readSnapshots(tokenName: TokenName): Promise<LedgerSnapshot[]> {
  const files = listTokenFiles(tokenName);
  const snapshots: LedgerSnapshot[] = [];
  for (const file of files) {
    const fileData = await readFile(`data/${file}`, "utf8");
    snapshots.push(JSON.parse(fileData) as LedgerSnapshot);
  }
  return snapshots;
}

const processToken = async (tokenName: TokenName) => {
  const holders = buildHolders(await readSnapshots(tokenName));
  const prefix = tokens[tokenName].prefix;
  await writeFile(
    `client/public/${prefix}-holders.json`,
    JSON.stringify(holders, null, 2),
  );
  console.log(`Wrote client/public/${prefix}-holders.json`);
};

const processNewLedgers = async (client: Client, tokenName: TokenName) => {
  const prefix = tokens[tokenName].prefix;
  const files = listTokenFiles(tokenName);
  const newestFile = files[files.length - 1];
  let ledgerIndex = 0;
  if (newestFile) {
    const parsed = ledgerIndexFromFilename(newestFile, prefix);
    if (parsed === undefined) {
      throw new Error(`Could not read ledger index from ${newestFile}`);
    }
    ledgerIndex = parsed;
  }

  console.log(`Starting from ledger ${ledgerIndex} + ${ledgerStep}`);

  while (true) {
    ledgerIndex += ledgerStep;
    try {
      await storeLedgerState(client, tokenName, ledgerIndex);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("ledgerNotFound")) {
        console.log(
          "Reached the end of the ledger, fetching the latest one and quitting",
        );
        await storeLedgerState(client, tokenName, "validated");
      } else {
        console.error(`Error processing ledger ${ledgerIndex}:`, error);
      }
      break;
    }
  }
};

if (isDirectRun(import.meta.url)) {
  const xrplUrl = process.env.XRPL ?? "wss://s2.ripple.com/";
  console.log("Connecting to XRPL");
  const client = new Client(xrplUrl);
  await client.connect();

  const mode = process.argv[2];
  const tokenNameArg = (process.argv[3] ?? "ellis").toLowerCase() as TokenName;

  if (!tokens[tokenNameArg]) {
    throw new Error(
      `Invalid token name. Supported tokens: ${Object.keys(tokens).join(", ")}`,
    );
  }

  console.log(`Running in ${mode} mode for ${tokenNameArg}`);

  if (mode === "current") {
    await current(client, tokenNameArg);
  } else if (mode === "previous") {
    await previous(client, tokenNameArg);
    await processToken(tokenNameArg);
  } else if (mode === "process") {
    await processToken(tokenNameArg);
  } else if (mode === "newest") {
    await processNewLedgers(client, tokenNameArg);
    await processToken(tokenNameArg);
  } else if (mode === "nft") {
    await processNFT(client);
  } else {
    throw new Error("Invalid mode");
  }

  client.disconnect();
}
