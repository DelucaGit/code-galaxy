import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import type { Galaxy } from "../src/galaxy.js";
import { startGalaxyServer, type GalaxyServer } from "../src/server.js";
import { BRANCH_PATH_COLOURS, DIRECTION_COLOURS, SPACE_COLOUR, STARLIGHT_COLOUR, SUN_COLOURS } from "../src/view/colours.js";
import type { ScreenPoint, SmokeTestHooks } from "../src/view/smoke-test-hooks.js";
import { createFixtureProject } from "./fixture.js";

/** The few browser style calls the legend checks need (this project typechecks without the DOM lib). */
type BrowserElement = { style: { color: string }; remove(): void };
type BrowserStyle = {
  document: {
    createElement(tag: string): BrowserElement;
    body: { append(element: BrowserElement): void };
    documentElement: unknown;
  };
  getComputedStyle(element: unknown): { color: string; backgroundColor: string; getPropertyValue(name: string): string };
};

/** Whether two boxes on screen overlap. */
function overlaps(a: { x: number; y: number; width: number; height: number }, b: typeof a): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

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
  behaviours: [
    {
      name: "Button",
      star: "src/components/Button.tsx",
      tests: ["draws a button"],
      journey: [
        { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "add", line: 2 },
        { from: "src/lib/math.ts", to: "src/components/Button.tsx", function: "Button", line: 3 },
      ],
    },
    {
      name: "add",
      star: "src/lib/math.ts",
      tests: ["adds two numbers", "adds <b>zero</b>"],
      journey: [{ from: "src/lib/math.ts", to: "src/components/Button.tsx", function: "Button", line: 3 }],
    },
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
});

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

    // The colour legend explains every colour with meaning, open by default.
    const legend = page.locator("#legend");
    const legendEntries = legend.locator(".legend-entry");
    expect(await legendEntries.allTextContents()).toEqual([
      "Star: a file, shining white",
      "Sun: the main entry point, a large glowing sun with a corona",
      "Entry point: a larger white star",
      "Test star: a smaller white star",
      "Neighbour galaxy: faint white stars at the outskirts",
      "Planet: a white star orbiting the selected star, on a white line",
      "Gold pulses: data flowing in from a file the selected star uses",
      "Blue pulses: data flowing out to a file that uses the selected star",
      "Gold and blue pulses: both ways (an import cycle)",
      "Lit-up code lines: gold for import lines, blue for used exports",
      "Branch: in a journey, each path of a split has its own colour and a label with its condition",
    ]);
    // Each swatch is in the exact colour the view draws: the same constants, compared as the browser computes them.
    const computed = (colours: string[]) =>
      page.evaluate((colours) => {
        const { document, getComputedStyle } = globalThis as unknown as BrowserStyle;
        return colours.map((colour) => {
          const probe = document.createElement("i");
          probe.style.color = colour;
          document.body.append(probe);
          const value = getComputedStyle(probe).color;
          probe.remove();
          return value;
        });
      }, colours);
    const { uses, "used-by": usedBy } = DIRECTION_COLOURS;
    const expectedSwatches = [
      [STARLIGHT_COLOUR],
      [SUN_COLOURS.surface, SUN_COLOURS.corona],
      [STARLIGHT_COLOUR],
      [STARLIGHT_COLOUR],
      [STARLIGHT_COLOUR],
      [STARLIGHT_COLOUR],
      [uses],
      [usedBy],
      [uses, usedBy],
      [uses, usedBy],
      [...BRANCH_PATH_COLOURS],
    ];
    const swatches = [];
    for (let entry = 0; entry < expectedSwatches.length; entry++) {
      swatches.push(
        await legendEntries
          .nth(entry)
          .locator(".legend-colour")
          .evaluateAll((elements) =>
            elements.map((element) => (globalThis as unknown as BrowserStyle).getComputedStyle(element).backgroundColor),
          ),
      );
    }
    expect(swatches).toEqual(await Promise.all(expectedSwatches.map(computed)));
    // The code view's lit-up lines read the same constants (CSS vars set at start-up).
    const cssVar = (name: string) =>
      page.evaluate((name) => {
        const { document, getComputedStyle } = globalThis as unknown as BrowserStyle;
        return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      }, name);
    expect([await cssVar("--uses"), await cssVar("--used-by")]).toEqual([uses, usedBy]);
    expect(await cssVar("--bg"), "the page around the galaxy is space black").toBe(SPACE_COLOUR);
    const emptySpace = { x: (page.viewportSize()?.width ?? 1280) - 3, y: 300, width: 1, height: 1 };
    const emptySpacePixel = await page.evaluate(async (png) => {
      const browser = globalThis as unknown as {
        createImageBitmap: (blob: Blob) => Promise<unknown>;
        OffscreenCanvas: new (width: number, height: number) => {
          getContext: (kind: "2d") => { drawImage: (image: unknown, x: number, y: number) => void; getImageData: (x: number, y: number, width: number, height: number) => { data: Uint8ClampedArray } } | null;
        };
      };
      const image = await browser.createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const context = new browser.OffscreenCanvas(1, 1).getContext("2d")!;
      context.drawImage(image, 0, 0);
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    }, (await page.screenshot({ clip: emptySpace })).toString("base64"));
    expect(emptySpacePixel, "empty space in the galaxy is pure black").toEqual([0, 0, 0]);
    // It can be collapsed and opened again.
    const legendToggle = legend.getByRole("button", { name: "Colours" });
    expect(await legendToggle.getAttribute("aria-expanded")).toBe("true");
    await legendToggle.click();
    expect(await legendToggle.getAttribute("aria-expanded")).toBe("false");
    expect(await legendEntries.first().isVisible()).toBe(false);
    expect(await legendToggle.isVisible()).toBe(true);
    await legendToggle.click();
    expect(await legendToggle.getAttribute("aria-expanded")).toBe("true");
    expect(await legendEntries.first().isVisible()).toBe(true);

    expect(await page.getAttribute("body", "data-visible-stars")).toBe("5");
    await page.getByLabel("Show test stars").uncheck();
    expect(await page.getAttribute("body", "data-visible-stars")).toBe("4");
    await page.getByLabel("Show neighbour galaxies").uncheck();
    expect(await page.getAttribute("body", "data-visible-stars")).toBe("3");
    await page.getByLabel("Show test stars").check();
    await page.getByLabel("Show neighbour galaxies").check();
    expect(await page.getAttribute("body", "data-visible-stars")).toBe("5");

    expect(await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).loosePointsInScene())).toBe(0);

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

    const starLook = (id: string) => page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).starLook(id), id);
    const looks = Object.fromEntries(
      await Promise.all(smallGalaxy.stars.map(async (star) => [star.id, await starLook(star.id)] as const)),
    );
    const sun = "src/main.ts";
    expect(looks[sun]!.look).toBe("sun");
    for (const [id, look] of Object.entries(looks).filter(([id]) => id !== sun)) {
      expect(look?.look, `${id} shines as starlight`).toBe("starlight");
      expect(look?.colour, `${id} shines white`).toBe("#ffffff");
    }
    for (const other of smallGalaxy.stars.filter((star) => star.id !== sun)) {
      expect(await starSize(sun), `the sun outshines ${other.id}`).toBeGreaterThan(1.5 * (await starSize(other.id))!);
    }
    const [testStarWithOneConnection, neighbourGalaxyWithOneConnection] = ["src/lib/math.test.ts", "pkg:react"];
    expect(await starSize(testStarWithOneConnection), "a test star is smaller").toBeLessThan((await starSize(neighbourGalaxyWithOneConnection))!);
    expect(looks[neighbourGalaxyWithOneConnection]!.opacity, "a neighbour galaxy is fainter").toBeLessThan(looks["src/lib/math.ts"]!.opacity);
    expect(looks[testStarWithOneConnection]!.opacity, "a test star is as bright as a star").toBe(looks["src/lib/math.ts"]!.opacity);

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
    const clickStar = (id: string, name?: string) => clickStarOn(page, id, name);
    const codeView = page.locator("#code-view");
    // Software rendering is slow, so the page can take a while to answer.
    const slow = { timeout: 10_000 };

    /** The star the camera orbits around, once the orbit centre has caught up with it (null until then). */
    const orbitStar = () =>
      page.evaluate(() => {
        const hooks = globalThis as unknown as SmokeTestHooks;
        const { starId, x, y, z } = hooks.orbitTarget();
        const star = starId ? hooks.starPositions()[starId] : undefined;
        return star && Math.hypot(x - star[0], y - star[1], z - star[2]) < 1 ? starId : null;
      });
    // With nothing selected the camera orbits around the main entry point, the sun.
    await expect.poll(orbitStar, slow).toBe("src/main.ts");

    // A neighbour galaxy shows its name on hover (clickStar waits for it), but clicking it selects nothing.
    await clickStar("pkg:react", "react");
    await page.waitForTimeout(500);
    expect((await page.getAttribute("body", "data-selected-star")) ?? "").toBe("");
    expect(await codeView.isVisible()).toBe(false);

    // How Button.tsx's connections look with nothing selected (pointer off every line): main.ts uses it (index 0),
    // it uses math.ts (index 1), and math.ts uses it back (index 4).
    const connectionLook = (index: number) =>
      page.evaluate((index) => (globalThis as unknown as SmokeTestHooks).connectionLook(index), index);
    await page.mouse.move(30, 400, { steps: 3 });
    const unselectedLooks = [await connectionLook(0), await connectionLook(1), await connectionLook(4)];
    expect(unselectedLooks.map((look) => look.particles)).toEqual([0, 0, 0]);

    await clickStar("src/components/Button.tsx");
    await expect.poll(() => page.getAttribute("body", "data-selected-star"), slow).toBe("src/components/Button.tsx");
    await expect.poll(() => codeView.isVisible(), slow).toBe(true);
    expect(await planets()).toEqual([
      { id: "src/lib/math.ts", direction: "both" },
      { id: "src/main.ts", direction: "used-by" },
    ]);
    const planetLook = (id: string) =>
      page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).planetLook(id), id);
    expect(await planetLook("src/main.ts")).toEqual({
      planet: STARLIGHT_COLOUR,
      tag: STARLIGHT_COLOUR,
      lines: [{ line: STARLIGHT_COLOUR, pulses: DIRECTION_COLOURS["used-by"] }],
    });
    expect(await planetLook("src/lib/math.ts")).toEqual({
      planet: STARLIGHT_COLOUR,
      tag: STARLIGHT_COLOUR,
      lines: [
        { line: STARLIGHT_COLOUR, pulses: DIRECTION_COLOURS.uses },
        { line: STARLIGHT_COLOUR, pulses: DIRECTION_COLOURS["used-by"] },
      ],
    });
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
    // The camera orbits around the selected star.
    await expect.poll(orbitStar, slow).toBe("src/components/Button.tsx");
    const star = (await starOnScreen("src/components/Button.tsx"))!;
    const codeViewBox = (await codeView.boundingBox())!;
    expect(codeViewBox.width / 1280).toBeGreaterThan(0.4);
    expect(codeViewBox.width / 1280).toBeLessThan(0.5);
    expect(star.x).toBeLessThan(codeViewBox.x);
    expect(star.x).toBeGreaterThan(0);
    // The colour legend covers neither the code view nor the selected star.
    const legend = page.locator("#legend");
    const legendCovers = async (point: ScreenPoint, box: { x: number; y: number; width: number; height: number }) => {
      const legendBox = (await legend.boundingBox())!;
      return { codeView: overlaps(legendBox, box), star: overlaps(legendBox, { ...point, width: 1, height: 1 }) };
    };
    expect(await legend.locator(".legend-entry").first().isVisible()).toBe(true);
    expect(await legendCovers(star, codeViewBox)).toEqual({ codeView: false, star: false });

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
    // The legend moves above the bottom sheet.
    expect(await legend.locator(".legend-entry").first().isVisible()).toBe(true);
    expect(await legendCovers(narrowStar, narrowCodeViewBox)).toEqual({ codeView: false, star: false });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(500);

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
    const coloursAround = async (point: ScreenPoint, size: number) => {
      const half = Math.floor(size / 2);
      const clip = { x: point.x - half, y: point.y - half, width: size, height: size };
      return page.evaluate(async (png) => {
        const browser = globalThis as unknown as BrowserCanvas;
        const image = await browser.createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const canvas = new browser.OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, image.width, image.height).data;
        let brightestRed = 0;
        let brightestBlue = 0;
        let gold = 0;
        let blue = 0;
        let white = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          const [r, b] = [pixels[i]!, pixels[i + 2]!];
          brightestRed = Math.max(brightestRed, r);
          brightestBlue = Math.max(brightestBlue, b);
          if (Math.max(r, b) < 150) continue;
          if (r - b > 50) gold++;
          else if (b - r > 50) blue++;
          else white++;
        }
        return { brightestRed, brightestBlue, gold, blue, white };
      }, (await page.screenshot({ clip })).toString("base64"));
    };
    const sampleUntil = async (
      pointOf: () => Promise<ScreenPoint | null>,
      size: number,
      isSo: (sample: Awaited<ReturnType<typeof coloursAround>>) => boolean,
      what: string,
    ) => {
      for (let attempt = 0; attempt < 30; attempt++) {
        if (isSo(await coloursAround((await pointOf())!, size))) return;
        await page.waitForTimeout(100);
      }
      throw new Error(`Never saw ${what}`);
    };
    const isGold = (sample: { brightestRed: number; gold: number; blue: number }) => sample.brightestRed > 200 && sample.gold > sample.blue;
    const isBlue = (sample: { brightestBlue: number; gold: number; blue: number }) => sample.brightestBlue > 200 && sample.blue > sample.gold;
    await page.mouse.move(30, 400, { steps: 3 });

    // Only planets: the selected star's connections to the far stars keep the faint look they have with nothing
    // selected (no gold or blue, no particles), so nothing points at the far stars.
    expect([await connectionLook(0), await connectionLook(1), await connectionLook(4)]).toEqual(unselectedLooks);
    const pulsesStartAt = (id: string) =>
      page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).planetLinePulsesStartAt(id), id);
    expect(await pulsesStartAt("src/main.ts")).toEqual([{ pulses: "blue", startsAt: "star" }]);
    expect(await pulsesStartAt("src/lib/math.ts")).toEqual([
      { pulses: "gold", startsAt: "planet" },
      { pulses: "blue", startsAt: "star" },
    ]);
    const planetLine = async (pulses: "gold" | "blue") =>
      (await page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).planetLineMidpointsOnScreen(id), "src/lib/math.ts"))
        .find((line) => line.pulses === pulses)?.point ?? null;
    const [goldLine, blueLine] = [(await planetLine("gold"))!, (await planetLine("blue"))!];
    expect(Math.hypot(goldLine.x - blueLine.x, goldLine.y - blueLine.y)).toBeGreaterThan(8);
    await sampleUntil(() => planetLine("gold"), 7, isGold, "gold pulses on a line to math.ts");
    await sampleUntil(() => planetLine("blue"), 7, isBlue, "blue pulses on a line to math.ts");
    await sampleUntil(
      () => planetOnScreen("src/lib/math.ts"),
      12,
      (sample) => sample.white >= 30 && sample.white > 3 * (sample.gold + sample.blue),
      "a white planet math.ts",
    );

    // Hovering the line to a planet shows the data flow of the connection, both ways for an import cycle, as text,
    // each labelled with its direction.
    await hoverUntilTip(() => planetLine("gold"), "add: (a: number, b: number) => number");
    expect(await planetTip.textContent()).toContain("Button: () => <b>Element</b>");
    expect(await planetTip.textContent()).toContain("uses:");
    expect(await planetTip.textContent()).toContain("used by:");
    expect(await planetTip.locator("b").count()).toBe(0);

    // Hover links (#24): an import cycle's planet, hovered on either of its lines, lights up both at once: in gold
    // the line in Button.tsx that imports math.ts, and in blue the export of Button.tsx that math.ts uses:
    // `export function Button` (7-10).
    const highlightedCodeLines = () =>
      page.evaluate(() => (globalThis as unknown as SmokeTestHooks).highlightedCodeLines());
    const lit = (tone: "uses" | "used-by", ...lines: number[]) => lines.map((line) => ({ line, tone }));
    const bothWays = [...lit("uses", 2), ...lit("used-by", 7, 8, 9, 10)];
    const codeBody = codeView.locator(".code-body");
    await expect.poll(highlightedCodeLines, slow).toEqual(bothWays);
    // Pointer leave clears it.
    const leavePlanets = async () => {
      await page.mouse.move(30, 400, { steps: 3 });
      await expect.poll(highlightedCodeLines, slow).toEqual([]);
    };
    await leavePlanets();
    await hoverUntilTip(() => planetLine("blue"), "add: (a: number, b: number) => number");
    await expect.poll(highlightedCodeLines, slow).toEqual(bothWays);
    await leavePlanets();
    // A blue planet lights up the exports of Button.tsx that main.ts uses, in blue. It keeps orbiting (and the
    // pointer may cross math.ts on the way), so keep moving onto it until its lines are lit.
    const usedByMain = lit("used-by", 7, 8, 9, 10);
    for (let attempt = 0; attempt < 40; attempt++) {
      const point = (await planetOnScreen("src/main.ts"))!;
      await page.mouse.move(point.x, point.y);
      if (JSON.stringify(await highlightedCodeLines()) === JSON.stringify(usedByMain)) break;
      await page.waitForTimeout(100);
    }
    expect(await highlightedCodeLines()).toEqual(usedByMain);
    await leavePlanets();

    // Clicking a planet selects that file. Hovering the import cycle's sphere also lights up both ways at once.
    const selectedStar = () => page.getAttribute("body", "data-selected-star");
    for (let attempt = 0; attempt < 5 && (await selectedStar()) !== "src/lib/math.ts"; attempt++) {
      await hoverUntilTip(() => planetOnScreen("src/lib/math.ts"), "add: (a: number, b: number) => number");
      await expect.poll(highlightedCodeLines, slow).toEqual(bothWays);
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
      { id: "src/components/Button.tsx", direction: "both" },
      { id: "src/lib/math.test.ts", direction: "used-by" },
    ]);

    // Test stars are planets only while "Show test stars" is on.
    // Hiding the hovered test-star planet also clears its lit-up lines (the export of math.ts it uses, in blue).
    await page.waitForTimeout(1300); // fly-in
    for (let attempt = 0; attempt < 40; attempt++) {
      const point = (await planetOnScreen("src/lib/math.test.ts"))!;
      await page.mouse.move(point.x, point.y);
      if (JSON.stringify(await highlightedCodeLines()) === JSON.stringify(lit("used-by", 2))) break;
      await page.waitForTimeout(100);
    }
    expect(await highlightedCodeLines()).toEqual(lit("used-by", 2));
    // With the keyboard, so the pointer stays where the planet was.
    const showTestStars = page.getByLabel("Show test stars");
    await showTestStars.focus();
    await page.keyboard.press("Space");
    expect(await showTestStars.isChecked()).toBe(false);
    expect(await planets()).toEqual([{ id: "src/components/Button.tsx", direction: "both" }]);
    await expect.poll(highlightedCodeLines, slow).toEqual([]);
    await page.getByLabel("Show test stars").check();
    expect((await planets()).map((planet) => planet.id)).toContain("src/lib/math.test.ts");

    await page.keyboard.press("Escape");
    await expect.poll(() => codeView.isVisible(), slow).toBe(false);
    expect(await page.getAttribute("body", "data-selected-star")).toBe("");
    // Back to orbiting around the sun.
    await expect.poll(orbitStar, slow).toBe("src/main.ts");

    // A plain gold planet (no import cycle), hovered on its sphere, lights up only the import of it: line 81 of
    // main.ts, which is below the fold, so the code scrolls to it.
    await clickStar("src/main.ts");
    await expect.poll(() => codeView.isVisible(), slow).toBe(true);
    await expect.poll(() => codeLines.count(), slow).toBe(83);
    // The pulses on its line move inward, from the gold planet Button.tsx to main.ts.
    expect(await pulsesStartAt("src/components/Button.tsx")).toEqual([{ pulses: "gold", startsAt: "planet" }]);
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
      await expect.poll(highlightedCodeLines, slow).toEqual(lit("uses", 81));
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

  it("shows only the sun's name when the pointer is on its disc, not on the faint corona around it", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    await page.goto(server.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });
    await page.waitForTimeout(1000);
    const sun = "src/main.ts";
    const hoveredNameAt = async (offsetOverSize: number) => {
      const { centre, size } = await page.evaluate((id) => {
        const hooks = globalThis as unknown as SmokeTestHooks;
        return { centre: hooks.starOnScreen(id)!, size: hooks.starSizeOnScreen(id)! };
      }, sun);
      const offset = offsetOverSize * size;
      await page.mouse.move(30, 400, { steps: 2 });
      await page.mouse.move(centre.x + offset, centre.y + offset, { steps: 4 });
      await page.waitForTimeout(300);
      return ((await page.textContent(".float-tooltip-kap")) ?? "").trim();
    };
    await expect.poll(() => hoveredNameAt(0), { timeout: 10_000 }).toBe("main.ts");
    const faintCoronaOffsetOverSize = 0.3;
    for (let sample = 0; sample < 5; sample++) {
      expect(await hoveredNameAt(faintCoronaOffsetOverSize), "the transparent part of the sun's square").not.toBe("main.ts");
    }
  }, 60_000);

  it("lists the behaviours found through the tests next to the galaxy, largest journey first, each with its steps and its tests' names", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    await page.goto(server.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });

    expect(await page.isVisible("#behaviours")).toBe(true);
    expect(await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).listedBehaviours())).toEqual([
      { name: "Button", steps: "2 steps", tests: '"draws a button"' },
      { name: "add", steps: "1 step", tests: '"adds two numbers", "adds <b>zero</b>"' },
    ]);
  }, 60_000);

  it("counts only the calls into another star as a behaviour's steps, never its returns or stops", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const countedGalaxy = await serveGalaxy(
      {
        ...smallGalaxy,
        behaviours: [
          {
            name: "Button",
            star: "src/components/Button.tsx",
            tests: ["draws a button"],
            journey: [
              { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "add", line: 2 },
              { from: "src/lib/math.ts", to: "src/components/Button.tsx", function: "add", line: 2, returns: true },
              { from: "src/components/Button.tsx", to: "src/components/Button.tsx", function: "done", line: 4, trailLost: "The function is handed in from elsewhere." },
            ],
          },
        ],
      },
      sourceFiles,
    );
    onTestFinished(countedGalaxy.close);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    await page.goto(countedGalaxy.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });

    expect(await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).listedBehaviours())).toEqual([
      { name: "Button", steps: "1 step", tests: '"draws a button"' },
    ]);
  }, 60_000);

  it("keeps a long behaviour list clear of the colour legend", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const manyBehaviours = await serveGalaxy(
      {
        ...smallGalaxy,
        behaviours: Array.from({ length: 30 }, (_, index) => ({
          name: `behaviour${index}`,
          star: "src/lib/math.ts",
          tests: ["does the first thing it should", "does the second thing it should"],
          journey: [],
        })),
      },
      sourceFiles,
    );
    onTestFinished(manyBehaviours.close);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    await page.goto(manyBehaviours.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });

    const listBox = (await page.locator("#behaviours").boundingBox())!;
    const legendBox = (await page.locator("#legend").boundingBox())!;
    expect(overlaps(listBox, legendBox), "the behaviour list stays clear of the colour legend").toBe(false);
    expect(listBox.height, "the list still shows several behaviours").toBeGreaterThan(100);
  }, 60_000);

  it("lines up a picked behaviour's stars in first-visit order, fades the rest, and puts them back on Esc or the close button", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const journeyGalaxy = await serveGalaxy(
      {
        ...smallGalaxy,
        behaviours: [
          {
            name: "Button",
            star: "src/components/Button.tsx",
            tests: ["draws a button"],
            journey: [
              { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "add", line: 9 },
              { from: "src/lib/math.ts", to: "src/components/Button.tsx", function: "Button", line: 2 },
              { from: "src/components/Button.tsx", to: "pkg:react", function: "useState", line: 8 },
            ],
          },
        ],
      },
      sourceFiles,
    );
    onTestFinished(journeyGalaxy.close);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(journeyGalaxy.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });
    const lineUp = ["src/components/Button.tsx", "src/lib/math.ts", "pkg:react"];
    const others = ["src/main.ts", "src/lib/math.test.ts"];
    const opacityOf = (id: string) => page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).starLook(id)!.opacity, id);
    const galaxyOpacities = await Promise.all([...lineUp, ...others].map(opacityOf));
    const backInTheGalaxy = async () => {
      await page.waitForFunction(() => {
        const hooks = globalThis as unknown as SmokeTestHooks;
        return hooks.journey() === null && hooks.starsAwayFromTheirPlace().length === 0;
      }, undefined, { timeout: 15_000 });
      expect(await page.getAttribute("body", "data-mode")).toBe("galaxy");
      await expect.poll(() => Promise.all([...lineUp, ...others].map(opacityOf)), { message: "every star shines as before", timeout: 10_000 }).toEqual(galaxyOpacities);
    };
    const pickButtonBehaviour = async () => {
      await page.click('li.behaviour[data-star="src/components/Button.tsx"] button');
      await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journey()?.settled === true, undefined, { timeout: 15_000 });
      expect(await page.getAttribute("body", "data-mode")).toBe("journey");
    };

    await pickButtonBehaviour();
    expect(await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journey())).toEqual({ behaviour: "Button", lineUp, settled: true });
    expect(await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).starsAwayFromTheirPlace()), "only the journey's stars left the galaxy").toEqual(
      [...lineUp].sort(),
    );
    const points = await Promise.all(lineUp.map((id) => page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).starOnScreen(id)!, id)));
    const sideBox = (await page.locator("#side").boundingBox())!;
    const across = points.at(-1)!.x - points[0]!.x;
    for (const [index, point] of points.entries()) {
      expect(point.x, `${lineUp[index]} is right of the side panel`).toBeGreaterThan(sideBox.x + sideBox.width);
      expect(point.x, `${lineUp[index]} is on screen`).toBeLessThan(1280);
      expect(point.y, `${lineUp[index]} is on screen`).toBeGreaterThan(0);
      expect(point.y, `${lineUp[index]} is on screen`).toBeLessThan(800);
      if (index > 0) expect(point.x - points[index - 1]!.x, "each star stands right of the one visited before it").toBeGreaterThan(across / 4);
      expect(Math.abs(point.y - points[0]!.y), "the stars line up on a gentle curve").toBeLessThan(across / 4);
    }
    for (const id of lineUp) expect(await opacityOf(id), `${id} shines`).toBeGreaterThanOrEqual(0.45);
    for (const id of others) expect(await opacityOf(id), `${id} fades`).toBeLessThan(0.1);

    await page.keyboard.press("Escape");
    await backInTheGalaxy();

    await pickButtonBehaviour();
    await page.click("#journey-close");
    await backInTheGalaxy();

    await clickStarOn(page, "src/lib/math.ts");
    await page.waitForSelector('body[data-selected-star="src/lib/math.ts"]', { timeout: 10_000 });
    expect(errors).toEqual([]);
  }, 90_000);

  it("steps through a journey one step at a time, building up the road travelled, with calls above the stars and returns below", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const journeyGalaxy = await serveGalaxy(
      {
        ...smallGalaxy,
        behaviours: [
          {
            name: "Button",
            star: "src/components/Button.tsx",
            tests: ["draws a button"],
            journey: [
              { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "add", line: 9 },
              { from: "src/lib/math.ts", to: "src/components/Button.tsx", function: "add", line: 9, returns: true },
              { from: "src/components/Button.tsx", to: "pkg:react", function: "useState", line: 8 },
            ],
          },
        ],
      },
      sourceFiles,
    );
    onTestFinished(journeyGalaxy.close);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(journeyGalaxy.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });
    await page.click('li.behaviour[data-star="src/components/Button.tsx"] button');
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journey()?.settled === true, undefined, { timeout: 15_000 });

    const currentStep = () => page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyStep());
    const arcStates = () => page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyArcs().map((arc) => arc.state));
    const expectStep = async (number: number, functionName: string, states: string[], pulseLabel = functionName) => {
      expect(await currentStep()).toMatchObject({ number, total: 3, function: functionName });
      expect(await page.textContent("#journey .journey-counter")).toBe(`Step ${number} of 3`);
      expect(await arcStates()).toEqual(states);
      await expect.poll(() => page.textContent(".journey-pulse-label"), { message: "the pulse carries the function's name" }).toBe(pulseLabel);
    };

    await expectStep(1, "add", ["current", "hinted", "hidden"]);
    await page.waitForTimeout(1500);
    expect((await currentStep())?.number, "nothing plays by itself").toBe(1);

    await page.keyboard.press("ArrowRight");
    await expectStep(2, "add", ["travelled", "current", "hinted"], "← add");
    expect(await currentStep(), "a return is a step of its own").toEqual({ number: 2, total: 3, function: "add", returns: true });

    await expect
      .poll(
        () =>
          page.evaluate(() =>
            (globalThis as unknown as SmokeTestHooks).journeyArcs().map((arc) => Math.round(arc.opacity * 100) / 100),
          ),
        { message: "a travelled step stays faint, the current one is bright, the next is hinted", timeout: 10_000 },
      )
      .toSatisfy((opacities: number[]) => opacities[1]! > 0.8 && opacities[0]! > opacities[2]! && opacities[2]! > 0 && opacities[0]! < 0.5);

    const pulse = (await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyPulseOnScreen()))!;
    const labelBox = (await page.locator(".journey-pulse-label").boundingBox())!;
    const labelCentre = { x: labelBox.x + labelBox.width / 2, y: labelBox.y + labelBox.height / 2 };
    expect(Math.hypot(labelCentre.x - pulse.x, labelCentre.y - pulse.y), "the function name sits next to the pulse").toBeLessThan(80);

    await page.click("#journey-next");
    await expectStep(3, "useState", ["travelled", "travelled", "current"]);
    expect(await page.isDisabled("#journey-next"), "there is no step after the last").toBe(true);
    await page.keyboard.press("ArrowRight");
    expect((await currentStep())?.number).toBe(3);

    const arcs = await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyArcs());
    const journeySteps = [
      ["src/components/Button.tsx", "src/lib/math.ts"],
      ["src/lib/math.ts", "src/components/Button.tsx"],
      ["src/components/Button.tsx", "pkg:react"],
    ];
    for (const [index, [from, to]] of journeySteps.entries()) {
      const ends = await Promise.all([from!, to!].map((id) => page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).starOnScreen(id)!, id)));
      const middle = arcs[index]!.middleOnScreen.y;
      if (index === 1) expect(middle, `the return ${from} -> ${to} arcs below the line of stars`).toBeGreaterThan(Math.max(ends[0]!.y, ends[1]!.y) + 10);
      else expect(middle, `the call ${from} -> ${to} arcs above the line of stars`).toBeLessThan(Math.min(ends[0]!.y, ends[1]!.y) - 10);
    }

    await page.keyboard.press("ArrowLeft");
    await expectStep(2, "add", ["travelled", "current", "hinted"], "← add");
    await page.click("#journey-previous");
    await expectStep(1, "add", ["current", "hinted", "hidden"]);
    expect(await page.isDisabled("#journey-previous"), "there is no step before the first").toBe(true);

    await page.keyboard.press("Escape");
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journeyStep() === null, undefined, { timeout: 10_000 });
    expect(await page.isHidden(".journey-pulse-label"), "the pulse's name leaves with the journey").toBe(true);
    expect(errors).toEqual([]);
  }, 90_000);

  it("shows the data going in and coming back while a step's arc or pulse is hovered", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const journeyGalaxy = await serveGalaxy(
      {
        ...smallGalaxy,
        behaviours: [
          {
            name: "Button",
            star: "src/components/Button.tsx",
            tests: ["draws a button"],
            journey: [
              { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "add", line: 9, data: { in: ["a: number", "b: number"], out: "number" } },
              { from: "src/lib/math.ts", to: "src/components/Button.tsx", function: "Button", line: 2 },
            ],
          },
        ],
      },
      sourceFiles,
    );
    onTestFinished(journeyGalaxy.close);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(journeyGalaxy.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });
    await page.click('li.behaviour[data-star="src/components/Button.tsx"] button');
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journey()?.settled === true, undefined, { timeout: 15_000 });
    const shownStepData = () => page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyStepData());
    const moveAway = () => page.mouse.move(1250, 780, { steps: 3 });

    expect(await shownStepData(), "the picture stays calm until a step is hovered").toBeNull();
    const firstArc = (await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyArcs()))[0]!.middleOnScreen;
    await page.mouse.move(firstArc.x - 4, firstArc.y - 4);
    await page.mouse.move(firstArc.x, firstArc.y, { steps: 4 });
    await expect.poll(shownStepData, { message: "hovering a step's arc shows its data" }).toBe("a: number, b: number → number");
    expect(await page.textContent(".journey-step-data")).toBe("a: number, b: number → number");

    await moveAway();
    await expect.poll(shownStepData, { message: "moving away hides the data again" }).toBeNull();
    expect(await page.isHidden(".journey-step-data")).toBe(true);

    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(1000);
    const pulse = (await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyPulseOnScreen()))!;
    await page.mouse.move(pulse.x - 4, pulse.y - 4);
    await page.mouse.move(pulse.x, pulse.y, { steps: 4 });
    await expect.poll(shownStepData, { message: "hovering the pulse shows its step's data, or says there is none" }).toBe("No type information for this step");

    await page.keyboard.press("Escape");
    await expect.poll(shownStepData, { message: "the data leaves with the journey" }).toBeNull();
    expect(errors).toEqual([]);
  }, 90_000);

  it("lets the code view follow a journey, lighting up the line of each call and, on a return, the line of the call it goes back to", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const journeyGalaxy = await serveGalaxy(
      {
        ...smallGalaxy,
        behaviours: [
          {
            name: "Button",
            star: "src/components/Button.tsx",
            tests: ["draws a button"],
            journey: [
              { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "add", line: 9 },
              { from: "src/lib/math.ts", to: "src/components/Button.tsx", function: "Button", line: 1 },
              { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "Button", line: 1, returns: true },
              { from: "src/components/Button.tsx", to: "pkg:react", function: "useState", line: 8 },
            ],
          },
        ],
      },
      sourceFiles,
    );
    onTestFinished(journeyGalaxy.close);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(journeyGalaxy.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });
    await page.click('li.behaviour[data-star="src/components/Button.tsx"] button');
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journey()?.settled === true, undefined, { timeout: 15_000 });

    const codeViewShows = () => page.evaluate(() => (globalThis as unknown as SmokeTestHooks).codeViewShows());
    const expectCodeViewAt = (file: string, line: number) =>
      expect.poll(codeViewShows, { message: `the code view shows ${file} with line ${line} lit up`, timeout: 10_000 }).toEqual({ file, lines: [line] });

    expect(await codeViewShows(), "the code view stays closed until it is opened").toBeNull();
    await page.click("#journey-code");
    await expectCodeViewAt("src/components/Button.tsx", 9);
    expect(await page.getAttribute("#journey-code", "aria-pressed")).toBe("true");

    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journey()?.settled === true, undefined, { timeout: 15_000 });
    const codeViewLeft = (await page.locator("#code-view").boundingBox())!.x;
    for (const id of ["src/components/Button.tsx", "src/lib/math.ts"]) {
      const star = (await page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).starOnScreen(id)!, id))!;
      expect(star.x, `${id} is not hidden behind the code view`).toBeLessThan(codeViewLeft);
    }

    await page.keyboard.press("ArrowRight");
    await expectCodeViewAt("src/lib/math.ts", 1);
    await page.click("#journey-next");
    await expectCodeViewAt("src/lib/math.ts", 1);
    await page.click("#journey-next");
    await expectCodeViewAt("src/components/Button.tsx", 8);
    await page.keyboard.press("ArrowLeft");
    await expectCodeViewAt("src/lib/math.ts", 1);
    await page.keyboard.press("ArrowLeft");

    await page.click("#code-view .x");
    expect(await codeViewShows(), "closing the code view leaves just the galaxy").toBeNull();
    expect(await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journey()?.behaviour), "the journey stays open").toBe("Button");
    expect(await page.getAttribute("#journey-code", "aria-pressed")).toBe("false");
    await page.keyboard.press("ArrowLeft");
    expect(await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyStep()?.number), "stepping works as before").toBe(1);
    expect(await codeViewShows()).toBeNull();

    await page.click("#journey-code");
    await expectCodeViewAt("src/components/Button.tsx", 9);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journey() === null, undefined, { timeout: 10_000 });
    expect(await codeViewShows(), "the code view leaves with the journey").toBeNull();
    expect(errors).toEqual([]);
  }, 90_000);

  it("marks a step that repeats in a loop next to its function name", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const journeyGalaxy = await serveGalaxy(
      {
        ...smallGalaxy,
        behaviours: [
          {
            name: "Button",
            star: "src/components/Button.tsx",
            tests: ["draws a button"],
            journey: [
              { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "add", line: 9, repeated: true },
              { from: "src/lib/math.ts", to: "src/components/Button.tsx", function: "Button", line: 2 },
            ],
          },
        ],
      },
      sourceFiles,
    );
    onTestFinished(journeyGalaxy.close);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    await page.goto(journeyGalaxy.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });
    await page.click('li.behaviour[data-star="src/components/Button.tsx"] button');
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journeyStep() !== null, undefined, { timeout: 15_000 });
    const currentStep = () => page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyStep());

    expect(await currentStep()).toEqual({ number: 1, total: 2, function: "add", repeated: true });
    await expect.poll(() => page.textContent(".journey-pulse-label"), { message: "the pulse says the call repeats", timeout: 10_000 }).toBe("add ↻ repeats");

    await page.keyboard.press("ArrowRight");
    expect(await currentStep()).toEqual({ number: 2, total: 2, function: "Button" });
    await expect.poll(() => page.textContent(".journey-pulse-label"), { message: "a single call carries only its name", timeout: 10_000 }).toBe("Button");
  }, 60_000);

  it("shows why the trail is lost next to the pulse when stepping onto a stop", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const pickedFromData = "The function is picked from data: which one runs is only known when the code runs.";
    const handedToReact = "add is handed to react, which calls it later.";
    const journeyGalaxy = await serveGalaxy(
      {
        ...smallGalaxy,
        behaviours: [
          {
            name: "Button",
            star: "src/components/Button.tsx",
            tests: ["draws a button"],
            journey: [
              { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "add", line: 9 },
              { from: "src/lib/math.ts", to: "src/lib/math.ts", function: "handlers[kind]", line: 2, trailLost: pickedFromData },
              { from: "src/components/Button.tsx", to: "pkg:react", function: "useState", line: 8, trailLost: handedToReact },
            ],
          },
        ],
      },
      sourceFiles,
    );
    onTestFinished(journeyGalaxy.close);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(journeyGalaxy.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });
    await page.click('li.behaviour[data-star="src/components/Button.tsx"] button');
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journey()?.settled === true, undefined, { timeout: 15_000 });
    const trailLost = () => page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyTrailLost());

    expect(await trailLost(), "a step the code reader could follow is no stop").toBeNull();
    expect(await page.isHidden(".journey-trail-lost")).toBe(true);

    await page.keyboard.press("ArrowRight");
    expect(await trailLost()).toBe(pickedFromData);
    await expect.poll(() => page.isVisible(".journey-trail-lost"), { message: "the reason is shown", timeout: 10_000 }).toBe(true);
    expect(await page.textContent(".journey-trail-lost")).toBe(pickedFromData);
    expect(await page.textContent(".journey-pulse-label")).toBe("handlers[kind]");
    await page.waitForTimeout(800);
    const pulse = (await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyPulseOnScreen()))!;
    const reasonBox = (await page.locator(".journey-trail-lost").boundingBox())!;
    const nearestPointOfReason = {
      x: Math.min(Math.max(pulse.x, reasonBox.x), reasonBox.x + reasonBox.width),
      y: Math.min(Math.max(pulse.y, reasonBox.y), reasonBox.y + reasonBox.height),
    };
    expect(Math.hypot(nearestPointOfReason.x - pulse.x, nearestPointOfReason.y - pulse.y), "the reason sits next to the pulse").toBeLessThan(80);

    await page.keyboard.press("ArrowRight");
    expect(await trailLost()).toBe(handedToReact);
    await expect.poll(() => page.textContent(".journey-trail-lost"), { timeout: 10_000 }).toBe(handedToReact);

    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    expect(await trailLost()).toBeNull();
    expect(await page.isHidden(".journey-trail-lost"), "the reason leaves when stepping off the stop").toBe(true);

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journeyStep() === null, undefined, { timeout: 10_000 });
    expect(await trailLost()).toBeNull();
    expect(await page.isHidden(".journey-trail-lost"), "the reason leaves with the journey").toBe(true);
    expect(errors).toEqual([]);
  }, 90_000);

  it("gives each path of a branch its own colour and a label with its condition", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const split = { star: "src/components/Button.tsx", line: 7 };
    const journeyGalaxy = await serveGalaxy(
      {
        ...smallGalaxy,
        behaviours: [
          {
            name: "Button",
            star: "src/components/Button.tsx",
            tests: ["draws a button"],
            journey: [
              { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "add", line: 8, branch: { ...split, path: 0, condition: "count > 0" } },
              { from: "src/components/Button.tsx", to: "pkg:react", function: "useState", line: 9, branch: { ...split, path: 1, condition: "else" } },
              { from: "src/lib/math.ts", to: "src/components/Button.tsx", function: "Button", line: 2 },
            ],
          },
        ],
      },
      sourceFiles,
    );
    onTestFinished(journeyGalaxy.close);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(journeyGalaxy.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });
    await page.click('li.behaviour[data-star="src/components/Button.tsx"] button');
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journey()?.settled === true, undefined, { timeout: 15_000 });

    const arcs = await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyArcs());
    expect(arcs.map(({ branch, colour }) => ({ branch, colour }))).toEqual([
      { branch: { path: 0, condition: "count > 0" }, colour: BRANCH_PATH_COLOURS[0] },
      { branch: { path: 1, condition: "else" }, colour: BRANCH_PATH_COLOURS[1] },
      { branch: null, colour: STARLIGHT_COLOUR },
    ]);
    const meaningfulColours = [STARLIGHT_COLOUR, ...Object.values(DIRECTION_COLOURS), BRANCH_PATH_COLOURS[0], BRANCH_PATH_COLOURS[1]];
    expect(new Set(meaningfulColours).size, "the paths differ from each other, from white and from gold and blue").toBe(meaningfulColours.length);

    const labels = page.locator(".journey-branch-label");
    await expect.poll(() => labels.evaluateAll((elements) => elements.filter((element) => !(element as unknown as { hidden: boolean }).hidden).map((element) => element.textContent))).toEqual(["count > 0", "else"]);
    const labelColours = await labels.evaluateAll((elements) => elements.map((element) => (globalThis as unknown as BrowserStyle).getComputedStyle(element).color));
    const computedColour = (colour: string) =>
      page.evaluate((colour) => {
        const { document, getComputedStyle } = globalThis as unknown as BrowserStyle;
        const probe = document.createElement("i");
        probe.style.color = colour;
        document.body.append(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      }, colour);
    expect(labelColours, "each label is in its path's colour").toEqual([await computedColour(BRANCH_PATH_COLOURS[0]), await computedColour(BRANCH_PATH_COLOURS[1])]);
    const firstLabel = (await labels.first().boundingBox())!;
    const firstMiddle = arcs[0]!.middleOnScreen;
    expect(Math.hypot(firstLabel.x + firstLabel.width / 2 - firstMiddle.x, firstLabel.y + firstLabel.height / 2 - firstMiddle.y), "a label sits at its arc").toBeLessThan(80);

    await page.keyboard.press("Escape");
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journeyStep() === null, undefined, { timeout: 10_000 });
    expect(await labels.count(), "the labels leave with the journey").toBe(0);
    expect(errors).toEqual([]);
  }, 90_000);

  it("opens a star during a journey to show the calls folded inside its visit, in run order, and closes it again at the same step", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const journeyGalaxy = await serveGalaxy(
      {
        ...smallGalaxy,
        behaviours: [
          {
            name: "Button",
            star: "src/components/Button.tsx",
            tests: ["draws a button"],
            foldedCalls: ["setUp"],
            journey: [
              { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "add", line: 9, foldedCalls: ["round", "clamp"] },
              { from: "src/lib/math.ts", to: "src/components/Button.tsx", function: "Button", line: 2, foldedCalls: ["render"] },
              { from: "src/components/Button.tsx", to: "src/lib/math.ts", function: "Button", line: 2, returns: true },
              { from: "src/components/Button.tsx", to: "pkg:react", function: "useState", line: 8 },
            ],
          },
        ],
      },
      sourceFiles,
    );
    onTestFinished(journeyGalaxy.close);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(journeyGalaxy.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });
    await page.click('li.behaviour[data-star="src/components/Button.tsx"] button');
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).journey()?.settled === true, undefined, { timeout: 15_000 });
    await page.keyboard.press("ArrowRight");

    const openedStar = () => page.evaluate(() => (globalThis as unknown as SmokeTestHooks).openedStar());
    const shownCalls = () => page.locator("#journey-star .journey-star-call").allTextContents();
    const stepNumber = async () => (await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journeyStep()))?.number;

    await clickStarOn(page, "src/lib/math.ts");
    await expect.poll(openedStar, { timeout: 10_000 }).toEqual({ star: "src/lib/math.ts", foldedCalls: ["round", "clamp"] });
    expect(await page.isVisible("#journey-star")).toBe(true);
    expect(await shownCalls(), "the calls folded inside, in run order").toEqual(["round", "clamp"]);
    expect(await page.getAttribute("body", "data-selected-star"), "no solar system opens in journey mode").toBeFalsy();

    await clickStarOn(page, "src/lib/math.ts");
    await expect.poll(openedStar, { message: "clicking the star again closes it", timeout: 10_000 }).toBeNull();
    expect(await page.isHidden("#journey-star")).toBe(true);
    expect(await stepNumber(), "the journey stays at the same step").toBe(2);

    await clickStarOn(page, "src/components/Button.tsx");
    await expect.poll(openedStar, { message: "the visit the current step arrived at", timeout: 10_000 }).toEqual({ star: "src/components/Button.tsx", foldedCalls: ["render"] });
    await page.keyboard.press("Escape");
    await expect.poll(openedStar, { message: "Esc closes the star", timeout: 10_000 }).toBeNull();
    expect((await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).journey()))?.behaviour, "Esc closes only the star").toBe("Button");
    expect(await stepNumber()).toBe(2);

    await page.keyboard.press("ArrowRight");
    await clickStarOn(page, "src/lib/math.ts");
    await expect.poll(openedStar, { message: "a return goes back to the visit it left", timeout: 10_000 }).toEqual({ star: "src/lib/math.ts", foldedCalls: ["round", "clamp"] });
    await page.keyboard.press("Escape");

    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await clickStarOn(page, "src/components/Button.tsx");
    await expect.poll(openedStar, { message: "the first star's own visit", timeout: 10_000 }).toEqual({ star: "src/components/Button.tsx", foldedCalls: ["setUp"] });

    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => (globalThis as unknown as SmokeTestHooks).backInGalaxyMode(), undefined, { timeout: 30_000 });
    expect(await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).starsAwayFromTheirPlace())).toEqual([]);
    expect(await page.isHidden("#journey-star")).toBe(true);
    await clickStarOn(page, "src/lib/math.ts");
    await page.waitForSelector('body[data-selected-star="src/lib/math.ts"]', { timeout: 10_000 });
    expect(errors).toEqual([]);
  }, 150_000);

  it("draws a sun even when it is the only star", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const loneSun = await serveGalaxy(
      { codebase: "lone-sun", stars: [{ id: "src/main.ts", folder: "src", kind: "entry-point", alsoUses: [] }], connections: [], behaviours: [] },
      { "src/main.ts": "console.log(1);\n" },
    );
    onTestFinished(loneSun.close);
    const page = await browser!.newPage();
    onTestFinished(() => page.close());
    await page.goto(loneSun.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });
    const hooks = await page.evaluate(() => {
      const hooks = globalThis as unknown as SmokeTestHooks;
      return { look: hooks.starLook("src/main.ts")?.look, size: hooks.starSize("src/main.ts") };
    });
    expect(await page.isHidden("#behaviours"), "a codebase without tests shows no behaviour list").toBe(true);
    expect(await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).listedBehaviours())).toEqual([]);
    expect(hooks.look).toBe("sun");
    expect(hooks.size, "the sun is at least as large as an entry point's starlight").toBeGreaterThanOrEqual(2 * 1.3 * 1.9);
  }, 60_000);

  it("keeps every planet of a large sun on screen after flying in to it", async (context) => {
    if (skipReason) return context.skip(skipReason);
    const planetIds = ["a", "b", "c", "d", "e", "f"].map((name) => `src/${name}.ts`);
    const connection = (from: string, to: string) => ({ from, to, dataFlow: [], importLines: [{ start: 1, end: 1 }], usedExportLines: [{ start: 1, end: 1 }] });
    const largeSun = await serveGalaxy(
      {
        codebase: "large-sun",
        stars: [
          { id: "src/main.ts", folder: "src", kind: "entry-point", alsoUses: [] },
          ...planetIds.map((id) => ({ id, folder: "src", kind: "star" as const, alsoUses: [] })),
        ],
        connections: [
          ...planetIds.map((id) => connection("src/main.ts", id)),
          ...planetIds.slice(1).map((id) => connection("src/a.ts", id)),
        ],
        behaviours: [],
      },
      Object.fromEntries(["src/main.ts", ...planetIds].map((id) => [id, "export const x = 1;\n"])),
    );
    onTestFinished(largeSun.close);
    const page = await browser!.newPage({ viewport: { width: 1280, height: 800 } });
    onTestFinished(() => page.close());
    await page.goto(largeSun.url);
    await page.waitForSelector("body[data-galaxy=ready]", { timeout: 20_000 });
    await page.waitForTimeout(1000);
    for (let attempt = 0; attempt < 20 && (await page.getAttribute("body", "data-selected-star")) !== "src/main.ts"; attempt++) {
      const centre = (await page.evaluate(() => (globalThis as unknown as SmokeTestHooks).starOnScreen("src/main.ts")))!;
      await page.mouse.move(centre.x - 4, centre.y - 4);
      await page.mouse.move(centre.x, centre.y, { steps: 4 });
      await page.waitForTimeout(250);
      await page.mouse.click(centre.x, centre.y);
      await page.waitForTimeout(250);
    }
    expect(await page.getAttribute("body", "data-selected-star")).toBe("src/main.ts");
    await page.waitForTimeout(1500);
    const codeViewLeft = (await page.locator("#code-view").boundingBox())!.x;
    const planetsOffScreen = await page.evaluate(
      ({ ids, right }) => {
        const hooks = globalThis as unknown as SmokeTestHooks;
        return ids.filter((id) => {
          const point = hooks.planetOnScreen(id)!;
          return point.x < 0 || point.x > right || point.y < 0 || point.y > 800;
        });
      },
      { ids: planetIds, right: codeViewLeft },
    );
    expect(planetsOffScreen, "planets outside the 3D area").toEqual([]);
  }, 60_000);
});

