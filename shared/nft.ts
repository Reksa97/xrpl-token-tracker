import { addLedgerAmounts, normalizeLedgerAmount, parseLedgerAmount } from "./amount.ts";

export type NftAttribute = {
  trait_type?: string;
  value?: string;
};

export type NftInput = {
  owner: string;
  nftokenID?: string;
  issuedAt?: string | number;
  metadata?: {
    name?: string;
    attributes?: NftAttribute[];
  };
};

export type NftRecord = {
  name?: string;
  nftokenID?: string;
  isRare: boolean;
  issuedAt?: string | number;
};

export type HolderAccumulator = {
  address: string;
  nftAmount: number;
  rareNftAmount: number;
  normalNftAmount: number;
  nfts: NftRecord[];
};

export type AirdropTransaction = {
  validated?: boolean;
  hash?: string;
  close_time_iso?: string;
  tx_json?: { Destination?: string };
  meta?: {
    delivered_amount?: {
      currency?: string;
      value?: string;
    };
  };
};

export type AirdropRecord = {
  hash?: string;
  close_time_iso?: string;
  delivered_amount?: {
    currency?: string;
    value?: string;
  };
};

export type AirdropTotals = Record<
  string,
  { amount: number; transactions: AirdropRecord[] }
>;

const exactAmounts = new WeakMap<object, string>();

const RARE_TRAIT = "6 Hand";
const RARE_VALUE = "holding the bear";

export function isRareNft(attributes: NftAttribute[] | undefined): boolean {
  return (attributes ?? []).some(
    (attribute) =>
      attribute.trait_type === RARE_TRAIT && attribute.value === RARE_VALUE,
  );
}

export function accumulateNftHolders(nfts: NftInput[]): {
  holders: Record<string, HolderAccumulator>;
  summarized: { owner: string; name?: string; issuedAt?: string | number }[];
} {
  const holders: Record<string, HolderAccumulator> = {};
  const summarized = nfts.map((nft) => {
    const previous = holders[nft.owner];
    const nftAmount = previous ? previous.nftAmount + 1 : 1;
    const nftRecord: NftRecord = {
      name: nft.metadata?.name,
      nftokenID: nft.nftokenID,
      isRare: isRareNft(nft.metadata?.attributes),
      issuedAt: nft.issuedAt,
    };
    const rareNftAmount = (previous?.rareNftAmount ?? 0) + (nftRecord.isRare ? 1 : 0);

    holders[nft.owner] = {
      address: nft.owner,
      nftAmount,
      rareNftAmount,
      normalNftAmount: nftAmount - rareNftAmount,
      nfts: previous ? [...previous.nfts, nftRecord] : [nftRecord],
    };

    return {
      owner: nft.owner,
      name: nft.metadata?.name,
      issuedAt: nft.issuedAt,
    };
  });

  return { holders, summarized };
}

function decimalString(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function engineSucceeded(meta: unknown): boolean {
  if (!meta || typeof meta !== "object") return true;
  const result = (meta as { TransactionResult?: unknown }).TransactionResult;
  return result === undefined || result === "tesSUCCESS";
}

export function toAirdropTransactions(transactions: readonly unknown[]): AirdropTransaction[] {
  return transactions.map((tx) => {
    if (!tx || typeof tx !== "object") return {};
    const record = tx as {
      validated?: unknown;
      hash?: unknown;
      close_time_iso?: unknown;
      tx_json?: { Destination?: unknown };
      tx?: { Destination?: unknown };
      meta?: { delivered_amount?: unknown; TransactionResult?: unknown };
    };
    const payment = record.tx_json ?? record.tx;
    const destination = payment?.Destination;
    const delivered = record.meta?.delivered_amount;
    const amount =
      delivered && typeof delivered === "object"
        ? (delivered as { currency?: unknown; value?: unknown })
        : undefined;
    const value = amount ? decimalString(amount.value) : undefined;

    return {
      validated: record.validated === true && engineSucceeded(record.meta),
      hash: typeof record.hash === "string" ? record.hash : undefined,
      close_time_iso:
        typeof record.close_time_iso === "string"
          ? record.close_time_iso
          : undefined,
      tx_json:
        typeof destination === "string" ? { Destination: destination } : undefined,
      meta:
        amount && (typeof amount.currency === "string" || value !== undefined)
          ? {
              delivered_amount: {
                currency: typeof amount.currency === "string" ? amount.currency : undefined,
                value,
              },
            }
          : undefined,
    };
  });
}

function previousExact(recent: AirdropTotals, destination: string): string {
  const record = recent[destination];
  if (!record) return "0";
  return exactAmounts.get(record) ?? normalizeLedgerAmount(String(record.amount)) ?? "0";
}

export function addAirdropTransactions(
  recent: AirdropTotals,
  transactions: AirdropTransaction[],
  currency: string,
): AirdropTotals {
  for (const tx of transactions) {
    const value = tx.meta?.delivered_amount?.value;
    if (
      !tx.validated ||
      tx.meta?.delivered_amount?.currency !== currency ||
      !tx.tx_json?.Destination ||
      value === undefined
    ) {
      continue;
    }

    const exactValue = normalizeLedgerAmount(value);
    if (!exactValue) continue;
    const sum = addLedgerAmounts(previousExact(recent, tx.tx_json.Destination), exactValue);
    const amount = sum === undefined ? undefined : parseLedgerAmount(sum);
    if (sum === undefined || amount === undefined) continue;

    const destination = tx.tx_json.Destination;
    const recorded: AirdropRecord = {
      hash: tx.hash,
      close_time_iso: tx.close_time_iso,
      delivered_amount: tx.meta.delivered_amount,
    };
    const next = {
      amount,
      transactions: [...(recent[destination]?.transactions ?? []), recorded],
    };
    exactAmounts.set(next, sum);
    recent[destination] = next;
  }
  return recent;
}

export function holdersWithAirdrops<T extends { address: string }>(
  holders: T[],
  recentAirdrops: AirdropTotals,
): (T & {
  recentAirdrops: number | null;
  recentAirdropsTransactions: AirdropRecord[];
})[] {
  return holders
    .map((holder) => ({
      ...holder,
      recentAirdrops: recentAirdrops[holder.address]?.amount ?? null,
      recentAirdropsTransactions: (
        recentAirdrops[holder.address]?.transactions ?? []
      )
        .slice()
        .sort((a, b) =>
          (a.close_time_iso ?? "").localeCompare(b.close_time_iso ?? ""),
        ),
    }))
    .sort((a, b) => (a.recentAirdrops ?? 0) - (b.recentAirdrops ?? 0));
}
