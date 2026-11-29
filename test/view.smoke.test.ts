import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Galaxy } from "../src/galaxy.js";
import { startGalaxyServer, type GalaxyServer } from "../src/server.js";
import type { ScreenPoint, SmokeTestHooks } from "../src/view/smoke-test-hooks.js";
import { createFixtureProject } from "./fixture.js";

const smallGalaxy: Galaxy = {
  codebase: "smoke-test",
  stars: [
    { id: "src/main.ts", folder: "src", kind: "entry-point", alsoUses: [] },
    {
      id: "src/components/Button.tsx",
      folder: "src/components",
      kind: "star",
      alsoUses: ["src/components/<i>button</i>.css"],
    },
    { id: "src/lib/math.ts", folder: "src/lib", kind: "star", alsoUses: [] },
    { id: "src/lib/math.test.ts", folder: "src/lib", kind: "test-star", alsoUses: [] },
    { id: "pkg:react", folder: "pkg:react", kind: "neighbour-galaxy", alsoUses: [] },
  ],
  connections: [
    // Not an import cycle. The import sits below a long header comment, so it is below the fold in the code view.
    { from: "src/main.ts", to: "src/components/Button.tsx", dataFlow: ["Button: () => Element"], importLines: [{ start: 81, end: 81 }], usedExportLines: [{ start: 7, end: 10 }] },
    { from: "src/components/Button.tsx", to: "src/lib/math.ts", dataFlow: ["add: (a: number, b: number) => number"], importLines: [{ start: 2, end: 2 }], usedExportLines: [{ start: 2, end: 2 }] },
    { from: "src/lib/math.test.ts", to: "src/lib/math.ts", dataFlow: [], importLines: [{ start: 1, end: 1 }], usedExportLines: [{ start: 2, end: 2 }] },
    { from: "src/components/Button.tsx", to: "pkg:react", dataFlow: ["useState: any"], importLines: [{ start: 1, end: 1 }], usedExportLines: [] },
    // An import cycle: math.ts and Button.tsx use each other.
    { from: "src/lib/math.ts", to: "src/components/Button.tsx", dataFlow: ["Button: () => <b>Element</b>"], importLines: [{ start: 1, end: 1 }], usedExportLines: [{ start: 7, end: 10 }] },
  ],
};

const skipReason =
  process.env.CODE_GALAXY_SKIP_VIEW_TESTS === "1" ? "View tests skipped: CODE_GALAXY_SKIP_VIEW_TESTS=1" : undefined;

/**
 * Uses CODE_GALAXY_BROWSER if set, otherwise an installed Chrome or Edge, so no browser has to be downloaded.
 * Throws when no browser can be launched, so the smoke test never passes without loading the view.
 */
async function launchBrowser(): Promise<Browser> {
  const args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
  const executablePath = process.env.CODE_GALAXY_BROWSER;
  const howToFix =
    "Install Chrome or Edge, set CODE_GALAXY_BROWSER to a Chromium-based browser executable, " +
    "or set CODE_GALAXY_SKIP_VIEW_TESTS=1 to skip the view smoke test.";
  if (executablePath) {
    try {
      return await chromium.launch({ executablePath, headless: true, args });
    } catch (error) {
      throw new Error(
        `Could not launch the browser at CODE_GALAXY_BROWSER=${executablePath}: ${(error as Error).message.split("\n")[0]}\n${howToFix}`,
      );
    }
  }
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ channel, headless: true, args });
    } catch {
      // try the next one
    }
  }
  throw new Error(`No browser for the view smoke test: searched for an installed Chrome and Edge.\n${howToFix}`);
}

/** The small galaxy's own files, served by /source. main.ts is long (83 lines), so its import is below the fold. Button.tsx has a block comment over several lines and markup in a string. */
const sourceFiles = {
  "src/main.ts": `${"// A long header comment.\n".repeat(80)}import { Button } from "./components/Button";\nButton();\n`,
  "src/components/Button.tsx": [
    'import { useState } from "react";',
    'import { add } from "../lib/math";',
    "",
    "/**",
    " * A button.",
    " */",
    "export function Button() {",
    "  const html = \"<script>document.body.dataset.hacked = 'yes'</script>\";",
    "  return <b>{add(1, 2)}{html}</b>;",
    "}",
    "",
  ].join("\n"),
  "src/lib/math.ts": 'import { Button } from "../components/Button";\nexport const add = (a: number, b: number) => a + b;\n',
  "src/lib/math.test.ts": 'import { add } from "./math";\nconsole.log(add(2, 2));\n',
};

