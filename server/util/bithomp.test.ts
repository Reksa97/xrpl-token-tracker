import { afterEach, describe, expect, it, vi } from "vitest";
import { bithompRequest } from "./bithomp.ts";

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
});
