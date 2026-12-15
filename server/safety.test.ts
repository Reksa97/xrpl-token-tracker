import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function sourceOf(directory: string): string {
  const files: string[] = [];
  const visit = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        visit(full);
        continue;
      }
      if (!entry.name.endsWith(".ts") && !entry.name.endsWith(".tsx")) continue;
      if (entry.name.endsWith(".test.ts")) continue;
      files.push(full);
    }
  };
  visit(directory);
  return files.map((file) => readFileSync(file, "utf8")).join("\n");
}

describe("read-only boundary", () => {
  it("imports the data command without opening a ledger connection", async () => {
    await import("./data.ts");
  });

  it("has no signing or submission calls in the application source", () => {
    const source = ["server", "shared", "client"].map((directory) => sourceOf(directory)).join("\n");
    expect(source).not.toMatch(/\.submit\s*\(/);
    expect(source).not.toMatch(/signAndSubmit|submitAndWait/);
    expect(source).not.toMatch(/\bautofill\s*\(/);
    expect(source).not.toMatch(/TransactionType/);
    expect(source).not.toMatch(/command:\s*["']submit["']/);
    expect(source).not.toMatch(/new Wallet\b/);
    expect(source).not.toMatch(/fundWallet/);
  });
});
