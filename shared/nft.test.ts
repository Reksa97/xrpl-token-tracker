import { describe, expect, it } from "vitest";
import {
  accumulateNftHolders,
  addAirdropTransactions,
  holdersWithAirdrops,
  isRareNft,
  parseNftInput,
  toAirdropTransactions,
  type AirdropTransaction,
} from "./nft.ts";

const currency = "5041525259000000000000000000000000000000";

describe("NFT holders", () => {
  it("recognises the rare hand trait", () => {
    expect(
      isRareNft([{ trait_type: "6 Hand", value: "holding the bear" }]),
    ).toBe(true);
    expect(isRareNft([{ trait_type: "6 Hand", value: "empty" }])).toBe(false);
    expect(isRareNft(undefined)).toBe(false);
  });

  it("counts rare and ordinary NFTs per owner", () => {
    const { holders, summarized } = accumulateNftHolders([
      {
        owner: "rOne",
        nftokenID: "A",
        metadata: {
          name: "Parry perch #1",
          attributes: [{ trait_type: "6 Hand", value: "holding the bear" }],
        },
      },
      {
        owner: "rOne",
        nftokenID: "B",
        metadata: {
          name: "Parry perch #2",
          attributes: [{ trait_type: "6 Hand", value: "empty" }],
        },
      },
      {
        owner: "rTwo",
        nftokenID: "C",
        metadata: { name: "Parry perch #3", attributes: [] },
      },
    ]);

    expect(summarized).toHaveLength(3);
    expect(holders.rOne).toMatchObject({
      nftAmount: 2,
      rareNftAmount: 1,
      normalNftAmount: 1,
    });
    expect(holders.rTwo).toMatchObject({
      nftAmount: 1,
      rareNftAmount: 0,
      normalNftAmount: 1,
    });
  });

  it("parses a Bithomp NFT and rejects an entry without an owner", () => {
    expect(
      parseNftInput({
        owner: "rOne",
        nftokenID: "A",
        issuedAt: 12,
        metadata: {
          name: "Parry perch #1",
          attributes: [
            { trait_type: "6 Hand", value: "holding the bear" },
            "skip",
            { trait_type: 1, value: "empty" },
          ],
        },
      }),
    ).toMatchObject({
      owner: "rOne",
      nftokenID: "A",
      issuedAt: 12,
      metadata: { name: "Parry perch #1" },
    });
    expect(isRareNft(parseNftInput({
      owner: "rOne",
      metadata: { attributes: [{ trait_type: "6 Hand", value: "holding the bear" }] },
    }).metadata?.attributes)).toBe(true);
    expect(() => parseNftInput(null)).toThrow(/not an object/);
    expect(() => parseNftInput({ nftokenID: "A" })).toThrow(/missing an owner/);
    expect(() => parseNftInput({ owner: "  " })).toThrow(/missing an owner/);
  });
});

