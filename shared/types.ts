export type AccountHoldings = {
  [key: string]: number | undefined;
  maxHoldings?: number;
  now?: number;
};

export type Holders = {
  startTimestamp?: string;
  endTimestamp?: string;
  timestamps: string[];
  accounts: {
    [account: string]: AccountHoldings;
  };
};

export type SnapshotLine = {
  account: string;
  balance: string;
};

export type LedgerSnapshot = {
  timestamp?: string;
  lines: SnapshotLine[];
  ledger_index?: number;
};
