#!/usr/bin/env node
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readGalaxy } from "./code-reader/index.js";
import { openBrowser } from "./open-browser.js";
import { startGalaxyServer } from "./server.js";

const VIEW_DIR = join(dirname(fileURLToPath(import.meta.url)), "view");

async function main(): Promise<void> {
  const folder = resolve(process.argv[2] ?? process.cwd());
  console.log(`Reading the code in ${folder} …`);
  const galaxy = await readGalaxy(folder);

  if (galaxy.stars.length === 0) {
    console.log("No TypeScript or JavaScript files found here, so there is no galaxy to show.");
    process.exitCode = 1;
    return;
  }

  console.log(`Found ${galaxy.stars.length} stars and ${galaxy.connections.length} connections.`);
  const server = await startGalaxyServer(galaxy, VIEW_DIR);
  console.log(`The galaxy is at ${server.url} (press Ctrl+C to stop).`);
  if (!process.env.CODE_GALAXY_NO_OPEN) openBrowser(server.url);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
