import { RetryableError, withRetry } from "./retry.ts";

export const bithompRequest = (
  url: string,
  apiToken: string,
  fetchImpl: typeof fetch = fetch,
) =>
  fetchImpl(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      "x-bithomp-token": apiToken,
    },
  });

export function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export async function readBithompJson(
  url: string,
  apiToken: string,
  fetchImpl: typeof fetch = fetch,
  sleep?: (ms: number) => Promise<void>,
): Promise<unknown> {
  return withRetry(
    async () => {
      let response: Response;
      try {
        response = await bithompRequest(url, apiToken, fetchImpl);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Bithomp request failed";
        throw new RetryableError(message);
      }
      if (isRetryableStatus(response.status)) {
        throw new RetryableError(`Bithomp request failed with status ${response.status}`);
      }
      if (!response.ok) {
        throw new Error(`Bithomp request failed with status ${response.status}`);
      }
      return response.json() as Promise<unknown>;
    },
    { sleep },
  );
}
