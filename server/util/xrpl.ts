import { Client, rippleTimeToISOTime } from "xrpl";

export function ledgerCloseDate(closeTime: number): Date {
  return new Date(rippleTimeToISOTime(closeTime));
}

export const getLedgerIndexTime = async (
  client: Client,
  ledgerIndex: number | "validated",
) => {
  const response = await client.request({
    command: "ledger",
    ledger_index: ledgerIndex,
  });
  console.log(response.result.ledger.close_time);
  return ledgerCloseDate(response.result.ledger.close_time);
};

export const getLedgerIndexData = async (
  client: Client,
  ledgerIndex: number | "validated",
) => {
  const response = await client.request({
    command: "ledger",
    ledger_index: ledgerIndex,
  });
  console.log(response.result.ledger.close_time);
  return {
    index: response.result.ledger_index,
    date: ledgerCloseDate(response.result.ledger.close_time),
  };
};
