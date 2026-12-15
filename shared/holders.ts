import type { Holders, LedgerSnapshot } from "./types.ts";

/** Issuer trust-line balances are the negative of the holder balance. */
export function holderBalance(lineBalance: string): number {
  return parseFloat(lineBalance) * -1;
}

/**
 * Fold ledger snapshots into the holders file the chart reads.
 * Snapshots must already be in filename order. Missing balances become 0.
 */
export function buildHolders(snapshots: LedgerSnapshot[]): Holders {
  const holders: Holders = { timestamps: [], accounts: {} };

  snapshots.forEach((json, index) => {
    const timestamp = json.timestamp as string;
    holders.timestamps.push(timestamp);
    if (index === 0) {
      holders.startTimestamp = timestamp;
    }
    if (index === snapshots.length - 1) {
      holders.endTimestamp = timestamp;
    }

    for (const line of json.lines) {
      const balance = holderBalance(line.balance);
      if (!holders.accounts[line.account]) {
        holders.accounts[line.account] = {};
      }
      const account = holders.accounts[line.account];
      account.maxHoldings = Math.max(balance, account.maxHoldings ?? 0);
      account[timestamp] = balance;
      if (index === snapshots.length - 1) {
        account.now = balance;
      }
    }
  });

  for (const accountName of Object.keys(holders.accounts)) {
    const account = holders.accounts[accountName];
    for (const timestamp of holders.timestamps) {
      if (!account[timestamp]) {
        account[timestamp] = 0;
      }
    }
    if (!account.now) {
      account.now = 0;
    }
  }

  return holders;
}
