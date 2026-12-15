import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { modeNeedsLedger, runDataCommand } from "./data.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const blockNetwork = `
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";

const marker = process.env.NETWORK_MARKER;
function opened(kind) {
  if (marker) fs.appendFileSync(marker, kind + "\\n");
  throw new Error("network opened: " + kind);
}
net.connect = () => opened("net.connect");
tls.connect = () => opened("tls.connect");
net.Socket.prototype.connect = function connect() {
  opened("socket.connect");
};
http.request = () => opened("http.request");
https.request = () => opened("https.request");
http.get = () => opened("http.get");
https.get = () => opened("https.get");
globalThis.fetch = () => opened("fetch");
globalThis.WebSocket = class BlockedWebSocket {
  constructor() {
    opened("WebSocket");
  }
};
`;

describe("process command", () => {
  const directories: string[] = [];

  afterEach(async () => {
    await Promise.all(
      directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  async function tempDir(): Promise<string> {
    const directory = await mkdtemp(path.join(tmpdir(), "xrpl-process-"));
    directories.push(directory);
    return directory;
  }

  it("treats only process as an offline mode", () => {
    expect(modeNeedsLedger("process")).toBe(false);
    expect(modeNeedsLedger("current")).toBe(true);
    expect(modeNeedsLedger("previous")).toBe(true);
    expect(modeNeedsLedger("newest")).toBe(true);
    expect(modeNeedsLedger("nft")).toBe(true);
    expect(modeNeedsLedger(undefined)).toBe(true);
  });

  it("rebuilds holders without calling the ledger opener", async () => {
    const dataDir = await tempDir();
    const publicDir = await tempDir();
    await writeFile(
      path.join(dataDir, "ellis-1.json"),
      JSON.stringify({
        timestamp: "2024-01-01T00:00:00.000Z",
        lines: [{ account: "rA", balance: "-2" }],
      }),
    );
    let opened = 0;
    const open = async () => {
      opened += 1;
      throw new Error("ledger connection opened");
    };

    await runDataCommand({
      mode: "process",
      tokenName: "ellis",
      dataDir,
      publicDir,
      open,
      log: () => undefined,
      xrplUrl: "wss://127.0.0.1:9/",
    });

    expect(opened).toBe(0);
    const holders = JSON.parse(await readFile(path.join(publicDir, "ellis-holders.json"), "utf8"));
    expect(holders.accounts.rA.now).toBe(2);
  });

  it("runs the process CLI offline and blocks a ledger mode from opening a socket", async () => {
    const root = await tempDir();
    const dataDir = path.join(root, "data");
    await mkdir(dataDir);
    await writeFile(
      path.join(dataDir, "ellis-2.json"),
      JSON.stringify({
        timestamp: "2024-01-02T00:00:00.000Z",
        lines: [{ account: "rA", balance: "-4" }],
      }),
    );
    await writeFile(
      path.join(dataDir, "ellis-1.json"),
      JSON.stringify({
        timestamp: "2024-01-01T00:00:00.000Z",
        lines: [{ account: "rA", balance: "-10" }],
      }),
    );
    const preload = path.join(root, "block-network.mjs");
    await writeFile(preload, blockNetwork);

    const offline = await runCli(root, preload, ["process", "ellis"]);
    expect(offline.code).toBe(0);
    expect(offline.stdout).not.toContain("Connecting to XRPL");
    expect(await markerText(path.join(root, "offline.txt"))).toBe("");
    const holders = JSON.parse(
      await readFile(path.join(root, "client", "public", "ellis-holders.json"), "utf8"),
    );
    expect(holders.accounts.rA).toMatchObject({ now: 4, maxHoldings: 10 });

    const online = await runCli(root, preload, ["current", "ellis"]);
    expect(online.code).not.toBe(0);
    // A wss client opens the ledger socket with an HTTPS upgrade request.
    expect(await markerText(path.join(root, "online.txt"))).toMatch(
      /https\.request|http\.request|net\.connect|tls\.connect|socket\.connect|WebSocket/,
    );
  });
});

async function markerText(file: string): Promise<string> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return "";
    }
    throw error;
  }
}

function runCli(
  cwd: string,
  preload: string,
  args: string[],
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const markerName = args[0] === "process" ? "offline.txt" : "online.txt";
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        "--experimental-strip-types",
        "--import",
        preload,
        path.join(repoRoot, "server", "data.ts"),
        ...args,
      ],
      {
        cwd,
        env: {
          PATH: process.env.PATH ?? "",
          HOME: process.env.HOME ?? "",
          NETWORK_MARKER: path.join(cwd, markerName),
          XRPL: "wss://127.0.0.1:9/",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`data ${args.join(" ")} timed out`));
    }, 10_000);
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}
