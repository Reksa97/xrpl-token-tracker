import { parseLedgerAmount } from "./amount.ts";
import type { AccountHoldings, Holders, LedgerSnapshot, SnapshotLine } from "./types.ts";

type ReadySnapshot = {
  timestamp: string;
  lines: SnapshotLine[];
};

/** Issuer trust-line balances are the negative of the holder balance. */
export function holderBalance(lineBalance: string): number {
  const parsed = parseLedgerAmount(lineBalance);
  if (parsed === undefined) {
    const shown = lineBalance.length > 80 ? `${lineBalance.slice(0, 80)}…` : lineBalance;
    throw new Error(`Invalid ledger balance "${shown}"`);
  }
  if (parsed === 0) return 0;
  return -parsed;
}

function readySnapshot(snapshot: LedgerSnapshot, index: number): ReadySnapshot {
  const label = index + 1;
  if (!snapshot || typeof snapshot !== "object") {
    throw new Error(`Snapshot ${label} is not an object`);
  }
  const timestamp = snapshot.timestamp;
  if (typeof timestamp !== "string" || timestamp.trim() === "") {
    throw new Error(`Snapshot ${label} is missing a timestamp`);
  }
  if (!Array.isArray(snapshot.lines)) {
    throw new Error(`Snapshot ${label} is missing trust lines`);
  }
  return { timestamp, lines: snapshot.lines };
}

/**
 * Fold ledger snapshots into the holders file the chart reads.
 * Snapshots are ordered by timestamp. A missing trust line becomes 0.
 * A stored 0 and a negative balance are kept.
 */
export function buildHolders(snapshots: LedgerSnapshot[]): Holders {
  const ordered = snapshots.map((snapshot, index) => readySnapshot(snapshot, index));
  ordered.sort((left, right) => left.timestamp.localeCompare(right.timestamp));

  const holders: Holders = { timestamps: [], accounts: {} };

  ordered.forEach((json, index) => {
    const timestamp = json.timestamp;
    if (!holders.timestamps.includes(timestamp)) {
      holders.timestamps.push(timestamp);
    }
    if (index === 0) holders.startTimestamp = timestamp;
    if (index === ordered.length - 1) holders.endTimestamp = timestamp;

    for (const line of json.lines) {
      if (!line || typeof line.account !== "string" || line.account === "") {
        throw new Error(`Snapshot ${timestamp} is missing an account`);
      }
      if (typeof line.balance !== "string") {
        throw new Error(`Snapshot ${timestamp} is missing a balance for ${line.account}`);
      }
      const balance = holderBalance(line.balance);
      const account = holders.accounts[line.account] ?? {};
      holders.accounts[line.account] = account;
      account.maxHoldings = Math.max(balance, account.maxHoldings ?? 0);
      account[timestamp] = balance;
      if (index === ordered.length - 1) account.now = balance;
    }
  });

  for (const accountName of Object.keys(holders.accounts)) {
    const account = holders.accounts[accountName];
    if (!account) continue;
    for (const timestamp of holders.timestamps) {
      if (account[timestamp] === undefined) account[timestamp] = 0;
    }
    if (account.now === undefined) account.now = 0;
  }

  return holders;
}

function unknownRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

/** Parse a published holders file. Rejects a missing account map or a non-numeric balance. */
export function parseHolders(value: unknown): Holders {
  const record = unknownRecord(value);
  if (!record) throw new Error("Holders file is not an object");
  if (!Array.isArray(record.timestamps)) {
    throw new Error("Holders file is missing timestamps");
  }

  const timestamps: string[] = [];
  for (const timestamp of record.timestamps) {
    if (typeof timestamp !== "string" || timestamp.trim() === "") {
      throw new Error("Holders file has an invalid timestamp");
    }
    timestamps.push(timestamp);
  }

  const accountsRecord = unknownRecord(record.accounts);
  if (!accountsRecord) throw new Error("Holders file is missing accounts");

  const accounts: Holders["accounts"] = {};
  for (const [address, holdings] of Object.entries(accountsRecord)) {
    if (address === "") throw new Error("Holders file has an empty account");
    const entry = unknownRecord(holdings);
    if (!entry) throw new Error(`Holders file has an invalid account ${address}`);
    const parsed: AccountHoldings = {};
    for (const [key, amount] of Object.entries(entry)) {
      if (typeof amount !== "number" || !Number.isFinite(amount)) {
        throw new Error(`Holders file has an invalid balance for ${address}`);
      }
      parsed[key] = amount;
    }
    accounts[address] = parsed;
  }

  const holders: Holders = { timestamps, accounts };
  if (typeof record.startTimestamp === "string" && record.startTimestamp.trim() !== "") {
    holders.startTimestamp = record.startTimestamp;
  }
  if (typeof record.endTimestamp === "string" && record.endTimestamp.trim() !== "") {
    holders.endTimestamp = record.endTimestamp;
  }
  return holders;
}
