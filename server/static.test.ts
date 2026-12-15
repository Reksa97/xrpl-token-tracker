import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createStaticServer, listen, resolveStaticFile } from "./static.ts";

describe("static files", () => {
  const directories: string[] = [];

  afterEach(async () => {
    await Promise.all(
      directories.splice(0).map((directory) =>
        rm(directory, { recursive: true, force: true })
      ),
    );
  });

  async function tempDir(): Promise<string> {
    const directory = await mkdtemp(path.join(tmpdir(), "xrpl-static-"));
    directories.push(directory);
    return directory;
  }

  it("serves the first root that has the file and falls back for index", async () => {
    const built = await tempDir();
    const published = await tempDir();
    await writeFile(path.join(built, "app.js"), "built");
    await writeFile(
      path.join(published, "index.html"),
      "<title>XRPL token distribution tracker</title>",
    );

    const server = createStaticServer([built, published]);
    const port = await listen(server, 0);
    try {
      const home = await fetch(`http://127.0.0.1:${port}/`);
      expect(home.status).toBe(200);
      expect(await home.text()).toContain("XRPL token distribution tracker");

      const script = await fetch(`http://127.0.0.1:${port}/app.js`);
      expect(await script.text()).toBe("built");

      const missing = await fetch(`http://127.0.0.1:${port}/missing.txt`);
      expect(missing.status).toBe(404);

      const head = await fetch(`http://127.0.0.1:${port}/app.js`, {
        method: "HEAD",
      });
      expect(head.status).toBe(200);
      expect(await head.text()).toBe("");

      const query = await fetch(`http://127.0.0.1:${port}/?token=parry`);
      expect(query.status).toBe(200);
      expect(await query.text()).toContain("XRPL token distribution tracker");

      const denied = await fetch(`http://127.0.0.1:${port}/app.js`, { method: "POST" });
      expect(denied.status).toBe(405);
      expect(denied.headers.get("allow")).toBe("GET, HEAD");
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it("refuses paths that leave the publish root", async () => {
    const root = await tempDir();
    await writeFile(path.join(root, "index.html"), "ok");
    const secret = path.join(path.dirname(root), "secret.txt");
    await writeFile(secret, "nope");

    expect(resolveStaticFile([root], "/index.html")).toBe(
      path.join(root, "index.html"),
    );
    expect(resolveStaticFile([root], "/../../secret.txt")).toBeUndefined();
    expect(
      resolveStaticFile([root], "/%2e%2e/%2e%2e/secret.txt"),
    ).toBeUndefined();
    expect(resolveStaticFile([root], "/%00index.html")).toBeUndefined();

    await rm(secret, { force: true });
  });
});
