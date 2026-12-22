import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createStaticServer, isPathInside, listen, resolveStaticFile } from "./static.ts";
import { staticRoots } from "./main.ts";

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

  it("serves known content types and refuses a broken or unindexed path", async () => {
    const root = await tempDir();
    await writeFile(path.join(root, "app.css"), "body{}");
    await writeFile(path.join(root, "holders.json"), "{}");
    await writeFile(path.join(root, "logo.bin"), "x");
    await mkdir(path.join(root, "nested"));
    await writeFile(path.join(root, "nested", "index.html"), "nested");
    await mkdir(path.join(root, "empty-dir"));

    expect(staticRoots("/app")).toEqual([
      path.join("/app", "client/dist"),
      path.join("/app", "client/public"),
    ]);
    expect(isPathInside("/data/public", "/data/public")).toBe(true);
    expect(isPathInside("/data/public", "/data/public/holders.json")).toBe(true);
    expect(isPathInside("/data/public", "/data/secret.txt")).toBe(false);
    expect(resolveStaticFile([root], "/%")).toBeUndefined();
    expect(resolveStaticFile([root], "/empty-dir")).toBeUndefined();
    expect(resolveStaticFile([root], "/nested")).toBe(path.join(root, "nested", "index.html"));
    expect(resolveStaticFile([root], "/nested/")).toBe(path.join(root, "nested", "index.html"));

    const server = createStaticServer([root]);
    const port = await listen(server, 0);
    try {
      const css = await fetch(`http://127.0.0.1:${port}/app.css`);
      expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
      const json = await fetch(`http://127.0.0.1:${port}/holders.json`);
      expect(json.headers.get("content-type")).toBe("application/json; charset=utf-8");
      const binary = await fetch(`http://127.0.0.1:${port}/logo.bin`);
      expect(binary.headers.get("content-type")).toBe("application/octet-stream");
      expect((await fetch(`http://127.0.0.1:${port}/%`)).status).toBe(404);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it("refuses a symlink that leaves the root and stays up when a file is unreadable", async () => {
    const root = await tempDir();
    const outside = await tempDir();
    await writeFile(path.join(root, "ok.txt"), "visible");
    await writeFile(path.join(outside, "secret.txt"), "hidden");
    await symlink(path.join(root, "ok.txt"), path.join(root, "alias.txt"));
    await symlink(path.join(outside, "secret.txt"), path.join(root, "leak.txt"));
    await symlink(outside, path.join(root, "outside"));
    await writeFile(path.join(root, "locked.txt"), "nope");
    await chmod(path.join(root, "locked.txt"), 0o000);

    expect(resolveStaticFile([root], "/alias.txt")).toBe(path.join(root, "alias.txt"));
    expect(resolveStaticFile([root], "/leak.txt")).toBeUndefined();
    expect(resolveStaticFile([root], "/outside/secret.txt")).toBeUndefined();

    const server = createStaticServer([root]);
    const port = await listen(server, 0);
    try {
      expect((await fetch(`http://127.0.0.1:${port}/leak.txt`)).status).toBe(404);
      expect(await (await fetch(`http://127.0.0.1:${port}/alias.txt`)).text()).toBe("visible");

      const locked = await fetch(`http://127.0.0.1:${port}/locked.txt`);
      expect(locked.status).toBe(500);
      expect(await locked.text()).toBe("Could not read file");

      const ok = await fetch(`http://127.0.0.1:${port}/ok.txt`);
      expect(ok.status).toBe(200);
      expect(await ok.text()).toBe("visible");
    } finally {
      await chmod(path.join(root, "locked.txt"), 0o644);
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});
