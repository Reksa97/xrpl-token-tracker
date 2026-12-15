import { writeFile } from "node:fs/promises";
import { Client } from "xrpl";
import {
  accumulateNftHolders,
  addAirdropTransactions,
  holdersWithAirdrops,
  toAirdropTransactions,
  type AirdropTotals,
  type NftInput,
} from "../../shared/nft.ts";
import { bithompRequest } from "./bithomp.ts";
import { getLedgerIndexData } from "./xrpl.ts";

const nftCollections: Record<
  string,
  {
    issuer: string;
    airdropAddress: string;
    airdropCurrency: string;
    taxon: number;
    prefix: string;
  }
> = {
  parry: {
    issuer: "rnduQyj5e5KDrJjHrgJc8VkrnaNCJVB4LC",
    airdropAddress: "rPARRYa275XRBtPQ4wTxvHJuzYjNFS6ibR",
    airdropCurrency: "5041525259000000000000000000000000000000",
    taxon: 33,
    prefix: "parrypixel",
  },
};

export const processNFT = async (client: Client, tokenNameArg = "parry") => {
  const apiToken = process.env.BITHOMP_API_KEY;
  if (!apiToken) {
    throw new Error("BITHOMP_API_KEY is required");
  }
  console.log("Processing NFTs", tokenNameArg);
  const collection = nftCollections[tokenNameArg];
  if (!collection) {
    throw new Error(`Unknown NFT collection: ${tokenNameArg}`);
  }
  const { prefix, airdropAddress, airdropCurrency, taxon, issuer } = collection;
  const response = await bithompRequest(
    `https://xrplexplorer.com/api/v2/nfts?issuer=${issuer}&taxon=${taxon}&limit=100`,
    apiToken,
  );
  const fullApiResponse = (await response.json()) as { nfts?: NftInput[] };
  const { holders: holdersMap, summarized } = accumulateNftHolders(
    fullApiResponse.nfts ?? [],
  );

  const holderList = Object.values(holdersMap);
  const totalHolders = holderList.length;
  const totalNfts = summarized.length;

  const { index } = await getLedgerIndexData(client, "validated");

  let airdropStatus = await client.request({
    command: "account_tx",
    account: airdropAddress,
    limit: 30,
    ledger_index_min: index - 100000,
    ledger_index_max: index,
    forward: false,
  });

  const recentAirdrops: AirdropTotals = {};
  let transactionsAmount = airdropStatus.result.transactions.length;
  addAirdropTransactions(
    recentAirdrops,
    toAirdropTransactions(airdropStatus.result.transactions),
    airdropCurrency,
  );

  while (airdropStatus.result.marker) {
    airdropStatus = await client.request({
      command: "account_tx",
      account: airdropAddress,
      limit: 30,
      marker: airdropStatus.result.marker,
      forward: false,
    });

    transactionsAmount += airdropStatus.result.transactions.length;
    addAirdropTransactions(
      recentAirdrops,
      toAirdropTransactions(airdropStatus.result.transactions),
      airdropCurrency,
    );
  }

  const holders = holdersWithAirdrops(holderList, recentAirdrops);

  console.log(summarized);
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  await writeFile(
    `nft_data/${prefix}-balances-${timestamp}.json`,
    JSON.stringify(
      {
        totalHolders,
        totalNfts,
        transactionsAmount,
        holders,
        recentAirdrops,
        airdropStatus,
        fullApiResponse,
      },
      null,
      2,
    ),
  );
};
