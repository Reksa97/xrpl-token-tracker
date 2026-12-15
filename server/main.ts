import path from "node:path";
import { createStaticServer, listen } from "./static.ts";
import { isDirectRun } from "./runtime.ts";

export function staticRoots(cwd = process.cwd()): string[] {
  return [
    path.join(cwd, "client/dist"),
    path.join(cwd, "client/public"),
  ];
}

if (isDirectRun(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8000);
  const server = createStaticServer(staticRoots());
  const actual = await listen(server, port);
  console.log(`Server listening on http://localhost:${actual}`);
}
