import { createReadStream, existsSync, realpathSync, statSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import path from "node:path";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

export function isPathInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  );
}

function realPathInside(root: string, file: string): boolean {
  try {
    return isPathInside(realpathSync(root), realpathSync(file));
  } catch {
    return false;
  }
}

function existingFile(candidate: string): string | undefined {
  if (!existsSync(candidate)) return undefined;
  const stat = statSync(candidate);
  if (stat.isFile()) return candidate;
  if (stat.isDirectory()) {
    const index = path.join(candidate, "index.html");
    if (existsSync(index) && statSync(index).isFile()) return index;
  }
  return undefined;
}

export function resolveStaticFile(
  roots: readonly string[],
  requestPath: string,
): string | undefined {
  let pathname: string;
  try {
    pathname = decodeURIComponent(requestPath.split("?")[0] ?? "/");
  } catch {
    return undefined;
  }
  if (pathname.includes("\0")) return undefined;
  if (pathname.endsWith("/")) pathname += "index.html";

  const relativePath = pathname.replace(/^[/\\]+/, "");
  for (const root of roots) {
    const rootResolved = path.resolve(root);
    const candidate = path.resolve(rootResolved, relativePath);
    if (!isPathInside(rootResolved, candidate)) continue;
    const file = existingFile(candidate);
    if (file && realPathInside(rootResolved, file)) return file;
  }
  return undefined;
}

export function createStaticServer(roots: readonly string[]): Server {
  return createServer((request, response) => {
    serveStatic(roots, request, response);
  });
}

function serveStatic(
  roots: readonly string[],
  request: IncomingMessage,
  response: ServerResponse,
) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end();
    return;
  }

  const file = resolveStaticFile(roots, request.url ?? "/");
  if (!file) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  const type =
    CONTENT_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  if (request.method === "HEAD") {
    response.writeHead(200, { "Content-Type": type });
    response.end();
    return;
  }

  const stream = createReadStream(file);
  stream.on("error", () => {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Could not read file");
  });
  stream.once("open", () => {
    if (response.headersSent || response.writableEnded) return;
    response.writeHead(200, { "Content-Type": type });
    stream.pipe(response);
  });
}

export function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : port);
    });
  });
}
