import { parseLedgerAmount } from "./amount.ts";
import type { Holders, LedgerSnapshot } from "./types.ts";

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

/**
 * Fold ledger snapshots into the holders file the chart reads.
 * Snapshots are ordered by timestamp. A missing trust line becomes 0.
 * A stored 0 and a negative balance are kept.
 */
export function buildHolders(snapshots: LedgerSnapshot[]): Holders {
  const ordered = snapshots.map((snapshot, index) => {
    const label = index + 1;
    if (!snapshot || typeof snapshot !== "object") {
      throw new Error(`Snapshot ${label} is not an object`);
    }
    if (typeof snapshot.timestamp !== "string" || snapshot.timestamp.trim() === "") {
      throw new Error(`Snapshot ${label} is missing a timestamp`);
    }
    if (!Array.isArray(snapshot.lines)) {
      throw new Error(`Snapshot ${label} is missing trust lines`);
    }
    return snapshot;
  });
  ordered.sort((left, right) => left.timestamp!.localeCompare(right.timestamp!));

  const holders: Holders = { timestamps: [], accounts: {} };

  ordered.forEach((json, index) => {
    const timestamp = json.timestamp as string;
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
    for (const timestamp of holders.timestamps) {
      if (account[timestamp] === undefined) account[timestamp] = 0;
    }
    if (account.now === undefined) account.now = 0;
  }

  return holders;
}
