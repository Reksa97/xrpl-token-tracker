import {
  defaultTokenName,
  runCollector,
  type CollectorOptions,
} from "./collector.ts";
import { isDirectRun } from "./runtime.ts";
import type { LedgerClient } from "./util/xrpl.ts";

export { tokens, type TokenName } from "./collector.ts";

export type LedgerConnection = {
  client: LedgerClient;
  disconnect: () => Promise<void>;
};

export function modeNeedsLedger(mode: string | undefined): boolean {
  return mode !== "process";
}

export function ledgerEndpoint(env: NodeJS.ProcessEnv = process.env): string {
  return env.XRPL ?? "wss://s2.ripple.com/";
}

export async function openLedger(url: string): Promise<LedgerConnection> {
  const { Client } = await import("xrpl");
  const client = new Client(url);
  await client.connect();
  return {
    client: {
      request: (request) =>
        client.request(request as never) as Promise<{ result: Record<string, unknown> }>,
    },
    disconnect: async () => {
      await client.disconnect();
    },
  };
}

export type DataCommandOptions = Omit<CollectorOptions, "client" | "mode" | "tokenName"> & {
  mode: string | undefined;
  tokenName?: string;
  xrplUrl?: string;
  env?: NodeJS.ProcessEnv;
  open?: (url: string) => Promise<LedgerConnection>;
};

export async function runDataCommand(options: DataCommandOptions): Promise<void> {
  const mode = options.mode;
  const tokenName = defaultTokenName(mode, options.tokenName);
  const collectorOptions: Omit<CollectorOptions, "client" | "mode" | "tokenName"> = {
    startLedger: options.startLedger,
    dataDir: options.dataDir,
    publicDir: options.publicDir,
    nftDir: options.nftDir,
    apiToken: options.apiToken,
    fetchImpl: options.fetchImpl,
    sleep: options.sleep,
    log: options.log,
    error: options.error,
    now: options.now,
    maxPages: options.maxPages,
  };

  if (!modeNeedsLedger(mode)) {
    await runCollector({ ...collectorOptions, mode, tokenName });
    return;
  }

  const log = options.log ?? console.log;
  const url = options.xrplUrl ?? ledgerEndpoint(options.env ?? process.env);
  log("Connecting to XRPL");
  const connection = await (options.open ?? openLedger)(url);
  try {
    await runCollector({
      ...collectorOptions,
      client: connection.client,
      mode,
      tokenName,
    });
  } finally {
    await connection.disconnect().catch(() => undefined);
  }
}

if (isDirectRun(import.meta.url)) {
  await runDataCommand({
    mode: process.argv[2],
    tokenName: process.argv[3],
    startLedger: process.argv[4],
  });
}
