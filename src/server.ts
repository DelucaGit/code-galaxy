import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join } from "node:path";
import type { Galaxy } from "./galaxy.js";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

/** The files of the bundled galaxy view that may be served. Nothing else on disk is reachable. */
const VIEW_FILES = new Set(["index.html", "main.js"]);

export type GalaxyServer = { url: string; close: () => Promise<void> };

/**
 * Serves the galaxy view (from `viewDir`) and the galaxy data (at /galaxy.json) on localhost only.
 */
export async function startGalaxyServer(galaxy: Galaxy, viewDir: string, port = 0): Promise<GalaxyServer> {
  const galaxyJson = JSON.stringify(galaxy);
  const server: Server = createServer(async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname.slice(1) || "index.html";
    if (path === "galaxy.json") {
      response.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      response.end(galaxyJson);
      return;
    }
    if (!VIEW_FILES.has(path)) {
      response.writeHead(404).end("Not found");
      return;
    }
    try {
      const body = await readFile(join(viewDir, path));
      response.writeHead(200, { "content-type": CONTENT_TYPES[extname(path)] ?? "application/octet-stream" });
      response.end(body);
    } catch {
      response.writeHead(500).end("The galaxy view is missing. Run `npm run build` first.");
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const { port: actualPort } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${actualPort}/`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
