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

function unknownRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

const RARE_TRAIT = "6 Hand";
const RARE_VALUE = "holding the bear";

export function isRareNft(attributes: NftAttribute[] | undefined): boolean {
  return (attributes ?? []).some(
    (attribute) =>
      attribute.trait_type === RARE_TRAIT && attribute.value === RARE_VALUE,
  );
}

function parseNftAttribute(value: unknown): NftAttribute | undefined {
  const record = unknownRecord(value);
  if (!record) return undefined;
  const attribute: NftAttribute = {};
  if (typeof record.trait_type === "string") attribute.trait_type = record.trait_type;
  if (typeof record.value === "string") attribute.value = record.value;
  return attribute;
}

/** Read one Bithomp NFT. An entry without an owner cannot be counted. */
export function parseNftInput(value: unknown): NftInput {
  const record = unknownRecord(value);
  if (!record) throw new Error("NFT entry is not an object");
  if (typeof record.owner !== "string" || record.owner.trim() === "") {
    throw new Error("NFT entry is missing an owner");
  }

  const nft: NftInput = { owner: record.owner };
  if (typeof record.nftokenID === "string") nft.nftokenID = record.nftokenID;
  if (typeof record.issuedAt === "string" || typeof record.issuedAt === "number") {
    nft.issuedAt = record.issuedAt;
  }

  const metadata = unknownRecord(record.metadata);
  if (metadata) {
    const attributes: NftAttribute[] = [];
    if (Array.isArray(metadata.attributes)) {
      for (const attribute of metadata.attributes) {
        const parsed = parseNftAttribute(attribute);
        if (parsed) attributes.push(parsed);
      }
    }
    nft.metadata = {
      ...(typeof metadata.name === "string" ? { name: metadata.name } : {}),
      attributes,
    };
  }
  return nft;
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
  const record = unknownRecord(meta);
  if (!record) return true;
  const result = record.TransactionResult;
  return result === undefined || result === "tesSUCCESS";
}

export function toAirdropTransactions(transactions: readonly unknown[]): AirdropTransaction[] {
  return transactions.map((tx) => {
    const record = unknownRecord(tx);
    if (!record) return {};
    const payment = unknownRecord(record.tx_json) ?? unknownRecord(record.tx);
    const destination = payment?.Destination;
    const meta = unknownRecord(record.meta);
    const amount = meta ? unknownRecord(meta.delivered_amount) : undefined;
    const value = amount ? decimalString(amount.value) : undefined;
    const currency = amount && typeof amount.currency === "string" ? amount.currency : undefined;

    return {
      validated: record.validated === true && engineSucceeded(meta),
      hash: typeof record.hash === "string" ? record.hash : undefined,
      close_time_iso:
        typeof record.close_time_iso === "string" ? record.close_time_iso : undefined,
      tx_json: typeof destination === "string" ? { Destination: destination } : undefined,
      meta:
        amount && (currency !== undefined || value !== undefined)
          ? { delivered_amount: { currency, value } }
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