let browser: Browser | undefined;
let server: GalaxyServer;
const project = createFixtureProject(sourceFiles);

beforeAll(async () => {
  if (skipReason) return;
  execFileSync(process.execPath, ["scripts/build-view.mjs"], { stdio: "inherit" });
  server = await startGalaxyServer(smallGalaxy, join(process.cwd(), "dist", "view"), { codebaseRoot: project.root });
  browser = await launchBrowser();
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
  project.cleanup();
});

describe("galaxy view (smoke)", () => {
  it("loads a small galaxy from the local server only, without console errors", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const page = await browser!.newPage();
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
      "4 stars · 1 entry point · 1 test star · 1 neighbour galaxy · 5 connections",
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
      (globalThis as unknown as SmokeTestHooks).starPositions(),
    );
    const ownStars = Object.entries(positions).filter(([id]) => !id.startsWith("pkg:"));
    const centre = [0, 1, 2].map((axis) => ownStars.reduce((sum, [, p]) => sum + p[axis]!, 0) / ownStars.length);
    const distance = (p: [number, number, number]) => Math.hypot(...p.map((value, axis) => value - centre[axis]!));
    const furthestOwnStar = Math.max(...ownStars.map(([, p]) => distance(p)));
    expect(distance(positions["pkg:react"]!)).toBeGreaterThan(furthestOwnStar);

    // A star grows with its number of connections: Button.tsx has 4, math.ts 3 (both are plain stars).
    const starSize = (id: string) => page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).starSize(id), id);
    expect(await starSize("src/components/Button.tsx")).toBeGreaterThan((await starSize("src/lib/math.ts"))!);

    const midpoint = await page.evaluate(() =>
      (globalThis as unknown as SmokeTestHooks).connectionMidpointOnScreen(1),
    );
    await page.mouse.move(midpoint.x - 5, midpoint.y - 5);
    await page.mouse.move(midpoint.x, midpoint.y, { steps: 5 });
    await expect.poll(() => page.textContent(".float-tooltip-kap"), { timeout: 5_000 }).toContain("add: (a: number, b: number) => number");

    expect(errors).toEqual([]);
    expect(foreignRequests).toEqual([]);
    await page.close();
  }, 40_000);

  it("opens the solar system and code view on click, and closes it again", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    const errors: string[] = [];
    const foreignRequests: string[] = [];
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (!request.url().startsWith(server.url) && !request.url().startsWith("data:")) foreignRequests.push(request.url());
    });
    await page.goto(server.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });

    const starOnScreen = (id: string) =>
      page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).starOnScreen(id), id);
    const planets = () => page.evaluate(() => (globalThis as unknown as SmokeTestHooks).planets());
    const planetOnScreen = (id: string) =>
      page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).planetOnScreen(id), id);
    const planetLineMidpoint = (id: string) =>
      page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).planetLineMidpointOnScreen(id), id);
    const planetTip = page.locator("#planet-tip");
    /** Planets keep orbiting, so keep moving onto the point until the planet tooltip shows the expected text. */
    const hoverUntilTip = async (pointOf: () => Promise<ScreenPoint | null>, expected: string) => {
      for (let attempt = 0; attempt < 40; attempt++) {
        const point = (await pointOf())!;
        await page.mouse.move(point.x, point.y);
        if ((await planetTip.isVisible()) && ((await planetTip.textContent()) ?? "").includes(expected)) return;
        await page.waitForTimeout(100);
      }
      throw new Error(`The planet tooltip never showed ${expected}`);
    };
    const clickStar = async (id: string, name = id.split("/").pop()!) => {
      // The camera may still be moving, and the library finds what is under the pointer on pointer moves,
      // so move onto the star until it stands still and its name (alone, not a connection's label) shows up, then click.
      for (let attempt = 0; attempt < 20; attempt++) {
        const point = (await starOnScreen(id))!;
        const offset = attempt % 2 ? 1.5 : 0;
        await page.mouse.move(point.x - 4, point.y - 4);
        await page.mouse.move(point.x + offset, point.y + offset, { steps: 4 });
        await page.waitForTimeout(250);
        const now = (await starOnScreen(id))!;
        const stillThere = Math.hypot(now.x - point.x, now.y - point.y) < 1;
        if (stillThere && ((await page.textContent(".float-tooltip-kap")) ?? "").trim() === name) {
          await page.mouse.click(point.x + offset, point.y + offset);
          return;
        }
      }
      throw new Error(`Could not hover ${id}`);
    };
    const codeView = page.locator("#code-view");
    // Software rendering is slow, so the page can take a while to answer.
    const slow = { timeout: 10_000 };

    // A neighbour galaxy shows its name on hover (clickStar waits for it), but clicking it selects nothing.
    await clickStar("pkg:react", "react");
    await page.waitForTimeout(500);
    expect((await page.getAttribute("body", "data-selected-star")) ?? "").toBe("");
    expect(await codeView.isVisible()).toBe(false);

    await clickStar("src/components/Button.tsx");
    await expect.poll(() => page.getAttribute("body", "data-selected-star"), slow).toBe("src/components/Button.tsx");
    await expect.poll(() => codeView.isVisible(), slow).toBe(true);
    // Planets: math.ts is used (and uses Button.tsx back, an import cycle: one gold planet), main.ts uses it.
    // The neighbour galaxy react is never a planet.
    expect(await planets()).toEqual([
      { id: "src/lib/math.ts", colour: "gold" },
      { id: "src/main.ts", colour: "blue" },
    ]);
    // The code view: a "path · kind" header and the whole file, one line element per line with its line number.
    const codeLines = codeView.locator(".code-line");
    expect(await codeView.locator(".code-header").textContent()).toContain("src/components/Button.tsx · star");
    await expect.poll(() => codeLines.count(), slow).toBe(11);
    expect(await codeLines.nth(0).locator(".line-number").textContent()).toBe("1");
    expect(await codeLines.nth(10).locator(".line-number").textContent()).toBe("11");
    expect(await codeLines.nth(1).textContent()).toContain('import { add } from "../lib/math";');
    // Syntax highlighting, with the block comment split at its line breaks so each line has its own part of it.
    expect(await codeLines.nth(6).locator(".token.keyword").count()).toBeGreaterThan(0);
    for (const line of [3, 4, 5]) expect(await codeLines.nth(line).locator(".token.comment").count()).toBe(1);
    // Markup in the file is shown as text and does not change the page.
    expect(await codeLines.nth(7).textContent()).toContain("<script>document.body.dataset.hacked = 'yes'</script>");
    expect(await codeLines.nth(8).textContent()).toContain("<b>{add(1, 2)}{html}</b>");
    expect(await codeView.locator("script, b").count()).toBe(0);
    expect(await page.getAttribute("body", "data-hacked")).toBeNull();
    // Only the code: no connection lists or planet rows.
    const text = (await codeView.textContent()) ?? "";
    for (const gone of ["Uses", "Used by", "Planets", "Also uses"]) expect(text).not.toContain(gone);
    expect(await codeView.locator("a").count()).toBe(0);
    // Nothing is highlighted until a planet is hovered (#24).
    expect(await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).highlightedCodeLines())).toEqual([]);

    // The code view is about 45% of the window wide, and the selected star is not hidden behind it.
    await page.waitForTimeout(1300); // fly-in
    const star = (await starOnScreen("src/components/Button.tsx"))!;
    const codeViewBox = (await codeView.boundingBox())!;
    expect(codeViewBox.width / 1280).toBeGreaterThan(0.4);
    expect(codeViewBox.width / 1280).toBeLessThan(0.5);
    expect(star.x).toBeLessThan(codeViewBox.x);
    expect(star.x).toBeGreaterThan(0);

    // In a narrow window the code view does not cover the selected star either.
    await page.setViewportSize({ width: 600, height: 800 });
    await page.waitForTimeout(500);
    const narrowStar = (await starOnScreen("src/components/Button.tsx"))!;
    const narrowCodeViewBox = (await codeView.boundingBox())!;
    const covered =
      narrowStar.x >= narrowCodeViewBox.x &&
      narrowStar.x <= narrowCodeViewBox.x + narrowCodeViewBox.width &&
      narrowStar.y >= narrowCodeViewBox.y &&
      narrowStar.y <= narrowCodeViewBox.y + narrowCodeViewBox.height;
    expect(covered).toBe(false);
    expect(narrowStar.y).toBeGreaterThan(0);
    // The bottom sheet shows the code view.
    expect(narrowCodeViewBox.y).toBeGreaterThan(300);
    expect(await codeLines.nth(0).isVisible()).toBe(true);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(500);

    // The selected star's connections light up: the gold line to math.ts is near full brightness, not faint.
    const usesMidpoint = await page.evaluate(() =>
      (globalThis as unknown as SmokeTestHooks).connectionMidpointOnScreen(1),
    );
    const clip = { x: usesMidpoint.x - 4, y: usesMidpoint.y - 4, width: 9, height: 9 };
    // The pixel read runs in the browser. This project typechecks without the DOM lib, so the few browser canvas
    // calls it needs are typed here instead of letting browser globals into all Node code.
    type BrowserImage = { width: number; height: number };
    type BrowserCanvas = {
      createImageBitmap: (blob: Blob) => Promise<BrowserImage>;
      OffscreenCanvas: new (width: number, height: number) => {
        getContext: (kind: "2d") => {
          drawImage: (image: BrowserImage, x: number, y: number) => void;
          getImageData: (x: number, y: number, width: number, height: number) => { data: Uint8ClampedArray };
        } | null;
      };
    };
    // The pixels around the midpoint: the brightest red, and how many bright pixels are gold and how many blue.
    // math.ts also uses Button.tsx back (an import cycle), so a blue line lies on the same spot; it must not cover
    // the gold one. Counting pixels (not just the brightest one) keeps the passing gold particles from deciding it.
    const sample = await page.evaluate(async (png) => {
      const browser = globalThis as unknown as BrowserCanvas;
      const image = await browser.createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const canvas = new browser.OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      let brightestRed = 0;
      let gold = 0;
      let blue = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const [r, b] = [pixels[i]!, pixels[i + 2]!];
        brightestRed = Math.max(brightestRed, r);
        if (Math.max(r, b) < 150) continue;
        if (r > b) gold++;
        else blue++;
      }
      return { brightestRed, gold, blue };
    }, (await page.screenshot({ clip })).toString("base64"));
    expect(sample.brightestRed).toBeGreaterThan(200);
    expect(sample.gold).toBeGreaterThan(sample.blue);

    // Hovering the line to a planet shows the data flow of the connection, both ways for an import cycle, as text.
    await hoverUntilTip(() => planetLineMidpoint("src/lib/math.ts"), "add: (a: number, b: number) => number");
    expect(await planetTip.textContent()).toContain("Button: () => <b>Element</b>");
    expect(await planetTip.locator("b").count()).toBe(0);

    // Hover links (#24): a gold planet (here hovered on its line) lights up the line in Button.tsx that imports math.ts,
    // and, as math.ts uses Button.tsx back (an import cycle), the export it uses: `export function Button` (7-10).
    const highlightedCodeLines = () =>
      page.evaluate(() => (globalThis as unknown as SmokeTestHooks).highlightedCodeLines());
    const codeBody = codeView.locator(".code-body");
    await expect.poll(highlightedCodeLines, slow).toEqual([2, 7, 8, 9, 10]);
    expect(await codeBody.getAttribute("data-tone")).toBe("uses");
    // Pointer leave clears it.
    const leavePlanets = async () => {
      await page.mouse.move(30, 400, { steps: 3 });
      await expect.poll(highlightedCodeLines, slow).toEqual([]);
    };
    await leavePlanets();
    // A blue planet lights up the exports of Button.tsx that main.ts uses, in blue. It keeps orbiting (and the
    // pointer may cross math.ts on the way), so keep moving onto it until its lines are lit.
    for (let attempt = 0; attempt < 40; attempt++) {
      const point = (await planetOnScreen("src/main.ts"))!;
      await page.mouse.move(point.x, point.y);
      if ((await highlightedCodeLines()).join() === "7,8,9,10") break;
      await page.waitForTimeout(100);
    }
    expect(await highlightedCodeLines()).toEqual([7, 8, 9, 10]);
    expect(await codeBody.getAttribute("data-tone")).toBe("used-by");
    await leavePlanets();

    // Clicking a planet selects that file.
    const selectedStar = () => page.getAttribute("body", "data-selected-star");
    for (let attempt = 0; attempt < 5 && (await selectedStar()) !== "src/lib/math.ts"; attempt++) {
      await hoverUntilTip(() => planetOnScreen("src/lib/math.ts"), "add: (a: number, b: number) => number");
      const point = (await planetOnScreen("src/lib/math.ts"))!;
      await page.mouse.click(point.x, point.y);
      // The click is handled on the next frame, which can take a while with software rendering.
      for (let wait = 0; wait < 10 && (await selectedStar()) !== "src/lib/math.ts"; wait++) await page.waitForTimeout(200);
    }
    expect(await selectedStar()).toBe("src/lib/math.ts");
    // The code view switches to its code.
    expect(await codeView.locator(".code-header").textContent()).toContain("src/lib/math.ts · star");
    await expect.poll(() => codeLines.nth(1).textContent(), slow).toContain("export const add");
    expect(await codeLines.count()).toBe(3);
    expect(await planets()).toEqual([
      { id: "src/components/Button.tsx", colour: "gold" },
      { id: "src/lib/math.test.ts", colour: "blue" },
    ]);

    // Test stars are planets only while "Show test stars" is on.
    // Hiding the hovered test-star planet also clears its lit-up lines (the export of math.ts it uses, in blue).
    await page.waitForTimeout(1300); // fly-in
    for (let attempt = 0; attempt < 40; attempt++) {
      const point = (await planetOnScreen("src/lib/math.test.ts"))!;
      await page.mouse.move(point.x, point.y);
      if ((await highlightedCodeLines()).join() === "2" && (await codeBody.getAttribute("data-tone")) === "used-by") break;
      await page.waitForTimeout(100);
    }
    expect(await highlightedCodeLines()).toEqual([2]);
    // With the keyboard, so the pointer stays where the planet was.
    const showTestStars = page.getByLabel("Show test stars");
    await showTestStars.focus();
    await page.keyboard.press("Space");
    expect(await showTestStars.isChecked()).toBe(false);
    expect(await planets()).toEqual([{ id: "src/components/Button.tsx", colour: "gold" }]);
    await expect.poll(highlightedCodeLines, slow).toEqual([]);
    await page.getByLabel("Show test stars").check();
    expect((await planets()).map((planet) => planet.id)).toContain("src/lib/math.test.ts");

    await page.keyboard.press("Escape");
    await expect.poll(() => codeView.isVisible(), slow).toBe(false);
    expect(await page.getAttribute("body", "data-selected-star")).toBe("");

    // A plain gold planet (no import cycle), hovered on its sphere, lights up only the import of it: line 81 of
    // main.ts, which is below the fold, so the code scrolls to it.
    await clickStar("src/main.ts");
    await expect.poll(() => codeView.isVisible(), slow).toBe(true);
    await expect.poll(() => codeLines.count(), slow).toBe(83);
    const importLine = codeLines.nth(80);
    const isInView = async () => {
      const line = (await importLine.boundingBox())!;
      const view = (await codeBody.boundingBox())!;
      return line.y >= view.y && line.y + line.height <= view.y + view.height;
    };
    expect(await isInView()).toBe(false);
    await page.waitForTimeout(1300); // fly-in
    const hoverButtonPlanet = async () => {
      await hoverUntilTip(() => planetOnScreen("src/components/Button.tsx"), "Button: () => Element");
      await expect.poll(highlightedCodeLines, slow).toEqual([81]);
      expect(await codeBody.getAttribute("data-tone")).toBe("uses");
    };
    await hoverButtonPlanet();
    expect(await isInView()).toBe(true);
    // Closing with the pointer still on the planet, then selecting the same star again and hovering the same
    // planet lights its line up again.
    await page.keyboard.press("Escape");
    await expect.poll(() => codeView.isVisible(), slow).toBe(false);
    await clickStar("src/main.ts");
    await expect.poll(() => codeLines.count(), slow).toBe(83);
    await page.waitForTimeout(1300); // fly-in
    await hoverButtonPlanet();

    await codeView.getByRole("button", { name: "Close" }).click();
    await expect.poll(() => codeView.isVisible(), slow).toBe(false);

    await clickStar("src/main.ts");
    await expect.poll(() => codeView.isVisible(), slow).toBe(true);
    await page.mouse.move(640, 780, { steps: 5 });
    await page.waitForTimeout(300);
    await page.mouse.click(640, 780);
    await expect.poll(() => codeView.isVisible(), slow).toBe(false);

    expect(errors).toEqual([]);
    expect(foreignRequests).toEqual([]);
    await page.close();
  }, 120_000);
});
