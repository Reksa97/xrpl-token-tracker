import { afterEach, describe, expect, it, vi } from "vitest";
import { bithompRequest, isRetryableStatus, readBithompJson } from "./bithomp.ts";

describe("bithompRequest", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends a GET request with the API token header", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response("{}", { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await bithompRequest("https://example.test/nfts", "test-token");

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://example.test/nfts");
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        "x-bithomp-token": "test-token",
      },
    });
  });

  it("retries a server error and does not retry a rejected token", async () => {
    const sleep = async () => undefined;
    let attempts = 0;
    const flaky = async () => {
      attempts += 1;
      if (attempts === 1) return new Response("busy", { status: 503 });
      return Response.json({ ok: true });
    };
    await expect(readBithompJson("https://example.test/nfts", "secret-token", flaky, sleep)).resolves.toEqual({
      ok: true,
    });
    expect(attempts).toBe(2);

    let denied = 0;
    const reject = async () => {
      denied += 1;
      return new Response("no", { status: 401 });
    };
    await expect(
      readBithompJson("https://example.test/nfts", "secret-token", reject, sleep),
    ).rejects.toThrow(/status 401/);
    expect(denied).toBe(1);
  });

  it("retries a dropped connection", async () => {
    let attempts = 0;
    const dropped = async () => {
      attempts += 1;
      if (attempts === 1) throw new TypeError("network down");
      return Response.json({ nfts: [] });
    };
    await expect(
      readBithompJson("https://example.test/nfts", "secret-token", dropped, async () => undefined),
    ).resolves.toEqual({ nfts: [] });
    expect(attempts).toBe(2);
  });

  it("retries a rate limit and a non-error failure, and keeps a client error", async () => {
    expect(isRetryableStatus(429)).toBe(true);
    expect(isRetryableStatus(500)).toBe(true);
    expect(isRetryableStatus(503)).toBe(true);
    expect(isRetryableStatus(200)).toBe(false);
    expect(isRetryableStatus(404)).toBe(false);

    let limited = 0;
    const rateLimit = async () => {
      limited += 1;
      if (limited === 1) return new Response("slow", { status: 429 });
      return Response.json({ ok: true });
    };
    await expect(
      readBithompJson("https://example.test/nfts", "secret-token", rateLimit, async () => undefined),
    ).resolves.toEqual({ ok: true });
    expect(limited).toBe(2);

    let dropped = 0;
    const broken = async () => {
      dropped += 1;
      throw "down";
    };
    await expect(
      readBithompJson("https://example.test/nfts", "secret-token", broken, async () => undefined),
    ).rejects.toThrow("Bithomp request failed");
    expect(dropped).toBe(4);
  });

  it("gives up after four rate-limit replies and records the retry delays", async () => {
    const delays: number[] = [];
    let attempts = 0;
    const limited = async () => {
      attempts += 1;
      return new Response("slow", { status: 429 });
    };
    await expect(
      readBithompJson("https://example.test/nfts", "secret-token", limited, async (ms) => {
        delays.push(ms);
      }),
    ).rejects.toThrow(/status 429/);
    expect(attempts).toBe(4);
    expect(delays).toEqual([200, 500, 1000]);
  });
});