type TooltipPage = { document: { querySelector(selector: string): { textContent: string | null } | null } };

async function clickStarOn(page: Page, id: string, name = id.split("/").pop()!): Promise<void> {
  const starOnScreen = () => page.evaluate((id) => (globalThis as unknown as SmokeTestHooks).starOnScreen(id), id);
  for (let attempt = 0; attempt < 20; attempt++) {
    const point = (await starOnScreen())!;
    const offset = attempt % 2 ? 1.5 : 0;
    await page.mouse.move(point.x - 4, point.y - 4);
    await page.mouse.move(point.x + offset, point.y + offset, { steps: 4 });
    await page.waitForTimeout(250);
    const hovered = await page
      .waitForFunction(
        (name) => (globalThis as unknown as TooltipPage).document.querySelector(".float-tooltip-kap")?.textContent?.trim() === name,
        name,
        { timeout: 2_000 },
      )
      .then(
        () => true,
        () => false,
      );
    const now = (await starOnScreen())!;
    const stillThere = Math.hypot(now.x - point.x, now.y - point.y) < 1;
    if (hovered && stillThere) {
      await page.mouse.click(point.x + offset, point.y + offset);
      return;
    }
  }
  throw new Error(`Could not hover ${id}`);
}

async function serveGalaxy(galaxy: Galaxy, files: Record<string, string>): Promise<{ url: string; close: () => Promise<void> }> {
  const codebase = createFixtureProject(files);
  const galaxyServer = await startGalaxyServer(galaxy, join(process.cwd(), "dist", "view"), { codebaseRoot: codebase.root });
  return {
    url: galaxyServer.url,
    close: async () => {
      await galaxyServer.close();
      codebase.cleanup();
    },
  };
}
