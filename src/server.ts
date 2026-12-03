import { readFile, realpath } from "node:fs/promises";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Galaxy } from "./galaxy.js";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

/** The files of the bundled galaxy view that may be served. Nothing else on disk is reachable. */
const VIEW_FILES = new Set(["index.html", "main.js"]);

export type GalaxyServer = { url: string; close: () => Promise<void> };

export type GalaxyServerOptions = {
  /** The codebase's root folder on disk. Without it, /source serves nothing. */
  codebaseRoot?: string;
  /** 0 picks a free port. */
  port?: number;
};

/**
 * Serves the galaxy view (from `viewDir`), the galaxy data (at /galaxy.json) and the source code
 * of the codebase's own stars (at /source?star=<star id>), read-only and on localhost only.
 */
export async function startGalaxyServer(
  galaxy: Galaxy,
  viewDir: string,
  { codebaseRoot, port = 0 }: GalaxyServerOptions = {},
): Promise<GalaxyServer> {
  const galaxyJson = JSON.stringify(galaxy);
  const sourceFiles = codebaseRoot ? starFiles(galaxy, codebaseRoot) : new Map<string, string>();
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const path = url.pathname.slice(1) || "index.html";
    if (path === "source") {
      await serveSource(sourceFiles.get(url.searchParams.get("star") ?? ""), codebaseRoot, response);
      return;
    }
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

/**
 * Maps the id of every star that is one of the codebase's own files (star, entry point, test star)
 * to its full path on disk. Only these files can be served by /source; neighbour galaxies never are.
 */
function starFiles(galaxy: Galaxy, codebaseRoot: string): Map<string, string> {
  const root = resolve(codebaseRoot);
  const files = new Map<string, string>();
  for (const star of galaxy.stars) {
    if (star.kind === "neighbour-galaxy") continue;
    const full = resolve(root, star.id);
    // Second guard: the file must lie inside the codebase root.
    if (!isInside(root, full)) continue;
    files.set(star.id, full);
  }
  return files;
}

/** True when `path` lies strictly inside `root`. A folder named like `..cache` counts as inside. */
function isInside(root: string, path: string): boolean {
  const inside = relative(root, path);
  return inside !== "" && inside !== ".." && !inside.startsWith(`..${sep}`) && !isAbsolute(inside);
}

async function serveSource(
  file: string | undefined,
  codebaseRoot: string | undefined,
  response: ServerResponse,
): Promise<void> {
  if (!file || !codebaseRoot) {
    response.writeHead(404).end("Not found");
    return;
  }
  try {
    // Third guard, at request time: a symlink must not lead out of the codebase root.
    const realFile = await realpath(file);
    if (!isInside(await realpath(codebaseRoot), realFile)) throw new Error("Outside the codebase root");
    const text = await readFile(realFile, "utf8");
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    response.end(text);
  } catch {
    response.writeHead(404).end("Not found");
  }
}
