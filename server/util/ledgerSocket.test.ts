import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "xrpl";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { runCollector } from "../collector.ts";
import type { LedgerClient } from "./xrpl.ts";

const closeTime = 784447410;

type Step =
  | { kind: "reply"; result: Record<string, unknown> }
  | { kind: "empty" }
  | { kind: "timeout" }
  | { kind: "close" };

function messageText(data: RawData): string {
  if (typeof data === "string") return data;
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  return Buffer.from(new Uint8Array(data)).toString("utf8");
}

function send(socket: WebSocket, id: unknown, result: Record<string, unknown>) {
  socket.send(
    JSON.stringify({
      id,
      status: "success",
      type: "response",
      result,
    }),
  );
}

async function mockLedger(onCommand: (command: string) => Step) {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  const commands: string[] = [];
  await new Promise<void>((resolve, reject) => {
    server.once("listening", () => resolve());
    server.once("error", reject);
  });
  server.on("connection", (socket) => {
    socket.on("message", (data) => {
      let message: { id?: unknown; command?: unknown };
      try {
        message = JSON.parse(messageText(data)) as { id?: unknown; command?: unknown };
      } catch {
        return;
      }
      const command = typeof message.command === "string" ? message.command : "";
      commands.push(command);
      if (command === "ping" || command === "server_info") {
        send(
          socket,
          message.id,
          command === "server_info" ? { info: { build_version: "test" } } : {},
        );
        return;
      }
      const step = onCommand(command);
      if (step.kind === "reply") send(socket, message.id, step.result);
      else if (step.kind === "empty") send(socket, message.id, {});
      else if (step.kind === "close") socket.close();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("mock ledger socket has no port");
  }
  return {
    url: `ws://127.0.0.1:${address.port}`,
    commands,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

function asLedgerClient(client: Client): LedgerClient {
  return {
    request: (request) =>
      client.request(request as never) as Promise<{ result: Record<string, unknown> }>,
  };
}

describe("collector failures on a mock websocket", () => {
  const directories: string[] = [];
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    await Promise.all(closers.splice(0).map((close) => close().catch(() => undefined)));
    await Promise.all(
      directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  async function tempDir(): Promise<string> {
    const directory = await mkdtemp(path.join(tmpdir(), "xrpl-socket-"));
    directories.push(directory);
    return directory;
  }

  async function collect(
    onCommand: (command: string) => Step,
    mode = "current",
  ): Promise<{ commands: string[]; dataDir: string }> {
    const socket = await mockLedger(onCommand);
    const client = new Client(socket.url, { timeout: 200, connectionTimeout: 1_000 });
    const dataDir = await tempDir();
    closers.push(async () => {
      await Promise.race([
        client.disconnect().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 500)),
      ]);
      await socket.close();
    });
    await client.connect();
    await runCollector({
      client: asLedgerClient(client),
      mode,
      tokenName: "ellis",
      dataDir,
      publicDir: await tempDir(),
      log: () => undefined,
      error: () => undefined,
      sleep: async () => undefined,
    });
    return { commands: socket.commands, dataDir };
  }

  it("retries a timed-out trust-line request and then stores the ledger", async () => {
    let lines = 0;
    const { commands, dataDir } = await collect((command) => {
      if (command === "account_lines") {
        lines += 1;
        if (lines === 1) return { kind: "timeout" };
        return {
          kind: "reply",
          result: {
            ledger_index: 80,
            lines: [{ account: "rA", balance: "-5" }],
          },
        };
      }
      return {
        kind: "reply",
        result: { ledger_index: 80, ledger: { close_time: closeTime } },
      };
    });

    expect(commands.filter((command) => command === "account_lines").length).toBeGreaterThan(1);
    const files = await readdir(dataDir);
    expect(files).toEqual(["ellis-80.json"]);
  }, 15_000);

  it("stops after a dropped connection and does not write a snapshot", async () => {
    const dataDir = await tempDir();
    const socket = await mockLedger((command) => {
      if (command === "account_lines") return { kind: "close" };
      return {
        kind: "reply",
        result: { ledger_index: 80, ledger: { close_time: closeTime } },
      };
    });
    const client = new Client(socket.url, { timeout: 200, connectionTimeout: 1_000 });
    closers.push(async () => {
      await Promise.race([
        client.disconnect().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 500)),
      ]);
      await socket.close();
    });
    await client.connect();

    let failure: unknown;
    try {
      await runCollector({
        client: asLedgerClient(client),
        mode: "current",
        tokenName: "ellis",
        dataDir,
        publicDir: await tempDir(),
        log: () => undefined,
        error: () => undefined,
        sleep: async () => undefined,
      });
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).name).toMatch(
      /DisconnectedError|NotConnectedError|ConnectionError|TimeoutError/,
    );
    expect(socket.commands.filter((command) => command === "account_lines").length).toBeGreaterThan(0);
    expect(await readdir(dataDir)).toEqual([]);
  }, 15_000);

  it("rejects an empty ledger result without retrying or writing a file", async () => {
    const dataDir = await tempDir();
    const socket = await mockLedger(() => ({ kind: "empty" }));
    const client = new Client(socket.url, { timeout: 200, connectionTimeout: 1_000 });
    closers.push(async () => {
      await Promise.race([
        client.disconnect().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 500)),
      ]);
      await socket.close();
    });
    await client.connect();

    await expect(
      runCollector({
        client: asLedgerClient(client),
        mode: "current",
        tokenName: "ellis",
        dataDir,
        publicDir: await tempDir(),
        log: () => undefined,
        error: () => undefined,
        sleep: async () => undefined,
      }),
    ).rejects.toThrow(/missing a ledger index/);
    expect(socket.commands.filter((command) => command === "account_lines")).toEqual([
      "account_lines",
    ]);
    expect(await readdir(dataDir)).toEqual([]);
  }, 15_000);
});
