import { join } from "node:path";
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

  it("makes connections and neighbour galaxies of string-literal require() and import() calls", async () => {
    const root = project({
      "src/main.cjs": [
        'const { add, PI } = require("./math.cjs");',
        'const express = require("express");',
        'const name = "./ignored.cjs";',
        "const other = require(name);",
        'async function later() { const { greet } = await import("./greet.mjs"); return greet; }',
        'import("./lazy.mjs").then(() => {});',
        "module.exports = { add, PI, express, other, later };",
        "",
      ].join("\n"),
      "src/math.cjs": "function add(a, b) { return a + b; }\nmodule.exports = { add, PI: 3 };\n",
      "src/greet.mjs": "export function greet() { return 'hi'; }\n",
      "src/lazy.mjs": "export const lazy = 1;\n",
      "src/ignored.cjs": "module.exports = {};\n",
    });

    const galaxy = await readGalaxyData(root);

    const connections = galaxy.connections.map((c) => `${c.from} -> ${c.to}: ${c.dataFlow.map((n) => n.split(": ")[0]).join(", ")}`).sort();
    expect(connections).toEqual([
      "src/main.cjs -> pkg:express: express",
      "src/main.cjs -> src/greet.mjs: greet",
      "src/main.cjs -> src/lazy.mjs: ",
      "src/main.cjs -> src/math.cjs: add, PI",
    ]);
    expect(galaxy.stars.some((s) => s.id === "pkg:express" && s.kind === "neighbour-galaxy")).toBe(true);
  });

  it("makes stars and connections of .mts and .cts files, but not of .d.mts and .d.cts declaration files", async () => {
    const root = project({
      "src/main.mts": 'import { add } from "./math.cjs";\nimport { greet } from "./greet.mjs";\nimport type { Shape } from "./shape.d.mts";\nexport const shape: Shape = { add, greet };\n',
      "src/math.cts": "export function add(a: number, b: number) { return a + b; }\n",
      "src/greet.mts": "export function greet() { return 'hi'; }\n",
      "src/shape.d.mts": "export type Shape = { add: unknown; greet: unknown };\n",
      "src/legacy.d.cts": "export type Legacy = string;\n",
      "src/main.test.mts": 'import { add } from "./math.cjs";\nconsole.log(add(1, 2));\n',
      "src/main.spec.cts": 'import { add } from "./math.cjs";\nconsole.log(add(1, 2));\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.stars.map((s) => s.id).sort()).toEqual([
      "src/greet.mts",
      "src/main.mts",
      "src/main.spec.cts",
      "src/main.test.mts",
      "src/math.cts",
    ]);
    expect(galaxy.connections.map((c) => `${c.from} -> ${c.to}`).sort()).toEqual([
      "src/main.mts -> src/greet.mts",
      "src/main.mts -> src/math.cts",
      "src/main.spec.cts -> src/math.cts",
      "src/main.test.mts -> src/math.cts",
    ]);
    const kindOf = (id: string) => galaxy.stars.find((s) => s.id === id)?.kind;
    expect(kindOf("src/main.test.mts")).toBe("test-star");
    expect(kindOf("src/main.spec.cts")).toBe("test-star");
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

    expect(result).toEqual({ kind: "choose-subfolder", subfolders: ["server", "UI"], rootHasCode: true });
  });

  it("says in the notice when the folder has no code of its own outside the subfolders", async () => {
    const root = project({
      "UI/tsconfig.json": "{}",
      "UI/src/app.ts": "export const app = 1;\n",
      "node_modules/some-package/index.js": "module.exports = 1;\n",
      "README.md": "# not code\n",
    });

    const result = await readGalaxy(root);

    expect(result).toEqual({ kind: "choose-subfolder", subfolders: ["UI"], rootHasCode: false });
  });

  it("reads the folder itself as the codebase when the subfolder notice is skipped", async () => {
    const root = project({
      "UI/tsconfig.json": "{}",
      "UI/src/app.ts": "export const app = 1;\n",
      "scripts/build.js": "console.log('build');\n",
    });

    const result = await readGalaxy(root, { skipSubfolderNotice: true });

    if (result.kind !== "galaxy") throw new Error(`Expected galaxy data, got ${JSON.stringify(result)}`);
    expect(result.galaxy.stars.map((s) => s.id).sort()).toEqual(["UI/src/app.ts", "scripts/build.js"]);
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

  it("honours .gitignore files in subfolders, relative to their own folder", async () => {
    const root = project({
      ".gitignore": "*.local.ts\n",
      "src/main.ts": "export const start = 1;\n",
      "src/.gitignore": "generated/\n/only-here.ts\n!keep.local.ts\n",
      "src/generated/api.ts": "export const api = 1;\n",
      "src/only-here.ts": "export const a = 1;\n",
      "src/deep/only-here.ts": "export const b = 1;\n",
      "src/keep.local.ts": "export const keep = 1;\n",
      "src/secrets.local.ts": "export const key = 1;\n",
      "generated/root.ts": "export const root = 1;\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(starIds(galaxy)).toEqual(["generated/root.ts", "src/deep/only-here.ts", "src/keep.local.ts", "src/main.ts"]);
  });

  it("honours .gitignore files between the git repo root and a codebase in a subfolder", async () => {
    const repo = project({
      ".git/HEAD": "ref: refs/heads/main\n",
      ".gitignore": "*.local.ts\n",
      "packages/.gitignore": "/app/legacy/\n",
      "packages/app/src/main.ts": "export const start = 1;\n",
      "packages/app/src/secrets.local.ts": "export const key = 1;\n",
      "packages/app/legacy/old.ts": "export const old = 1;\n",
    });

    const galaxy = await readGalaxyData(join(repo, "packages", "app"));

    expect(starIds(galaxy)).toEqual(["src/main.ts"]);
  });

  it("reads no .gitignore above the codebase folder when there is no git repo", async () => {
    const outer = project({
      ".gitignore": "*.ts\n",
      "app/src/main.ts": "export const start = 1;\n",
    });

    const galaxy = await readGalaxyData(join(outer, "app"));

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

/** Star kinds by id, for the stars that are not ordinary stars. */
function specialKinds(galaxy: Galaxy): Record<string, string> {
  return Object.fromEntries(galaxy.stars.filter((s) => s.kind !== "star").map((s) => [s.id, s.kind]));
}

describe("code reader entry points", () => {
  it("makes Next.js convention files under app/ and middleware entry points, but not layout.ts outside app/", async () => {
    const root = project({
      "app/page.tsx": "export default function Page() { return null; }\n",
      "app/layout.tsx": "export default function Layout() { return null; }\n",
      "app/api/users/route.ts": "export function GET() {}\n",
      "app/(shop)/cart/loading.tsx": "export default function Loading() { return null; }\n",
      "app/error.tsx": "export default function Error() { return null; }\n",
      "app/not-found.tsx": "export default function NotFound() { return null; }\n",
      "src/app/dashboard/page.tsx": "export default function Dashboard() { return null; }\n",
      "middleware.ts": "export function middleware() {}\n",
      "src/theme/layout.ts": "export const layout = 1;\n",
      "app/helpers.ts": "export const helper = 1;\n",
      "next.config.ts": "export default {};\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(specialKinds(galaxy)).toEqual({
      "app/page.tsx": "entry-point",
      "app/layout.tsx": "entry-point",
      "app/api/users/route.ts": "entry-point",
      "app/(shop)/cart/loading.tsx": "entry-point",
      "app/error.tsx": "entry-point",
      "app/not-found.tsx": "entry-point",
      "src/app/dashboard/page.tsx": "entry-point",
      "middleware.ts": "entry-point",
    });
  });

  it("makes the main and bin files in package.json entry points", async () => {
    const root = project({
      "package.json": JSON.stringify({ name: "tool", main: "./lib/index.js", bin: { tool: "bin/cli.mjs", other: "./bin/other.js" } }),
      "lib/index.js": "export const run = 1;\n",
      "bin/cli.mjs": "console.log(1);\n",
      "bin/other.js": "console.log(2);\n",
      "lib/util.js": "export const util = 1;\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(specialKinds(galaxy)).toEqual({
      "lib/index.js": "entry-point",
      "bin/cli.mjs": "entry-point",
      "bin/other.js": "entry-point",
    });
  });

  it("maps main and bin in the build output back to their source stars, using the tsconfig's outDir and rootDir", async () => {
    const root = project({
      "package.json": JSON.stringify({ name: "tool", main: "./build/index.js", bin: { tool: "build/cli/run.mjs" } }),
      "tsconfig.json": JSON.stringify({ compilerOptions: { outDir: "build", rootDir: "source" } }),
      "source/index.ts": "export const run = 1;\n",
      "source/cli/run.ts": "console.log(1);\n",
      "source/util.ts": "export const util = 1;\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(specialKinds(galaxy)).toEqual({ "source/index.ts": "entry-point", "source/cli/run.ts": "entry-point" });
  });

  it("maps main and bin in build output to src/ when there is no outDir, and marks nothing when no source star matches", async () => {
    const root = project({
      "package.json": JSON.stringify({ name: "tool", main: "dist/index.js", bin: { tool: "lib/cli.js", gone: "dist/missing.js" } }),
      "src/index.tsx": "export const run = 1;\n",
      "src/cli.jsx": "console.log(1);\n",
      "src/util.ts": "export const util = 1;\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(specialKinds(galaxy)).toEqual({ "src/index.tsx": "entry-point", "src/cli.jsx": "entry-point" });
  });

  it("accepts bin as a single path", async () => {
    const root = project({
      "package.json": JSON.stringify({ name: "tool", bin: "cli.js" }),
      "cli.js": "console.log(1);\n",
      "util.js": "export const util = 1;\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(specialKinds(galaxy)).toEqual({ "cli.js": "entry-point" });
  });
});

describe("code reader test stars", () => {
  it("makes .test.*, .spec.* and __tests__/ files test stars, also next to Next.js files", async () => {
    const root = project({
      "src/math.ts": "export const add = 1;\n",
      "src/math.test.ts": "export {};\n",
      "src/Button.spec.tsx": "export {};\n",
      "src/__tests__/helpers.js": "export {};\n",
      "app/page.test.tsx": "export {};\n",
      "src/contest.ts": "export const contest = 1;\n",
    });

    const galaxy = await readGalaxyData(root);

    expect(specialKinds(galaxy)).toEqual({
      "src/math.test.ts": "test-star",
      "src/Button.spec.tsx": "test-star",
      "src/__tests__/helpers.js": "test-star",
      "app/page.test.tsx": "test-star",
    });
  });
});

describe("code reader data flow", () => {
  /** The data flow on the connection between two stars. */
  function namesOn(galaxy: Galaxy, from: string, to: string): string[] | undefined {
    return galaxy.connections.find((c) => c.from === from && c.to === to)?.dataFlow;
  }

  it("labels a connection with each imported name and its type, functions as signatures", async () => {
    const root = project({
      "src/auth.ts": [
        "export type AuthSession = { token: string };",
        "export async function login(email: string, password: string): Promise<AuthSession> { return { token: email + password }; }",
        "export const logout = (reason?: string): void => {};",
        "export const retries = 3;",
        "",
      ].join("\n"),
      "src/main.ts": 'import { login, logout, retries } from "./auth";\nconsole.log(login, logout, retries);\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(namesOn(galaxy, "src/main.ts", "src/auth.ts")).toEqual([
      "login: (email: string, password: string) => Promise<AuthSession>",
      "logout: (reason?: string) => void",
      "retries: number",
    ]);
  });

  it("labels imported interfaces and type aliases as type", async () => {
    const root = project({
      "src/types.ts": "export interface User { name: string }\nexport type Id = string | number;\n",
      "src/main.ts": 'import type { User } from "./types";\nimport { type Id } from "./types";\nexport const show = (user: User, id: Id) => user.name + id;\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(namesOn(galaxy, "src/main.ts", "src/types.ts")).toEqual(["User: type", "Id: type"]);
  });

  it("puts default imports on the label too", async () => {
    const root = project({
      "src/Button.tsx": "export default function Button(label: string): string { return label; }\nexport const size = 'large';\n",
      "src/main.ts": 'import Button, { size } from "./Button";\nconsole.log(Button, size);\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(namesOn(galaxy, "src/main.ts", "src/Button.tsx")).toEqual(["Button: (label: string) => string", "size: string"]);
  });

  it("connects an import through a barrel file to the barrel file, not the file behind it", async () => {
    const root = project({
      "src/lib/math.ts": "export function add(a: number, b: number): number { return a + b; }\n",
      "src/lib/index.ts": 'export { add } from "./math";\n',
      "src/main.ts": 'import { add } from "./lib";\nconsole.log(add(1, 2));\n',
    });

    const galaxy = await readGalaxyData(root);

    const connections = galaxy.connections.map((c) => `${c.from} -> ${c.to}: ${c.dataFlow.join(", ")}`).sort();
    expect(connections).toEqual([
      "src/lib/index.ts -> src/lib/math.ts: add: (a: number, b: number) => number",
      "src/main.ts -> src/lib/index.ts: add: (a: number, b: number) => number",
    ]);
  });

  it("shortens types longer than about 80 characters", async () => {
    const fields = Array.from({ length: 20 }, (_, i) => `field${i}: string`).join("; ");
    const root = project({
      "src/config.ts": `export const config: { ${fields} } = {} as never;\n`,
      "src/main.ts": 'import { config } from "./config";\nconsole.log(config);\n',
    });

    const galaxy = await readGalaxyData(root);

    const [name] = namesOn(galaxy, "src/main.ts", "src/config.ts") ?? [];
    expect(name).toMatch(/^config: \{ field0: string; field1: string;.*…$/);
    expect(name!.length).toBeLessThanOrEqual("config: ".length + 80);
  });
});

describe("code reader neighbour galaxies", () => {
  /** Each neighbour galaxy with what the codebase uses from it: the names on the connections' data flow. */
  const neighbourGalaxies = (galaxy: Galaxy) =>
    galaxy.stars
      .filter((star) => star.kind === "neighbour-galaxy")
      .map((star) => ({
        id: star.id,
        uses: [
          ...new Set(
            galaxy.connections.filter((c) => c.to === star.id).flatMap((c) => c.dataFlow.map((n) => n.split(": ")[0]!)),
          ),
        ].sort(),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

  it("makes one neighbour galaxy per imported package, with the used names on its connections' data flow", async () => {
    const root = project({
      "src/App.tsx": 'import React, { useState } from "react";\nimport { createClient } from "@supabase/supabase-js";\nexport const x = [React, useState, createClient];\n',
      "src/Counter.tsx": 'import { useEffect, useState } from "react";\nimport { thing } from "@supabase/supabase-js/dist/module";\nexport const y = [useEffect, useState, thing];\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(neighbourGalaxies(galaxy)).toEqual([
      { id: "pkg:@supabase/supabase-js", uses: ["createClient", "thing"] },
      { id: "pkg:react", uses: ["React", "useEffect", "useState"] },
    ]);
    const connections = galaxy.connections.map((c) => `${c.from} -> ${c.to}`).sort();
    expect(connections).toEqual([
      "src/App.tsx -> pkg:@supabase/supabase-js",
      "src/App.tsx -> pkg:react",
      "src/Counter.tsx -> pkg:@supabase/supabase-js",
      "src/Counter.tsx -> pkg:react",
    ]);
  });

  it("never makes Node's built-in modules neighbour galaxies", async () => {
    const root = project({
      "src/main.ts":
        'import { readFileSync } from "node:fs";\nimport { join } from "path";\nimport { readFile } from "fs/promises";\nimport { EventEmitter } from "events";\nimport chalk from "chalk";\nexport const x = [readFileSync, join, readFile, EventEmitter, chalk];\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(neighbourGalaxies(galaxy)).toEqual([{ id: "pkg:chalk", uses: ["chalk"] }]);
    expect(galaxy.connections.map((c) => c.to)).toEqual(["pkg:chalk"]);
  });

  it("hides packages matched by .galaxignore", async () => {
    const root = project({
      ".galaxignore": "@types/*\npkg:lodash\n",
      "src/main.ts":
        'import type { Foo } from "@types/foo";\nimport { map } from "lodash";\nimport { z } from "zod";\nexport const x: Foo | undefined = undefined;\nexport const y = [map, z];\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(neighbourGalaxies(galaxy)).toEqual([{ id: "pkg:zod", uses: ["z"] }]);
    expect(galaxy.connections.map((c) => c.to)).toEqual(["pkg:zod"]);
  });

  it("keeps package lines of .galaxignore away from files, and file lines away from packages", async () => {
    const root = project({
      ".galaxignore": "pkg:zod\n@types/*\nlodash\n",
      "src/main.ts":
        'import { z } from "zod";\nimport { map } from "lodash";\nimport { a } from "./zod";\nimport { b } from "./@types/x";\nexport const x = [z, map, a, b];\n',
      "src/zod.ts": "export const a = 1;\n",
      "src/@types/x.ts": "export const b = 2;\n",
      "src/lodash/index.ts": "export const c = 3;\n",
    });

    const galaxy = await readGalaxyData(root);

    // `pkg:zod` and `@types/*` hide packages only; `lodash` is a file line, so it hides the src/lodash/ folder, not the package.
    expect(galaxy.stars.filter((s) => s.kind !== "neighbour-galaxy").map((s) => s.id).sort()).toEqual([
      "src/@types/x.ts",
      "src/main.ts",
      "src/zod.ts",
    ]);
    expect(neighbourGalaxies(galaxy).map((g) => g.id)).toEqual(["pkg:lodash"]);
  });
});

describe("code reader import lines", () => {
  /** The import lines on the connection between two stars. */
  function importLinesOn(galaxy: Galaxy, from: string, to: string) {
    return galaxy.connections.find((c) => c.from === from && c.to === to)?.importLines;
  }

  it("gives a single-line import one range in the importing file", async () => {
    const root = project({
      "src/math.ts": "export const one = 1;\n",
      "src/main.ts": 'console.log("start");\nimport { one } from "./math";\nconsole.log(one);\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(importLinesOn(galaxy, "src/main.ts", "src/math.ts")).toEqual([{ start: 2, end: 2 }]);
  });

  it("gives a multi-line import one range over all its lines", async () => {
    const root = project({
      "src/math.ts": "export const one = 1;\nexport const two = 2;\n",
      "src/main.ts": 'import {\n  one,\n  two,\n} from "./math";\nconsole.log(one, two);\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(importLinesOn(galaxy, "src/main.ts", "src/math.ts")).toEqual([{ start: 1, end: 4 }]);
  });

  it("gives export … from declarations, require() and import() calls their own lines", async () => {
    const root = project({
      "src/math.ts": "export const one = 1;\n",
      "src/barrel.ts": '// re-exports\nexport { one } from "./math";\n',
      "src/old.cjs": "\n\nconst { one } = require(\"./math\");\nmodule.exports = { one };\n",
      "src/lazy.ts": 'export async function later() {\n  return import(\n    "./math"\n  );\n}\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(importLinesOn(galaxy, "src/barrel.ts", "src/math.ts")).toEqual([{ start: 2, end: 2 }]);
    expect(importLinesOn(galaxy, "src/old.cjs", "src/math.ts")).toEqual([{ start: 3, end: 3 }]);
    expect(importLinesOn(galaxy, "src/lazy.ts", "src/math.ts")).toEqual([{ start: 2, end: 4 }]);
  });

  it("gives a file that imports the same file twice two ranges, side-effect imports included", async () => {
    const root = project({
      "src/math.ts": "export const one = 1;\n",
      "src/main.ts": 'import "./math";\nconsole.log("between");\nimport { one } from "./math";\nconsole.log(one);\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(importLinesOn(galaxy, "src/main.ts", "src/math.ts")).toEqual([
      { start: 1, end: 1 },
      { start: 3, end: 3 },
    ]);
  });

  it("gives a connection to a neighbour galaxy import lines but no used export lines", async () => {
    const root = project({
      "src/main.ts": 'console.log("start");\nimport { useState } from "react";\nconsole.log(useState);\n',
    });

    const galaxy = await readGalaxyData(root);

    const connection = galaxy.connections.find((c) => c.from === "src/main.ts" && c.to === "pkg:react");
    expect(connection?.importLines).toEqual([{ start: 2, end: 2 }]);
    expect(connection?.usedExportLines).toEqual([]);
  });
});

describe("code reader used export lines", () => {
  /** The used export lines on the connection between two stars. */
  function usedExportLinesOn(galaxy: Galaxy, from: string, to: string) {
    return galaxy.connections.find((c) => c.from === from && c.to === to)?.usedExportLines;
  }

  /** A file with one export of each kind, and the lines each one covers. */
  const things = [
    "export function add(a: number, b: number): number {", // 1
    "  return a + b;",
    "}",
    "export class Counter {", // 4
    "  count = 0;",
    "}",
    "export interface User {", // 7
    "  name: string;",
    "}",
    "export type Id = string;", // 10
    "export const limits = {", // 11
    "  max: 10,",
    "};",
    "export default function main() {}", // 14
    "",
  ].join("\n");
  const lines = {
    add: { start: 1, end: 3 },
    Counter: { start: 4, end: 6 },
    User: { start: 7, end: 9 },
    Id: { start: 10, end: 10 },
    limits: { start: 11, end: 13 },
    main: { start: 14, end: 14 },
  };

  it("points named imports at the whole exported function, class, interface, type alias and const statement", async () => {
    const root = project({
      "src/things.ts": things,
      "src/main.ts": 'import { add, Counter, type User, type Id, limits as caps } from "./things";\nexport const all = (u: User, i: Id) => [add, Counter, caps, u, i];\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(usedExportLinesOn(galaxy, "src/main.ts", "src/things.ts")).toEqual([lines.add, lines.Counter, lines.User, lines.Id, lines.limits]);
  });

  it("points a default import at the default export", async () => {
    const root = project({
      "src/things.ts": things,
      "src/main.ts": 'import start from "./things";\nstart();\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(usedExportLinesOn(galaxy, "src/main.ts", "src/things.ts")).toEqual([lines.main]);
  });

  it("points a namespace import and a whole-module require() at all exports", async () => {
    const root = project({
      "src/things.ts": things,
      "src/main.ts": 'import * as everything from "./things";\nconsole.log(everything);\n',
      "src/old.cjs": 'const everything = require("./things");\nmodule.exports = everything;\n',
    });

    const galaxy = await readGalaxyData(root);

    const all = [lines.add, lines.Counter, lines.User, lines.Id, lines.limits, lines.main];
    expect(usedExportLinesOn(galaxy, "src/main.ts", "src/things.ts")).toEqual(all);
    expect(usedExportLinesOn(galaxy, "src/old.cjs", "src/things.ts")).toEqual(all);
  });

  it("points an import through a barrel file at the barrel's re-export lines", async () => {
    const root = project({
      "src/lib/math.ts": "export function add(a: number, b: number): number { return a + b; }\nexport const PI = 3;\n",
      "src/lib/index.ts": '// the lib\nexport { add } from "./math";\nexport { PI } from "./math";\n',
      "src/main.ts": 'import { add } from "./lib";\nconsole.log(add(1, 2));\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(usedExportLinesOn(galaxy, "src/main.ts", "src/lib/index.ts")).toEqual([{ start: 2, end: 2 }]);
  });

  it("uses no exports for a side-effect import", async () => {
    const root = project({
      "src/things.ts": things,
      "src/main.ts": 'import "./things";\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(usedExportLinesOn(galaxy, "src/main.ts", "src/things.ts")).toEqual([]);
  });
});

describe("code reader stars", () => {
  it("gives stars and neighbour galaxies no planets: planets are connected files, worked out by the view", async () => {
    const root = project({
      "src/things.tsx": 'import { useState } from "react";\nexport function Header() { return useState; }\nexport type Id = string;\n',
      "src/main.ts": 'import { Header } from "./things";\nconsole.log(Header);\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.stars.map((star) => star.id).sort()).toEqual(["pkg:react", "src/main.ts", "src/things.tsx"]);
    for (const star of galaxy.stars) expect(star).not.toHaveProperty("planets");
  });
});

describe("code reader also uses", () => {
  it("lists imported CSS, images, fonts and JSON under also uses, never as stars or connections", async () => {
    const root = project({
      "src/App.tsx": [
        'import "./globals.css";',
        'import logo from "./assets/logo.svg";',
        'import font from "./fonts/inter.woff2";',
        'import config from "../config.json";',
        'import { helper } from "./helper";',
        "export const x = [logo, font, config, helper];",
        "",
      ].join("\n"),
      "src/helper.ts": "export const helper = 1;\n",
      "src/globals.css": "body {}\n",
      "src/assets/logo.svg": "<svg/>\n",
      "config.json": "{}\n",
    });

    const galaxy = await readGalaxyData(root);

    const app = galaxy.stars.find((star) => star.id === "src/App.tsx")!;
    expect(app.alsoUses).toEqual(["src/globals.css", "src/assets/logo.svg", "src/fonts/inter.woff2", "config.json"]);
    expect(galaxy.stars.map((star) => star.id).sort()).toEqual(["src/App.tsx", "src/helper.ts"]);
    expect(galaxy.connections.map((c) => `${c.from} -> ${c.to}`)).toEqual(["src/App.tsx -> src/helper.ts"]);
  });
});

describe("code reader behaviours", () => {
  it("makes one behaviour per app function that tests call, described by those tests' names", async () => {
    const root = project({
      "src/notes.ts": [
        "export function saveNote(text: string) { return text; }",
        "export const loadNotes = () => [];",
        "",
      ].join("\n"),
      "src/notes.test.ts": [
        'import { describe, expect, it, test } from "vitest";',
        'import { loadNotes, saveNote } from "./notes";',
        'describe("notes", () => {',
        '  it("saves a note", () => {',
        '    saveNote("hi");',
        "  });",
        '  it("saves two notes", () => {',
        '    saveNote("a");',
        '    saveNote("b");',
        "    expect(loadNotes()).toEqual([]);",
        "  });",
        "});",
        'test("loads no notes at first", () => {',
        "  expect(loadNotes()).toEqual([]);",
        "});",
        "",
      ].join("\n"),
    });

    const galaxy = await readGalaxyData(root);

    expect(byName(galaxy.behaviours)).toEqual([
      { name: "loadNotes", star: "src/notes.ts", tests: ["saves two notes", "loads no notes at first"], journey: [] },
      { name: "saveNote", star: "src/notes.ts", tests: ["saves a note", "saves two notes"], journey: [] },
    ]);
  });

  it("lists only the app's own functions: never test helpers, mocks, test data or package functions", async () => {
    const root = project({
      "src/notes.ts": "export function saveNote(text: string) { return text; }\nexport class Store { save() { return 1; } }\n",
      "src/index.ts": 'export { saveNote } from "./notes";\n',
      "test/helpers.ts": "export function makeNote() { return 'note'; }\n",
      "test/__mocks__/clock.ts": "export function fakeNow() { return 0; }\n",
      "src/notes.fixture.ts": "export const sampleNotes = () => ['a'];\n",
      "src/notes.test.ts": [
        'import { expect, it, vi } from "vitest";',
        'import { z } from "zod";',
        'import * as app from "./index";',
        'import { Store } from "./notes";',
        'import { makeNote } from "../test/helpers";',
        'import { fakeNow } from "../test/__mocks__/clock";',
        'import { sampleNotes } from "./notes.fixture";',
        "function localHelper() { return 1; }",
        'it("saves a made note", () => {',
        "  const spy = vi.fn();",
        "  app.saveNote(makeNote() + fakeNow() + localHelper() + sampleNotes() + z.string());",
        "  new Store().save();",
        "  expect(spy).not.toHaveBeenCalled();",
        "});",
        "",
      ].join("\n"),
    });

    const galaxy = await readGalaxyData(root);

    expect(byName(galaxy.behaviours)).toEqual([
      { name: "saveNote", star: "src/notes.ts", tests: ["saves a made note"], journey: [] },
      { name: "Store.save", star: "src/notes.ts", tests: ["saves a made note"], journey: [] },
    ]);
  });

  it("makes one behaviour per entry point when the codebase has no tests, following the code that runs when it loads", async () => {
    const root = project({
      "package.json": JSON.stringify({ name: "tool", bin: { tool: "src/cli.ts" } }),
      "src/cli.ts": [
        'import { saveNote } from "./notes";',
        'import { log } from "./log";',
        "function run(text: string) {",
        "  saveNote(text);",
        "}",
        'run("hi");',
        'log("done");',
        "",
      ].join("\n"),
      "src/notes.ts": 'import { log } from "./log";\nexport function saveNote(text: string) { log(text); }\n',
      "src/log.ts": "export function log(text: string) { console.log(text); }\n",
    });

    const galaxy = withoutReturns(await readGalaxyData(root));

    expect(galaxy.behaviours).toMatchObject([
      {
        name: "src/cli.ts",
        star: "src/cli.ts",
        tests: [],
        foldedCalls: ["run"],
        journey: [
          { from: "src/cli.ts", to: "src/notes.ts", function: "saveNote", line: 4 },
          { from: "src/notes.ts", to: "src/log.ts", function: "log", line: 2 },
          { from: "src/cli.ts", to: "src/log.ts", function: "log", line: 7 },
        ],
      },
    ]);
  });

  it("follows the functions an entry point exports when nothing runs as it loads, as for a framework page", async () => {
    const root = project({
      "app/notes/route.ts": [
        'import { loadNotes, saveNote } from "../../src/notes";',
        "export function GET() { return loadNotes(); }",
        'export const POST = () => saveNote("hi");',
        "",
      ].join("\n"),
      "app/page.tsx": "export default function Page() { return null; }\n",
      "src/notes.ts": "export function saveNote(text: string) { return text; }\nexport function loadNotes() { return []; }\n",
    });

    const galaxy = withoutReturns(await readGalaxyData(root));

    expect(galaxy.behaviours).toMatchObject([
      {
        name: "app/notes/route.ts",
        star: "app/notes/route.ts",
        tests: [],
        journey: [
          { from: "app/notes/route.ts", to: "src/notes.ts", function: "loadNotes", line: 2 },
          { from: "app/notes/route.ts", to: "src/notes.ts", function: "saveNote", line: 3 },
        ],
      },
      { name: "app/page.tsx", star: "app/page.tsx", tests: [], journey: [] },
    ]);
  });

  it("lets the tests decide the behaviours when there are tests, even with entry points", async () => {
    const root = project({
      "package.json": JSON.stringify({ name: "tool", main: "src/main.ts" }),
      "src/main.ts": 'import { saveNote } from "./notes";\nsaveNote("hi");\n',
      "src/notes.ts": "export function saveNote(text: string) { return text; }\n",
      "src/notes.test.ts": 'import { it } from "vitest";\nimport { saveNote } from "./notes";\nit("saves a note", () => saveNote("hi"));\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.behaviours).toEqual([{ name: "saveNote", star: "src/notes.ts", tests: ["saves a note"], journey: [] }]);
  });

  it("finds no behaviours in a codebase without tests or entry points", async () => {
    const root = project({
      "src/notes.ts": "export function saveNote(text: string) { return text; }\n",
      "src/main.ts": 'import { saveNote } from "./notes";\nsaveNote("hi");\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.behaviours).toEqual([]);
  });

  it("finds no behaviours in skipped or to-do tests", async () => {
    const root = project({
      "src/notes.ts": "export function saveNote(text: string) { return text; }\nexport function loadNotes() { return []; }\n",
      "src/notes.test.ts": [
        'import { describe, it, test } from "vitest";',
        'import { loadNotes, saveNote } from "./notes";',
        'it.skip("saves a note later", () => saveNote("a"));',
        'test.skip("saves another note later", () => saveNote("b"));',
        'it.todo("saves a note some day", () => saveNote("c"));',
        'test.todo("saves a note one day", () => saveNote("d"));',
        'describe.skip("skipped notes", () => {',
        '  it("saves a skipped note", () => saveNote("e"));',
        "});",
        'it.only("loads notes", () => loadNotes());',
        "",
      ].join("\n"),
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.behaviours).toEqual([{ name: "loadNotes", star: "src/notes.ts", tests: ["loads notes"], journey: [] }]);
  });

  it("finds app functions a test reaches through helpers declared in the test file", async () => {
    const root = project({
      "src/notes.ts": "export function saveNote(text: string) { return text; }\n",
      "src/notes.test.ts": [
        'import { it } from "vitest";',
        'import { saveNote } from "./notes";',
        "function saveTwice(text: string) { return saveAgain(text) + saveNote(text); }",
        "const saveAgain = (text: string): string => saveTwice(text) + saveNote(text);",
        'it("saves a note through a helper", () => {',
        '  saveTwice("hi");',
        "});",
        "",
      ].join("\n"),
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.behaviours).toEqual([
      { name: "saveNote", star: "src/notes.ts", tests: ["saves a note through a helper"], journey: [] },
    ]);
  });
});

const journeyOf = (galaxy: Galaxy, name: string) => galaxy.behaviours.find((behaviour) => behaviour.name === name)?.journey;

describe("code reader journeys", () => {
  it("follows a behaviour's calls through the real code, one step per hop to another star, in the order the calls are written", async () => {
    const root = project({
      "src/app.ts": [
        'import { parse } from "./parse";',
        'import { save } from "./store";',
        'import { log } from "./log";',
        "export function handle(text: string) {",
        "  const note = clean(text);",
        "  save(note);",
        "  log(note);",
        "}",
        "function clean(text: string) { return parse(text); }",
        "",
      ].join("\n"),
      "src/parse.ts": "export function parse(text: string) { return text.trim(); }\n",
      "src/store.ts": [
        'import { log } from "./log";',
        "export function save(note: string) {",
        "  write(note);",
        "  log(note);",
        "}",
        "const write = (note: string) => note;",
        "",
      ].join("\n"),
      "src/log.ts": "export function log(note: string) { console.log(note); }\n",
      "src/app.test.ts": 'import { it } from "vitest";\nimport { handle } from "./app";\nit("handles a note", () => handle("hi"));\n',
    });

    const galaxy = withoutReturns(await readGalaxyData(root));

    expect(galaxy.behaviours.find((behaviour) => behaviour.name === "handle")?.journey).toMatchObject([
      { from: "src/app.ts", to: "src/parse.ts", function: "parse", line: 9 },
      { from: "src/app.ts", to: "src/store.ts", function: "save", line: 6, foldedCalls: ["write"] },
      { from: "src/store.ts", to: "src/log.ts", function: "log", line: 4 },
      { from: "src/app.ts", to: "src/log.ts", function: "log", line: 7 },
    ]);
  });

  it("goes back to the calling star once a followed call finishes, as a return step, but never back from a package or a stop", async () => {
    const root = project({
      "src/app.ts": [
        'import { save } from "./store";',
        'import { log } from "./log";',
        'import { format } from "date-fns";',
        "export function handle(note: string, done: () => void) {",
        "  if (note) save(note);",
        "  format(new Date(), note);",
        "  done();",
        "  log(note);",
        "}",
        "",
      ].join("\n"),
      "src/store.ts": 'import { log } from "./log";\nexport function save(note: string): number {\n  log(note);\n  return 1;\n}\n',
      "src/log.ts": "export function log(note: string) { console.log(note); }\n",
      "src/app.test.ts": 'import { it } from "vitest";\nimport { handle } from "./app";\nit("handles a note", () => handle("hi", () => {}));\n',
    });

    const galaxy = await readGalaxyData(root);

    const ifBranch = { star: "src/app.ts", line: 5, path: 0, condition: "note" };
    expect(journeyOf(galaxy, "handle")?.map((step) => ({ ...step, data: undefined, trailLost: undefined }))).toEqual([
      { from: "src/app.ts", to: "src/store.ts", function: "save", line: 5, branch: ifBranch },
      { from: "src/store.ts", to: "src/log.ts", function: "log", line: 3, branch: ifBranch },
      { from: "src/log.ts", to: "src/store.ts", function: "log", line: 3, branch: ifBranch, returns: true },
      { from: "src/store.ts", to: "src/app.ts", function: "save", line: 5, branch: ifBranch, returns: true },
      { from: "src/app.ts", to: "pkg:date-fns", function: "format", line: 6 },
      { from: "src/app.ts", to: "src/app.ts", function: "done", line: 7 },
      { from: "src/app.ts", to: "src/log.ts", function: "log", line: 8 },
      { from: "src/log.ts", to: "src/app.ts", function: "log", line: 8, returns: true },
    ]);
    expect(journeyOf(galaxy, "handle")?.[3]?.data, "a return carries the data of its call").toEqual({ in: ["note: string"], out: "number" });
  });

  it("keeps the calls folded inside each star's visit, in run order, on the step that arrives there", async () => {
    const root = project({
      "src/app.ts": [
        'import { save } from "./store";',
        "export function handle(text: string) {",
        "  const note = clean(text);",
        "  save(note);",
        "  return stamp(note);",
        "}",
        "function clean(text: string) { return trim(text); }",
        "const trim = (text: string) => text.trim();",
        "function stamp(note: string) { return note; }",
        "",
      ].join("\n"),
      "src/store.ts": [
        "export function save(note: string) {",
        "  check(note);",
        "  write(note);",
        "}",
        "function check(note: string) { return note.length > 0; }",
        "const write = (note: string) => check(note);",
        "",
      ].join("\n"),
      "src/app.test.ts": 'import { it } from "vitest";\nimport { handle } from "./app";\nit("handles a note", () => handle("hi"));\n',
    });

    const galaxy = withoutReturns(await readGalaxyData(root));

    expect(galaxy.behaviours).toEqual([
      {
        name: "handle",
        star: "src/app.ts",
        tests: ["handles a note"],
        foldedCalls: ["clean", "trim", "stamp"],
        journey: [{ from: "src/app.ts", to: "src/store.ts", function: "save", line: 4, data: { in: ["note: string"], out: "void" }, foldedCalls: ["check", "write", "check"] }],
      },
    ]);
  });

  it("ranks behaviours by their number of calls into another star, largest first, never counting returns or stops", async () => {
    const root = project({
      "src/a.ts": [
        'import { b } from "./b";',
        'import { c } from "./c";',
        "export function small(done: () => void, pick: Record<string, () => void>) {",
        "  c();",
        "  done();",
        '  pick["x"]!();',
        "  done();",
        "}",
        "export function large() { return b(); }",
        "",
      ].join("\n"),
      "src/b.ts": 'import { c } from "./c";\nexport function b() { return c(); }\n',
      "src/c.ts": "export function c() { return 3; }\n",
      "src/a.test.ts": 'import { it } from "vitest";\nimport { large, small } from "./a";\nit("is small", () => small(() => {}, {}));\nit("is large", () => large());\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.behaviours.map((behaviour) => `${behaviour.name} ${behaviour.journey.length}`)).toEqual(["large 4", "small 5"]);
  });

  it("never follows calls into test code, mocks or test data, and stops at calls going round in a circle", async () => {
    const root = project({
      "src/ping.ts": [
        'import { pong } from "./pong";',
        'import { sampleNote } from "./notes.fixture";',
        'import { fakeNow } from "../test/__mocks__/clock";',
        "export function ping(times: number): number {",
        "  sampleNote();",
        "  fakeNow();",
        "  return times > 0 ? pong(times - 1) : 0;",
        "}",
        "",
      ].join("\n"),
      "src/pong.ts": 'import { ping } from "./ping";\nexport function pong(times: number): number { return ping(times); }\n',
      "src/notes.fixture.ts": 'import { pong } from "./pong";\nexport const sampleNote = () => pong(1);\n',
      "test/__mocks__/clock.ts": 'import { pong } from "../../src/pong";\nexport function fakeNow() { return pong(0); }\n',
      "src/ping.test.ts": 'import { it } from "vitest";\nimport { ping } from "./ping";\nit("plays ping pong", () => ping(2));\n',
    });

    const galaxy = withoutReturns(await readGalaxyData(root));

    expect(galaxy.behaviours).toMatchObject([
      {
        name: "ping",
        star: "src/ping.ts",
        tests: ["plays ping pong"],
        journey: [
          { from: "src/ping.ts", to: "src/pong.ts", function: "pong", line: 7 },
          { from: "src/pong.ts", to: "src/ping.ts", function: "ping", line: 2 },
        ],
      },
    ]);
  });

  it("gives each step the data going in and coming back, read from the types, and none for an untyped function", async () => {
    const root = project({
      "src/app.ts": [
        'import { readNotes } from "./notes";',
        'import { shout } from "./shout.js";',
        'import { tidy } from "./tidy.js";',
        "export async function handle(path: string, limit?: number) {",
        "  const notes = await readNotes(path, limit);",
        "  const loud = shout(notes[0]!.text);",
        "  return tidy(loud);",
        "}",
        "",
      ].join("\n"),
      "src/notes.ts": [
        "export type Note = { text: string };",
        "export async function readNotes(path: string, limit?: number): Promise<Note[]> { return [{ text: path }].slice(0, limit); }",
        "",
      ].join("\n"),
      "src/shout.js": "/** @param {string} text @returns {string} */\nexport function shout(text) { return text.toUpperCase(); }\n",
      "src/tidy.js": "export function tidy(text) { return text.trim(); }\n",
      "src/app.test.ts": 'import { it } from "vitest";\nimport { handle } from "./app";\nit("handles notes", () => handle("notes.json"));\n',
    });

    const galaxy = withoutReturns(await readGalaxyData(root));

    expect(galaxy.behaviours.find((behaviour) => behaviour.name === "handle")?.journey).toEqual([
      { from: "src/app.ts", to: "src/notes.ts", function: "readNotes", line: 5, data: { in: ["path: string", "limit?: number"], out: "Promise<Note[]>" } },
      { from: "src/app.ts", to: "src/shout.js", function: "shout", line: 6, data: { in: ["text: string"], out: "string" } },
      { from: "src/app.ts", to: "src/tidy.js", function: "tidy", line: 7 },
    ]);
  });

  it("shows a call inside a loop once, marked as repeated", async () => {
    const root = project({
      "src/app.ts": [
        'import { save, load, list } from "./store";',
        "export function handle(notes: string[]) {",
        "  for (let i = 0; i < notes.length; i++) save(notes[i]);",
        "  let left = 3;",
        "  while (left-- > 0) { save(notes[left]); }",
        "  do { load(); } while (left++ < 2);",
        "  for (const note of list()) save(note);",
        "  for (const key in notes) load();",
        "  notes.map((note) => save(note));",
        "  notes.forEach(function (note) { save(note); });",
        "  load();",
        "}",
        "",
      ].join("\n"),
      "src/store.ts": [
        "export function save(note: string) { return note; }",
        "export function load() { return 1; }",
        "export function list() { return []; }",
        "",
      ].join("\n"),
      "src/app.test.ts": 'import { it } from "vitest";\nimport { handle } from "./app";\nit("handles notes", () => handle([]));\n',
    });

    const galaxy = withoutReturns(await readGalaxyData(root));

    expect(galaxy.behaviours.find((behaviour) => behaviour.name === "handle")?.journey?.map((step) => ({ ...step, data: undefined }))).toEqual([
      { from: "src/app.ts", to: "src/store.ts", function: "save", line: 3, repeated: true },
      { from: "src/app.ts", to: "src/store.ts", function: "save", line: 5, repeated: true },
      { from: "src/app.ts", to: "src/store.ts", function: "load", line: 6, repeated: true },
      { from: "src/app.ts", to: "src/store.ts", function: "list", line: 7 },
      { from: "src/app.ts", to: "src/store.ts", function: "save", line: 7, repeated: true },
      { from: "src/app.ts", to: "src/store.ts", function: "load", line: 8, repeated: true },
      { from: "src/app.ts", to: "src/store.ts", function: "save", line: 9, repeated: true },
      { from: "src/app.ts", to: "src/store.ts", function: "save", line: 10, repeated: true },
      { from: "src/app.ts", to: "src/store.ts", function: "load", line: 11 },
    ]);
  });

  it("never lets a journey grow past 1000 steps, returns included", async () => {
    const root = project({
      "src/app.ts": [
        'import { save } from "./store";',
        'import { write } from "./disk";',
        "export function handle() {",
        "  write();",
        ...Array.from({ length: 300 }, () => "  save();"),
        "}",
        "",
      ].join("\n"),
      "src/store.ts": 'import { write } from "./disk";\nexport function save() { write(); }\n',
      "src/disk.ts": "export function write() { return 1; }\n",
      "src/app.test.ts": 'import { it } from "vitest";\nimport { handle } from "./app";\nit("handles", () => handle());\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(journeyOf(galaxy, "handle")!.length).toBeLessThanOrEqual(1000);
  });

  it("keeps the work bounded when one star's own functions call each other many times over", async () => {
    const helpers = Array.from({ length: 13 }, (_, depth) =>
      depth === 12 ? `function helper12() { return 1; }` : `function helper${depth}() { helper${depth + 1}(); helper${depth + 1}(); }`,
    );
    const root = project({
      "src/app.ts": ["export function handle() { helper0(); }", ...helpers, ""].join("\n"),
      "src/app.test.ts": 'import { it } from "vitest";\nimport { handle } from "./app";\nit("handles", () => handle());\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(galaxy.behaviours[0]!.foldedCalls!.length).toBeLessThanOrEqual(1000);
  });

  it("marks the return from a repeated call as repeated too", async () => {
    const root = project({
      "src/app.ts": 'import { save } from "./store";\nexport function handle(notes: string[]) {\n  notes.forEach((note) => save(note));\n}\n',
      "src/store.ts": "export function save(note: string) { return note; }\n",
      "src/app.test.ts": 'import { it } from "vitest";\nimport { handle } from "./app";\nit("handles notes", () => handle([]));\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(journeyOf(galaxy, "handle")?.map(({ function: name, returns, repeated }) => ({ name, returns, repeated }))).toEqual([
      { name: "save", returns: undefined, repeated: true },
      { name: "save", returns: true, repeated: true },
    ]);
  });

  it("keeps the calls on every path of a branch, each marked with its branch, its path and the condition of that path", async () => {
    const root = project({
      "src/route.ts": [
        'import { create, remove, show } from "./notes";',
        'import { warn } from "./log";',
        'import { send } from "./send";',
        "export function route(action: string, id: number) {",
        '  if (action === "new") {',
        "    create();",
        "  } else {",
        "    warn(action);",
        "  }",
        "  switch (action) {",
        '    case "delete":',
        "      remove(id);",
        "      break;",
        "    default:",
        "      show(id);",
        "  }",
        "  return id > 0 ? send(id) : warn(action);",
        "}",
        "",
      ].join("\n"),
      "src/notes.ts": [
        'import { save } from "./store";',
        "export function create() { save(); }",
        "export function remove(id: number) { return id; }",
        "export function show(id: number) { return id; }",
        "",
      ].join("\n"),
      "src/store.ts": "export function save() { return 1; }\n",
      "src/log.ts": "export function warn(text: string) { return text; }\n",
      "src/send.ts": "export function send(id: number) { return id; }\n",
      "src/route.test.ts": 'import { it } from "vitest";\nimport { route } from "./route";\nit("routes an action", () => route("new", 1));\n',
    });

    const galaxy = withoutReturns(await readGalaxyData(root));

    const ifBranch = { star: "src/route.ts", line: 5 };
    const switchBranch = { star: "src/route.ts", line: 10 };
    const conditionalBranch = { star: "src/route.ts", line: 17 };
    expect(galaxy.behaviours.find((behaviour) => behaviour.name === "route")?.journey).toMatchObject([
      { from: "src/route.ts", to: "src/notes.ts", function: "create", line: 6, branch: { ...ifBranch, path: 0, condition: 'action === "new"' } },
      { from: "src/notes.ts", to: "src/store.ts", function: "save", line: 2, branch: { ...ifBranch, path: 0, condition: 'action === "new"' } },
      { from: "src/route.ts", to: "src/log.ts", function: "warn", line: 8, branch: { ...ifBranch, path: 1, condition: "else" } },
      { from: "src/route.ts", to: "src/notes.ts", function: "remove", line: 12, branch: { ...switchBranch, path: 0, condition: 'action === "delete"' } },
      { from: "src/route.ts", to: "src/notes.ts", function: "show", line: 15, branch: { ...switchBranch, path: 1, condition: "default" } },
      { from: "src/route.ts", to: "src/send.ts", function: "send", line: 17, branch: { ...conditionalBranch, path: 0, condition: "id > 0" } },
      { from: "src/route.ts", to: "src/log.ts", function: "warn", line: 17, branch: { ...conditionalBranch, path: 1, condition: "else" } },
    ]);
  });

  it("makes an else-if chain one branch, with one path per arm", async () => {
    const root = project({
      "src/route.ts": [
        'import { create, remove, show } from "./notes";',
        "export function route(action: string) {",
        '  if (action === "new") create();',
        '  else if (action === "delete") remove();',
        "  else show();",
        "}",
        "",
      ].join("\n"),
      "src/notes.ts": "export function create() { return 1; }\nexport function remove() { return 2; }\nexport function show() { return 3; }\n",
      "src/route.test.ts": 'import { it } from "vitest";\nimport { route } from "./route";\nit("routes an action", () => route("new"));\n',
    });

    const galaxy = withoutReturns(await readGalaxyData(root));

    const chain = { star: "src/route.ts", line: 3 };
    expect(journeyOf(galaxy, "route")?.map((step) => step.branch)).toEqual([
      { ...chain, path: 0, condition: 'action === "new"' },
      { ...chain, path: 1, condition: 'action === "delete"' },
      { ...chain, path: 2, condition: "else" },
    ]);
  });
});

describe("code reader trail lost", () => {
  it("ends a call into a package with a final step to that package's neighbour galaxy, never following it further", async () => {
    const root = project({
      "src/notes.ts": [
        'import { format } from "date-fns";',
        'import * as lodash from "lodash";',
        'import { log } from "./log";',
        "export function stamp(note: string) {",
        "  const day = format(new Date(), \"d\");",
        "  log(day);",
        "  return lodash.trim(note);",
        "}",
        "",
      ].join("\n"),
      "src/log.ts": "export function log(text: string) { console.log(text); }\n",
      "src/notes.test.ts": 'import { it } from "vitest";\nimport { stamp } from "./notes";\nit("stamps a note", () => stamp("hi"));\n',
    });

    const galaxy = withoutReturns(await readGalaxyData(root));

    expect(journeyOf(galaxy, "stamp")).toEqual([
      { from: "src/notes.ts", to: "pkg:date-fns", function: "format", line: 5 },
      { from: "src/notes.ts", to: "src/log.ts", function: "log", line: 6, data: { in: ["text: string"], out: "void" } },
      { from: "src/notes.ts", to: "pkg:lodash", function: "trim", line: 7 },
    ]);
  });

  it("stops with a plain-language reason wherever a call can't be resolved to one function, instead of guessing", async () => {
    const root = project({
      "src/shapes.ts": [
        "export interface Shape { area(): number }",
        'import { size } from "./size";',
        "export class Square implements Shape { area() { return size(); } }",
        "export class Circle implements Shape { area() { return 3; } }",
        "",
      ].join("\n"),
      "src/size.ts": "export function size() { return 2; }\n",
      "src/save.ts": "export function save(note: string) { return note; }\n",
      "src/handle.ts": [
        'import debounce from "lodash.debounce";',
        'import { save } from "./save";',
        'import type { Shape } from "./shapes";',
        "const handlers: Record<string, (note: string) => string> = { save };",
        "export function handle(kind: string, shape: Shape, done: () => void) {",
        "  debounce(save, 100);",
        "  handlers[kind]!(\"hi\");",
        "  shape.area();",
        "  done();",
        "}",
        "",
      ].join("\n"),
      "src/handle.test.ts": 'import { it } from "vitest";\nimport { handle } from "./handle";\nimport { Square } from "./shapes";\nit("handles", () => handle("save", new Square(), () => {}));\n',
    });

    const galaxy = await readGalaxyData(root);

    const onlyKnownWhenRunning = "which one runs is only known when the code runs.";
    expect(journeyOf(galaxy, "handle")).toEqual([
      { from: "src/handle.ts", to: "pkg:lodash.debounce", function: "debounce", line: 6, trailLost: "save is handed to lodash.debounce, which calls it later." },
      { from: "src/handle.ts", to: "src/handle.ts", function: "handlers[kind]", line: 7, trailLost: `The function is picked from data: ${onlyKnownWhenRunning}` },
      { from: "src/handle.ts", to: "src/handle.ts", function: "Shape.area", line: 8, trailLost: `This method can have several versions: ${onlyKnownWhenRunning}` },
      { from: "src/handle.ts", to: "src/handle.ts", function: "done", line: 9, trailLost: `The function is handed in from elsewhere: ${onlyKnownWhenRunning}` },
    ]);
  });

  it("stops where an app function is handed to the language's own functions, which call it later", async () => {
    const root = project({
      "src/notes.ts": [
        'import { tidy } from "./tidy";',
        "export function handle(notes: string[], later: Promise<string>) {",
        "  notes.map(tidy);",
        "  later.then(tidy);",
        "  setTimeout(tidy, 10);",
        "}",
        "",
      ].join("\n"),
      "src/tidy.ts": "export function tidy(note?: string) { return note; }\n",
      "src/notes.test.ts": 'import { it } from "vitest";\nimport { handle } from "./notes";\nit("handles notes", () => handle([], Promise.resolve("")));\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(journeyOf(galaxy, "handle")).toEqual([
      { from: "src/notes.ts", to: "src/notes.ts", function: "notes.map", line: 3, trailLost: "tidy is handed to notes.map, which calls it later." },
      { from: "src/notes.ts", to: "src/notes.ts", function: "later.then", line: 4, trailLost: "tidy is handed to later.then, which calls it later." },
      { from: "src/notes.ts", to: "src/notes.ts", function: "setTimeout", line: 5, trailLost: "tidy is handed to setTimeout, which calls it later." },
    ]);
  });

  it("stops at a call to a class method that other classes override, instead of guessing which version runs", async () => {
    const root = project({
      "src/shapes.ts": [
        "export abstract class Shape { abstract area(): number; describe() { return 0; } }",
        "export class Square extends Shape { area() { return 4; } describe() { return super.describe(); } }",
        "export class Plain { size() { return 1; } }",
        "",
      ].join("\n"),
      "src/handle.ts": [
        'import { Shape, Plain } from "./shapes";',
        "export function handle(shape: Shape, plain: Plain) {",
        "  shape.area();",
        "  shape.describe();",
        "  plain.size();",
        "}",
        "",
      ].join("\n"),
      "src/handle.test.ts": 'import { it } from "vitest";\nimport { handle } from "./handle";\nimport { Plain, Square } from "./shapes";\nit("handles", () => handle(new Square(), new Plain()));\n',
    });

    const galaxy = withoutReturns(await readGalaxyData(root));

    const severalVersions = "This method can have several versions: which one runs is only known when the code runs.";
    expect(journeyOf(galaxy, "handle")?.map(({ from, to, function: name, line, trailLost }) => ({ from, to, function: name, line, trailLost }))).toEqual([
      { from: "src/handle.ts", to: "src/handle.ts", function: "Shape.area", line: 3, trailLost: severalVersions },
      { from: "src/handle.ts", to: "src/handle.ts", function: "Shape.describe", line: 4, trailLost: severalVersions },
      { from: "src/handle.ts", to: "src/shapes.ts", function: "Plain.size", line: 5, trailLost: undefined },
    ]);
  });

  it("never turns calls into the language's own functions into stops", async () => {
    const root = project({
      "src/notes.ts": 'export function tidy(notes: string[]) {\n  console.log(notes.length);\n  return notes.map((note) => note.trim()).join(",");\n}\n',
      "src/notes.test.ts": 'import { it } from "vitest";\nimport { tidy } from "./notes";\nit("tidies notes", () => tidy([" a "]));\n',
    });

    const galaxy = await readGalaxyData(root);

    expect(journeyOf(galaxy, "tidy")).toEqual([]);
  });
});

function withoutReturns(galaxy: Galaxy): Galaxy {
  return { ...galaxy, behaviours: galaxy.behaviours.map((behaviour) => ({ ...behaviour, journey: behaviour.journey.filter((step) => !step.returns) })) };
}

function byName<T extends { name: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name));
}

describe("code reader progress", () => {
  it("reports how many of the files it has read, ending at all of them", async () => {
    const root = project({
      "src/a.ts": "import { b } from './b';\nexport const a = b;\n",
      "src/b.ts": "export const b = 1;\n",
      "src/c.ts": "export const c = 2;\n",
    });

    const progress: Array<[number, number]> = [];
    await readGalaxy(root, { onProgress: (read, total) => progress.push([read, total]) });

    expect(progress).toEqual([
      [0, 3],
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });
});
