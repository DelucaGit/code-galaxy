#!/usr/bin/env node
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { readGalaxy } from "./code-reader/index.js";
import type { Galaxy } from "./galaxy.js";
import { openBrowser } from "./open-browser.js";
import { startGalaxyServer } from "./server.js";
import { askForSubfolder } from "./subfolder-question.js";

const VIEW_DIR = join(dirname(fileURLToPath(import.meta.url)), "view");

async function main(): Promise<void> {
  const found = await findGalaxy(resolve(process.argv[2] ?? process.cwd()));
  if (!found) {
    process.exitCode = 1;
    return;
  }
  const { galaxy, codebaseRoot } = found;

  console.log(`Found ${galaxy.stars.length} stars and ${galaxy.connections.length} connections.`);
  const server = await startGalaxyServer(galaxy, VIEW_DIR, { codebaseRoot });
  console.log(`The galaxy is at ${server.url} (press Ctrl+C to stop).`);
  if (!process.env.CODE_GALAXY_NO_OPEN) openBrowser(server.url);
}

/** Reads the codebase in the folder, asking the subfolder question when needed. Also gives the folder that was read. */
async function findGalaxy(
  folder: string,
  skipSubfolderNotice = false,
): Promise<{ galaxy: Galaxy; codebaseRoot: string } | undefined> {
  console.log(`Reading the code in ${folder} …`);
  const result = await readGalaxy(folder, { onProgress: showProgress, skipSubfolderNotice });

  switch (result.kind) {
    case "galaxy":
      return { galaxy: result.galaxy, codebaseRoot: folder };
    case "no-code":
      console.log(result.message);
      return undefined;
    case "choose-subfolder": {
      const subfolder = await askInTerminal((ask) => askForSubfolder(result.subfolders, ask));
      if (subfolder === undefined) {
        // Declining a subfolder reads the folder itself, when it has code of its own.
        if (result.rootHasCode) return findGalaxy(folder, true);
        console.log("No subfolder chosen, so there is no galaxy to show.");
        return undefined;
      }
      return findGalaxy(join(folder, subfolder));
    }
  }
}

/** How often (ms) the progress line is redrawn, so printing never slows reading down. */
const PROGRESS_INTERVAL = 100;
let lastProgressAt = 0;

/** Shows "Reading 212/480 files …" on one line that is redrawn while the code reader works. */
function showProgress(read: number, total: number): void {
  const done = read === total;
  const now = Date.now();
  if (!done && read !== 0 && now - lastProgressAt < PROGRESS_INTERVAL) return;
  lastProgressAt = now;
  const line = `Reading ${read}/${total} files …`;
  if (process.stdout.isTTY) process.stdout.write(`\r${line}${done ? "\n" : ""}`);
  else if (read === 0 || done) console.log(line);
}

async function askInTerminal<T>(use: (ask: (question: string) => Promise<string>) => Promise<T>): Promise<T> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await use((question) => terminal.question(question));
  } finally {
    terminal.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
