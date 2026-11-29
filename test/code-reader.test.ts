import { afterEach, describe, expect, it } from "vitest";
import { readGalaxy } from "../src/code-reader/index.js";
import type { Galaxy } from "../src/galaxy.js";
import { createFixtureProject } from "./fixture.js";

let cleanup: (() => void) | undefined;
afterEach(() => cleanup?.());

function project(files: Record<string, string>): string {
  const fixture = createFixtureProject(files);
  cleanup = fixture.cleanup;
  return fixture.root;
}

/** Reads the folder and expects galaxy data back (not a notice). */
async function readGalaxyData(root: string): Promise<Galaxy> {
  const result = await readGalaxy(root);
  if (result.kind !== "galaxy") throw new Error(`Expected galaxy data, got ${JSON.stringify(result)}`);
  return result.galaxy;
}

describe("code reader", () => {
  it("makes one star per code file, coloured by its folder", async () => {
    const root = project({
      "src/main.ts": "export const start = 1;\n",
      "src/components/Button.tsx": "export function Button() { return null; }\n",
    });

    const galaxy = await readGalaxyData(root);

    const stars = galaxy.stars.map((s) => ({ id: s.id, folder: s.folder })).sort((a, b) => a.id.localeCompare(b.id));
    expect(stars).toEqual([
      { id: "src/components/Button.tsx", folder: "src/components" },
      { id: "src/main.ts", folder: "src" },
    ]);
  });
});

describe("code reader connections", () => {
  it("makes one connection per relative import, from the importing star to the imported star", async () => {
    const root = project({
      "src/main.ts": 'import { Button } from "./components/Button";\nimport { add } from "./lib/math.js";\nconsole.log(Button, add);\n',
      "src/components/Button.tsx": 'import { add } from "../lib/math";\nexport function Button() { return add(1, 2); }\n',
      "src/lib/math.ts": "export function add(a: number, b: number) { return a + b; }\n",
    });

    const galaxy = await readGalaxyData(root);

    const connections = galaxy.connections.map((c) => `${c.from} -> ${c.to}`).sort();
    expect(connections).toEqual([
      "src/components/Button.tsx -> src/lib/math.ts",
      "src/main.ts -> src/components/Button.tsx",
      "src/main.ts -> src/lib/math.ts",
    ]);
  });
});

describe("code reader with a tsconfig.json", () => {
  it("turns an @/ path alias into a connection to the right star", async () => {
    const root = project({
      "tsconfig.json": JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } } }),
      "src/app.ts": 'import { add } from "@/lib/math";\nconsole.log(add(1, 2));\n',
      "src/lib/math.ts": "export function add(a: number, b: number) { return a + b; }\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.connections.map((c) => `${c.from} -> ${c.to}`)).toEqual(["src/app.ts -> src/lib/math.ts"]);
  });

  it("makes stars of .js and .jsx files even when the tsconfig.json does not allow JS", async () => {
    const root = project({
      "tsconfig.json": JSON.stringify({ compilerOptions: { allowJs: false }, include: ["src/**/*.ts"] }),
      "src/app.ts": 'import { legacy } from "./legacy.js";\nconsole.log(legacy);\n',
      "src/legacy.js": "export const legacy = 1;\n",
      "src/Widget.jsx": "export function Widget() { return null; }\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.stars.map((s) => s.id).sort()).toEqual(["src/Widget.jsx", "src/app.ts", "src/legacy.js"]);
    expect(galaxy.connections.map((c) => `${c.from} -> ${c.to}`)).toEqual(["src/app.ts -> src/legacy.js"]);
  });
});

describe("code reader finding the codebase", () => {
  it("gives a choose-a-subfolder notice when only subfolders have a tsconfig.json", async () => {
    const root = project({
      "UI/tsconfig.json": "{}",
      "UI/src/app.ts": "export const app = 1;\n",
      "server/tsconfig.json": "{}",
      "server/index.ts": "export const server = 1;\n",
      "node_modules/some-package/tsconfig.json": "{}",
      "scripts/build.js": "console.log('build');\n",
    });

    const result = await readGalaxy(root);

    expect(result).toEqual({ kind: "choose-subfolder", subfolders: ["server", "UI"] });
  });

  it("reads every TS/JS file with default settings when there is no tsconfig.json anywhere", async () => {
    const root = project({
      "a.ts": "export const a = 1;\n",
      "b.tsx": "export const b = 1;\n",
      "lib/c.js": "export const c = 1;\n",
      "lib/d.jsx": "export const d = 1;\n",
      "lib/e.mjs": "export const e = 1;\n",
      "lib/f.cjs": "module.exports = 1;\n",
      "README.md": "# not code\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.stars.map((s) => s.id).sort()).toEqual(["a.ts", "b.tsx", "lib/c.js", "lib/d.jsx", "lib/e.mjs", "lib/f.cjs"]);
  });

  it("gives an understandable message when the folder has no TS/JS files", async () => {
    const root = project({ "README.md": "# not code\n", "data/info.json": "{}" });

    const result = await readGalaxy(root);

    expect(result).toEqual({
      kind: "no-code",
      message: expect.stringContaining("No TypeScript or JavaScript files"),
    });
  });
});

describe("code reader hidden files", () => {
  const starIds = (galaxy: Galaxy) => galaxy.stars.map((s) => s.id).sort();

  it("never makes stars of files in generated folders or node_modules", async () => {
    const root = project({
      "src/main.ts": "export const start = 1;\n",
      ".next/server/page.js": "module.exports = {};\n",
      "dist/main.js": "export const start = 1;\n",
      "out/index.js": "export {};\n",
      "node_modules/left-pad/index.js": "module.exports = () => {};\n",
      "packages/app/dist/bundle.js": "export {};\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(starIds(galaxy)).toEqual(["src/main.ts"]);
  });

  it("never makes stars of files matched by .gitignore", async () => {
    const root = project({
      ".gitignore": "# build output\ngenerated/\n*.local.ts\n!keep.local.ts\n",
      "src/main.ts": "export const start = 1;\n",
      "src/secrets.local.ts": "export const key = 1;\n",
      "src/keep.local.ts": "export const keep = 1;\n",
      "generated/api.ts": "export const api = 1;\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(starIds(galaxy)).toEqual(["src/keep.local.ts", "src/main.ts"]);
  });

  it("never makes stars of files matched by .galaxignore, using gitignore syntax", async () => {
    const root = project({
      ".galaxignore": "**/*.test.*\nscripts/\n",
      "src/main.ts": "export const start = 1;\n",
      "src/main.test.ts": 'import { start } from "./main";\nconsole.log(start);\n',
      "src/deep/util.test.tsx": "export {};\n",
      "scripts/release.mjs": "export {};\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(starIds(galaxy)).toEqual(["src/main.ts"]);
  });

  it("makes no connection for imports into a hidden file", async () => {
    const root = project({
      ".gitignore": "src/generated/\n",
      ".galaxignore": "src/legacy.ts\n",
      "src/main.ts": 'import { api } from "./generated/api";\nimport { old } from "./legacy";\nimport { add } from "./math";\nconsole.log(api, old, add);\n',
      "src/generated/api.ts": "export const api = 1;\n",
      "src/legacy.ts": "export const old = 1;\n",
      "src/math.ts": "export const add = 1;\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.connections.map((c) => `${c.from} -> ${c.to}`)).toEqual(["src/main.ts -> src/math.ts"]);
  });
});
