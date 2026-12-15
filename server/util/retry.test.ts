import { describe, expect, it } from "vitest";
import { RetryableError, withRetry } from "./retry.ts";

describe("withRetry", () => {
  it("retries a retryable failure and then returns the result", async () => {
    const delays: number[] = [];
    let attempts = 0;
    const result = await withRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) throw new RetryableError("busy");
        return "ok";
      },
      { sleep: async (ms) => { delays.push(ms); } },
    );

    expect(result).toBe("ok");
    expect(attempts).toBe(3);
    expect(delays).toEqual([200, 500]);
  });

  it("does not retry a permanent failure", async () => {
    const delays: number[] = [];
    let attempts = 0;
    await expect(
      withRetry(
        async () => {
          attempts += 1;
          throw new Error("ledgerNotFound");
        },
        { sleep: async (ms) => { delays.push(ms); } },
      ),
    ).rejects.toThrow("ledgerNotFound");
    expect(attempts).toBe(1);
    expect(delays).toEqual([]);
  });

  it("throws the last error when the attempts run out", async () => {
    let attempts = 0;
    await expect(
      withRetry(
        async () => {
          attempts += 1;
          throw new RetryableError("still busy");
        },
        { attempts: 3, sleep: async () => undefined },
      ),
    ).rejects.toThrow("still busy");
    expect(attempts).toBe(3);
  });
});
