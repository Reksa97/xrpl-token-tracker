import type { Holders } from "./types.ts";

export function getSupply(token: string): number {
  switch (token) {
    case "ellis":
      return 58_900_000;
    case "parry":
      return 549_000_000;
    default:
      return 0;
  }
}

/** Median of positive balances. A single positive value has no median. */
export function calculateMedian(values: number[]): number | undefined {
  const filteredValues = values.filter((value) => value > 0);
  if (filteredValues.length <= 1) return undefined;
  filteredValues.sort((a, b) => a - b);
  const mid = Math.floor(filteredValues.length / 2);
  return filteredValues.length % 2 !== 0
    ? filteredValues[mid]
    : (filteredValues[mid - 1] + filteredValues[mid]) / 2;
}

export function calculateAverage(values: number[]): number | undefined {
  const filteredValues = values.filter((value) => value > 0);
  if (filteredValues.length === 0) return undefined;
  const sum = filteredValues.reduce((total, value) => total + value, 0);
  return sum / filteredValues.length;
}

export function getColorFromAddress(address: string): string {
  let hash = 0;
  for (let i = 0; i < address.length; i++) {
    hash = address.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = (hash % 60) + 120;
  return `hsl(${hue}, 70%, 50%)`;
}

export type ChartRow = {
  timestamp: string;
  median: number | undefined;
  average: number | undefined;
  [account: string]: string | number | undefined;
};

export function buildChartData(holders: Holders): ChartRow[] {
  return holders.timestamps.map((timestamp) => {
    const addresses = Object.keys(holders.accounts);
    const values = addresses.map(
      (address) => holders.accounts[address][timestamp] ?? 0,
    );
    const row: ChartRow = {
      timestamp,
      median: calculateMedian(values),
      average: calculateAverage(values),
    };
    for (const address of addresses) {
      row[address] = holders.accounts[address][timestamp] ?? 0;
    }
    return row;
  });
}

export function validateAmountRange(minAmount: string, maxAmount: string): string {
  const minText = minAmount.trim();
  const maxText = maxAmount.trim();
  if (minText !== "" && Number.isNaN(Number(minAmount))) {
    return "Invalid minimum number";
  }
  if (maxText !== "" && Number.isNaN(Number(maxAmount))) {
    return "Invalid maximum number";
  }
  if (minText !== "" && maxText !== "" && parseFloat(minText) >= parseFloat(maxText)) {
    return "Minimum must be less than maximum";
  }
  return "";
}

export function parseOptionalAmount(value: string): number | undefined {
  const text = value.trim();
  if (text === "" || Number.isNaN(Number(value))) return undefined;
  return parseFloat(text);
}

export function filterAddresses(
  accounts: Holders["accounts"],
  parsedMin: number | undefined,
  parsedMax: number | undefined,
  filterByMax: boolean,
): string[] {
  return Object.keys(accounts).filter((address) => {
    const raw = filterByMax
      ? accounts[address].maxHoldings
      : accounts[address].now;
    const value = raw ?? Number.NaN;

    if (parsedMin !== undefined && parsedMax !== undefined) {
      return value > parsedMin && value < parsedMax;
    }
    if (parsedMin !== undefined) {
      return value > parsedMin;
    }
    if (parsedMax !== undefined) {
      return value < parsedMax;
    }
    return true;
  });
}

export function sortAddresses(accounts: Holders["accounts"]): string[] {
  return Object.keys(accounts).sort((a, b) => {
    const diff = (accounts[b].now ?? 0) - (accounts[a].now ?? 0);
    if (diff === 0) {
      return (accounts[b].maxHoldings ?? 0) - (accounts[a].maxHoldings ?? 0);
    }
    return diff;
  });
}

export type HolderEntry = {
  dataKey?: string | number;
  value?: number | string;
  color?: string;
  name?: string;
};

export function topHolderEntries(
  payload: HolderEntry[],
  limit = 10,
): HolderEntry[] {
  return payload
    .filter((entry) => entry.dataKey !== "median" && entry.dataKey !== "average")
    .sort((a, b) => Number(b.value) - Number(a.value))
    .slice(0, limit);
}
