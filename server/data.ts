import { Client } from "xrpl";
import { defaultTokenName, runCollector, tokens, type TokenName } from "./collector.ts";
import { isDirectRun } from "./runtime.ts";
import type { LedgerClient } from "./util/xrpl.ts";

export { tokens, type TokenName };

function asLedgerClient(client: Client): LedgerClient {
  return {
    request: (request) =>
      client.request(request as never) as Promise<{ result: Record<string, unknown> }>,
  };
}

if (isDirectRun(import.meta.url)) {
  const mode = process.argv[2];
  const tokenName = defaultTokenName(mode, process.argv[3]);
  const xrplUrl = process.env.XRPL ?? "wss://s2.ripple.com/";
  console.log("Connecting to XRPL");
  const client = new Client(xrplUrl);
  try {
    await client.connect();
    await runCollector({
      client: asLedgerClient(client),
      mode,
      tokenName,
      startLedger: process.argv[4],
    });
  } finally {
    await client.disconnect().catch(() => undefined);
  }
}
