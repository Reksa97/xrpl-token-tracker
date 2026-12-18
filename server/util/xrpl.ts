import type { AccountLinesRequest, AccountTxRequest, Client, LedgerRequest } from "xrpl";
import { rippleTimeToISOTime } from "xrpl";
import { RetryableError, withRetry } from "./retry.ts";

type ReadOnlyLedgerRequest = AccountLinesRequest | AccountTxRequest | LedgerRequest;

export type LedgerClient = {
  request: (
    request: Record<string, unknown>,
  ) => Promise<{ result: Record<string, unknown> }>;
};

export type ReadOptions = {
  sleep?: (ms: number) => Promise<void>;
  maxPages?: number;
};

const READ_ONLY_COMMANDS = new Set(["account_lines", "ledger", "account_tx"]);

const RETRYABLE_CODES = new Set([
  "tooBusy",
  "noNetwork",
  "timeout",
  "slowDown",
  "disconnected",
  "serverBusy",
]);

const RETRYABLE_NAMES = new Set([
  "NotConnectedError",
  "DisconnectedError",
  "TimeoutError",
  "RippledNotInitializedError",
  "ConnectionError",
]);

export function ledgerCloseDate(closeTime: number): Date {
  return new Date(rippleTimeToISOTime(closeTime));
}

export function xrplErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const data = (error as { data?: unknown }).data;
  if (!data || typeof data !== "object") return undefined;
  const code = (data as { error?: unknown }).error;
  return typeof code === "string" && code !== "" ? code : undefined;
}

export function isLedgerMissing(error: unknown): boolean {
  const code = xrplErrorCode(error);
  if (code === "ledgerNotFound" || code === "lgrNotFound") return true;
  return error instanceof Error && /lgrNotFound|ledgerNotFound/.test(error.message);
}

export function isRetryableXrplError(error: unknown): boolean {
  if (error instanceof RetryableError) return true;
  if (isLedgerMissing(error)) return false;
  const code = xrplErrorCode(error);
  if (code && RETRYABLE_CODES.has(code)) return true;
  return error instanceof Error && RETRYABLE_NAMES.has(error.name);
}

export function assertReadOnlyCommand(command: unknown): void {
  if (typeof command !== "string" || !READ_ONLY_COMMANDS.has(command)) {
    throw new Error(`Refusing to send XRPL command "${String(command)}"`);
  }
}

function readOnlyLedgerRequest(request: Record<string, unknown>): ReadOnlyLedgerRequest {
  assertReadOnlyCommand(request.command);
  return request as ReadOnlyLedgerRequest;
}

/** Adapt an xrpl.js client to the read-only ledger interface. Other commands are refused. */
export function toLedgerClient(client: Pick<Client, "request">): LedgerClient {
  return {
    request: async (request) => {
      const response = await client.request(readOnlyLedgerRequest(request));
      return response as { result: Record<string, unknown> };
    },
  };
}

export async function readOnlyRequest(
  client: LedgerClient,
  request: Record<string, unknown>,
  options?: ReadOptions,
): Promise<{ result: Record<string, unknown> }> {
  assertReadOnlyCommand(request.command);
  return withRetry(() => client.request(request), {
    sleep: options?.sleep,
    isRetryable: isRetryableXrplError,
  });
}

export function ledgerResult(
  response: { result?: unknown } | undefined,
  label: string,
): Record<string, unknown> {
  const result = response?.result;
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new Error(`${label} response is empty`);
  }
  return result as Record<string, unknown>;
}

export async function getLedgerIndexData(
  client: LedgerClient,
  ledgerIndex: number | "validated",
  options?: ReadOptions,
): Promise<{ index: number; date: Date }> {
  const response = await readOnlyRequest(
    client,
    { command: "ledger", ledger_index: ledgerIndex },
    options,
  );
  const result = ledgerResult(response, "Ledger");
  const ledger = result.ledger;
  const index = result.ledger_index;
  const closeTime =
    ledger && typeof ledger === "object"
      ? (ledger as { close_time?: unknown }).close_time
      : undefined;
  if (typeof index !== "number" || !Number.isSafeInteger(index)) {
    throw new Error("Ledger response is missing a ledger index");
  }
  if (typeof closeTime !== "number") {
    throw new Error("Ledger response is missing a close time");
  }
  return { index, date: ledgerCloseDate(closeTime) };
}

export async function getLedgerIndexTime(
  client: LedgerClient,
  ledgerIndex: number | "validated",
  options?: ReadOptions,
): Promise<Date> {
  const info = await getLedgerIndexData(client, ledgerIndex, options);
  return info.date;
}

export type TrustLinesPage = {
  ledgerIndex: number;
  lines: unknown[];
  result: Record<string, unknown>;
};

function markerKey(marker: unknown): string {
  return JSON.stringify(marker);
}

export async function fetchTrustLines(
  client: LedgerClient,
  account: string,
  ledgerIndex: number | "validated",
  options?: ReadOptions,
): Promise<TrustLinesPage> {
  const maxPages = options?.maxPages ?? 100;
  let pinned: number | undefined;
  let first: Record<string, unknown> | undefined;
  let marker: unknown;
  let previousMarker: string | undefined;
  const lines: unknown[] = [];

  for (let page = 1; page <= maxPages; page++) {
    const request: Record<string, unknown> = {
      command: "account_lines",
      account,
      ledger_index: pinned ?? ledgerIndex,
      limit: 400,
    };
    if (marker !== undefined) request.marker = marker;

    const response = await readOnlyRequest(client, request, options);
    const result = ledgerResult(response, "account_lines");
    first ??= result;

    const pageIndex = result.ledger_index;
    if (typeof pageIndex !== "number" || !Number.isSafeInteger(pageIndex)) {
      throw new Error("account_lines response is missing a ledger index");
    }
    if (pinned === undefined) pinned = pageIndex;
    if (pageIndex !== pinned) {
      throw new Error(`Trust line page returned ledger ${pageIndex}, expected ${pinned}`);
    }

    if (!Array.isArray(result.lines)) {
      throw new Error("account_lines response is missing trust lines");
    }
    lines.push(...result.lines);

    const next = result.marker;
    if (next === undefined || next === null || next === "") {
      return { ledgerIndex: pinned, lines, result: first };
    }
    const key = markerKey(next);
    if (key === previousMarker) {
      throw new Error("account_lines pagination returned a repeated marker");
    }
    previousMarker = key;
    marker = next;
  }

  throw new Error("account_lines pagination exceeded the page limit");
}
