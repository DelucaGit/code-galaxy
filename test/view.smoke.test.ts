import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Galaxy } from "../src/galaxy.js";
import { startGalaxyServer, type GalaxyServer } from "../src/server.js";

const smallGalaxy: Galaxy = {
  project: "smoke-test",
  stars: [
    { id: "src/main.ts", folder: "src", kind: "entry-point", planets: [], alsoUses: [] },
    { id: "src/components/Button.tsx", folder: "src/components", kind: "star", planets: [], alsoUses: [] },
    { id: "src/lib/math.ts", folder: "src/lib", kind: "star", planets: [], alsoUses: [] },
    { id: "src/lib/math.test.ts", folder: "src/lib", kind: "test-star", planets: [], alsoUses: [] },
    {
      id: "pkg:react",
      folder: "pkg:react",
      kind: "neighbour-galaxy",
      planets: [{ name: "useState", kind: "import", type: "any" }],
      alsoUses: [],
    },
  ],
  connections: [
    { from: "src/main.ts", to: "src/components/Button.tsx", names: [] },
    { from: "src/components/Button.tsx", to: "src/lib/math.ts", names: ["add: (a: number, b: number) => number"] },
    { from: "src/lib/math.test.ts", to: "src/lib/math.ts", names: [] },
    { from: "src/components/Button.tsx", to: "pkg:react", names: ["useState: any"] },
  ],
};

/** Uses an installed Chrome or Edge, so no browser has to be downloaded. */
async function launchInstalledBrowser(): Promise<Browser | undefined> {
  const args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ channel, headless: true, args });
    } catch {
      // try the next one
    }
  }
  return undefined;
}

let browser: Browser | undefined;
let server: GalaxyServer;

beforeAll(async () => {
  execFileSync(process.execPath, ["scripts/build-view.mjs"], { stdio: "inherit" });
  server = await startGalaxyServer(smallGalaxy, join(process.cwd(), "dist", "view"));
  browser = await launchInstalledBrowser();
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe("galaxy view (smoke)", () => {
  it("loads a small galaxy from the local server only, without console errors", async (context) => {
    if (!browser) return context.skip("No installed Chrome or Edge found");
    const page = await browser.newPage();
    const errors: string[] = [];
    const foreignRequests: string[] = [];
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (!request.url().startsWith(server.url) && !request.url().startsWith("data:")) foreignRequests.push(request.url());
    });

    await page.goto(server.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });

    expect(await page.textContent("#title")).toBe("smoke-test");
    expect(await page.textContent("#stats")).toBe(
      "4 stars · 1 entry point · 1 test star · 1 neighbour galaxy · 4 connections",
    );
    expect(await page.locator("#galaxy canvas").count()).toBeGreaterThan(0);

    expect(await page.getAttribute("body", "data-visible-stars")).toBe("5");
    await page.getByLabel("Show test stars").uncheck();
    expect(await page.getAttribute("body", "data-visible-stars")).toBe("4");
    await page.getByLabel("Show neighbour galaxies").uncheck();
    expect(await page.getAttribute("body", "data-visible-stars")).toBe("3");
    await page.getByLabel("Show test stars").check();
    await page.getByLabel("Show neighbour galaxies").check();
    expect(await page.getAttribute("body", "data-visible-stars")).toBe("5");

    // The neighbour galaxy sits further out than any of the codebase's own stars.
    const positions = await page.evaluate(() =>
      (globalThis as unknown as { starPositions: () => Record<string, [number, number, number]> }).starPositions(),
    );
    const ownStars = Object.entries(positions).filter(([id]) => !id.startsWith("pkg:"));
    const centre = [0, 1, 2].map((axis) => ownStars.reduce((sum, [, p]) => sum + p[axis]!, 0) / ownStars.length);
    const distance = (p: [number, number, number]) => Math.hypot(...p.map((value, axis) => value - centre[axis]!));
    const furthestOwnStar = Math.max(...ownStars.map(([, p]) => distance(p)));
    expect(distance(positions["pkg:react"]!)).toBeGreaterThan(furthestOwnStar);

    const midpoint = await page.evaluate(() =>
      (globalThis as unknown as { connectionMidpointOnScreen: (i: number) => { x: number; y: number } }).connectionMidpointOnScreen(1),
    );
    await page.mouse.move(midpoint.x - 5, midpoint.y - 5);
    await page.mouse.move(midpoint.x, midpoint.y, { steps: 5 });
    await expect.poll(() => page.textContent(".float-tooltip-kap"), { timeout: 5_000 }).toContain("add: (a: number, b: number) => number");

    expect(errors).toEqual([]);
    expect(foreignRequests).toEqual([]);
  }, 40_000);
});