describe("airdrop totals", () => {
  const transactions: AirdropTransaction[] = [
    {
      validated: true,
      hash: "H2",
      close_time_iso: "2024-02-02T00:00:00.000Z",
      tx_json: { Destination: "rOne" },
      meta: { delivered_amount: { currency, value: "3" } },
    },
    {
      validated: false,
      hash: "SKIP",
      close_time_iso: "2024-02-03T00:00:00.000Z",
      tx_json: { Destination: "rOne" },
      meta: { delivered_amount: { currency, value: "100" } },
    },
    {
      validated: true,
      hash: "OTHER",
      close_time_iso: "2024-02-01T00:00:00.000Z",
      tx_json: { Destination: "rOne" },
      meta: { delivered_amount: { currency: "XRP", value: "9" } },
    },
    {
      validated: true,
      hash: "H1",
      close_time_iso: "2024-01-01T00:00:00.000Z",
      tx_json: { Destination: "rOne" },
      meta: { delivered_amount: { currency, value: "2" } },
    },
    {
      validated: true,
      hash: "H3",
      close_time_iso: "2024-03-01T00:00:00.000Z",
      tx_json: { Destination: "rTwo" },
      meta: { delivered_amount: { currency, value: "1" } },
    },
  ];

  it("reads destination and delivered amount from ledger transactions", () => {
    const [parsed] = toAirdropTransactions([
      {
        validated: true,
        hash: "H1",
        close_time_iso: "2024-01-01T00:00:00.000Z",
        tx_json: { Destination: "rOne", TransactionType: "Payment" },
        meta: { delivered_amount: { currency, value: "2" } },
      },
      { validated: true, meta: { delivered_amount: "10" } },
    ]);
    expect(parsed).toMatchObject({
      validated: true,
      hash: "H1",
      tx_json: { Destination: "rOne" },
      meta: { delivered_amount: { currency, value: "2" } },
    });
  });

  it("sums only validated deliveries of the airdrop currency", () => {
    const totals = addAirdropTransactions({}, transactions, currency);
    expect(totals.rOne?.amount).toBe(5);
    expect(totals.rOne?.transactions.map((tx) => tx.hash)).toEqual(["H2", "H1"]);
    expect(totals.rTwo?.amount).toBe(1);
    expect(totals.SKIP).toBeUndefined();
  });

  it("sorts holders by amount and their payments by time", () => {
    const totals = addAirdropTransactions({}, transactions, currency);
    const ranked = holdersWithAirdrops(
      [
        { address: "rOne", nftAmount: 2 },
        { address: "rNone", nftAmount: 1 },
        { address: "rTwo", nftAmount: 1 },
      ],
      totals,
    );

    expect(ranked.map((holder) => holder.address)).toEqual([
      "rNone",
      "rTwo",
      "rOne",
    ]);
    expect(ranked[0]?.recentAirdrops).toBeNull();
    expect(ranked[2]?.recentAirdropsTransactions.map((tx) => tx.hash)).toEqual([
      "H1",
      "H2",
    ]);
  });

  it("sums decimal deliveries exactly and keeps a zero", () => {
    const payment = (value: string, hash: string) => ({
      validated: true,
      hash,
      close_time_iso: "2024-01-01T00:00:00.000Z",
      tx_json: { Destination: "rOne" },
      meta: { delivered_amount: { currency, value } },
    });

    const once = addAirdropTransactions(
      {},
      [payment("0.1", "A"), payment("0.2", "B")],
      currency,
    );
    expect(once.rOne?.amount).toBe(0.3);

    const twice = addAirdropTransactions({}, [payment("0.1", "A")], currency);
    addAirdropTransactions(twice, [payment("0.2", "B")], currency);
    expect(twice.rOne?.amount).toBe(0.3);

    const zero = addAirdropTransactions({}, [payment("0", "Z")], currency);
    const ranked = holdersWithAirdrops([{ address: "rOne" }], zero);
    expect(ranked[0]?.recentAirdrops).toBe(0);
  });

  it("reads a numeric value and a v1 tx field, and skips failed or invalid amounts", () => {
    const [numeric, legacy, failed, invalid] = toAirdropTransactions([
      {
        validated: true,
        hash: "N",
        tx_json: { Destination: "rOne" },
        meta: { TransactionResult: "tesSUCCESS", delivered_amount: { currency, value: 2 } },
      },
      {
        validated: true,
        hash: "V1",
        tx: { Destination: "rLegacy" },
        meta: { delivered_amount: { currency, value: "4" } },
      },
      {
        validated: true,
        hash: "FAIL",
        tx_json: { Destination: "rOne" },
        meta: { TransactionResult: "tecUNFUNDED_PAYMENT", delivered_amount: { currency, value: "9" } },
      },
      {
        validated: true,
        hash: "BAD",
        tx_json: { Destination: "rOne" },
        meta: { delivered_amount: { currency, value: "12abc" } },
      },
    ]);

    expect(numeric?.meta?.delivered_amount?.value).toBe("2");
    expect(legacy?.tx_json?.Destination).toBe("rLegacy");
    expect(failed?.validated).toBe(false);

    if (!numeric || !legacy || !failed || !invalid) {
      throw new Error("expected four parsed transactions");
    }
    const totals = addAirdropTransactions({}, [numeric, legacy, failed, invalid], currency);
    expect(totals.rOne?.amount).toBe(2);
    expect(totals.rLegacy?.amount).toBe(4);
    expect(totals.rOne?.transactions.map((tx) => tx.hash)).toEqual(["N"]);
  });

  it("drops values that are not ledger transactions or amounts", () => {
    const [blank, text, listed, shaped] = toAirdropTransactions([
      null,
      "nope",
      [],
      {
        validated: "true",
        hash: 12,
        close_time_iso: 4,
        tx_json: { Destination: 9 },
        meta: { delivered_amount: { currency, value: Number.NaN } },
      },
    ]);
    expect(blank).toEqual({});
    expect(text).toEqual({});
    expect(listed).toEqual({});
    expect(shaped).toEqual({
      validated: false,
      hash: undefined,
      close_time_iso: undefined,
      tx_json: undefined,
      meta: { delivered_amount: { currency, value: undefined } },
    });

    const totals = addAirdropTransactions(
      {},
      [
        {
          validated: true,
          hash: "NO-DEST",
          tx_json: {},
          meta: { delivered_amount: { currency, value: "1" } },
        },
        {
          validated: true,
          hash: "NO-VALUE",
          tx_json: { Destination: "rOne" },
          meta: { delivered_amount: { currency } },
        },
      ],
      currency,
    );
    expect(totals).toEqual({});
  });
});
