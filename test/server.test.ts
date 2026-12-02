import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Galaxy } from "../src/galaxy.js";
import { startGalaxyServer, type GalaxyServer } from "../src/server.js";
import { createFixtureProject } from "./fixture.js";

const files = {
  "src/main.ts": 'import { add } from "./math";\nconsole.log(add(1, 2));\n',
  "src/math.ts": "export const add = (a: number, b: number) => a + b;\n",
  "src/math.test.ts": 'import { add } from "./math";\nconsole.log(add(2, 2));\n',
  "src/generated/api.ts": "export const secret = 1;\n",
  ".env": "TOKEN=not-for-the-view\n",
  "package.json": '{ "name": "fixture" }\n',
};

const galaxy: Galaxy = {
  codebase: "fixture",
  stars: [
    { id: "src/main.ts", folder: "src", kind: "entry-point", alsoUses: [] },
    { id: "src/math.ts", folder: "src", kind: "star", alsoUses: [] },
    { id: "src/math.test.ts", folder: "src", kind: "test-star", alsoUses: [] },
    { id: "pkg:react", folder: "pkg:react", kind: "neighbour-galaxy", alsoUses: [] },
  ],
  connections: [{ from: "src/main.ts", to: "src/math.ts", dataFlow: ["add: (a: number, b: number) => number"], importLines: [], usedExportLines: [] }],
  behaviours: [],
};

const project = createFixtureProject(files);
let viewDir: string;
let server: GalaxyServer;

beforeAll(async () => {
  viewDir = mkdtempSync(join(tmpdir(), "code-galaxy-view-"));
  writeFileSync(join(viewDir, "index.html"), "<!doctype html><title>Galaxy</title>");
  writeFileSync(join(viewDir, "main.js"), "console.log('view');");
  server = await startGalaxyServer(galaxy, viewDir, { codebaseRoot: project.root });
});

afterAll(async () => {
  await server.close();
  project.cleanup();
  rmSync(viewDir, { recursive: true, force: true });
});

/** Fetches a raw path (sent as is, so encoded and dotted paths reach the server unchanged). */
const get = (path: string) => fetch(new URL(path, server.url));
const source = (star: string) => get(`source?star=${encodeURIComponent(star)}`);

describe("GET /source", () => {
  it.each([
    ["a star", "src/math.ts"],
    ["an entry point", "src/main.ts"],
    ["a test star", "src/math.test.ts"],
  ])("returns the file text of %s, uncached", async (_, id) => {
    const response = await source(id);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe(files[id as keyof typeof files]);
  });

  it("reads the file at request time, so edits show up", async () => {
    writeFileSync(join(project.root, "src/math.ts"), "export const add = 2;\n");
    expect(await (await source("src/math.ts")).text()).toBe("export const add = 2;\n");
    writeFileSync(join(project.root, "src/math.ts"), files["src/math.ts"]);
  });

  it.each([
    ["a neighbour galaxy id", "pkg:react"],
    ["an unknown path", "src/nothing.ts"],
    ["a real file that is hidden", "src/generated/api.ts"],
    ["a hidden dotfile", ".env"],
    ["package.json", "package.json"],
    ["../ traversal", "../package.json"],
    ["traversal through a star's folder", "src/../package.json"],
    ["backslash traversal", "src\\..\\package.json"],
    ["an absolute path", join(project.root, "src/math.ts")],
    ["an absolute path with slashes", join(project.root, "src/math.ts").replaceAll("\\", "/")],
    ["an empty id", ""],
  ])("gives 404 for %s", async (_, id) => {
    expect((await source(id)).status).toBe(404);
  });

  it.each([
    ["no star parameter", "source"],
    ["encoded traversal", "source?star=..%2Fpackage.json"],
    ["double-encoded traversal", "source?star=src%2F..%252Fpackage.json"],
    ["encoded backslash traversal", "source?star=..%5Cpackage.json"],
    ["a path after /source", "source/src/math.ts"],
    ["encoded traversal in the path", "source/..%2F..%2Fpackage.json"],
  ])("gives 404 for %s", async (_, path) => {
    expect((await get(path)).status).toBe(404);
  });

  it("gives 404 for a star id that points outside the codebase root, even when it is in the galaxy data", async () => {
    const outside = createFixtureProject({ "outside.txt": "outside\n" });
    const badIds = [`../${outside.root.split(/[\\/]/).pop()}/outside.txt`, join(outside.root, "outside.txt")];
    const badGalaxy: Galaxy = {
      ...galaxy,
      stars: badIds.map((id) => ({ id, folder: ".", kind: "star" as const, alsoUses: [] })),
    };
    const badServer = await startGalaxyServer(badGalaxy, viewDir, { codebaseRoot: project.root });
    try {
      for (const id of badIds) {
        expect((await fetch(new URL(`source?star=${encodeURIComponent(id)}`, badServer.url))).status).toBe(404);
      }
    } finally {
      await badServer.close();
      outside.cleanup();
    }
  });

  it("serves a star in a folder whose name starts with two dots", async () => {
    const dotted = createFixtureProject({ "..cache/a.ts": "export const a = 1;\n" });
    const dottedGalaxy: Galaxy = { ...galaxy, stars: [{ id: "..cache/a.ts", folder: "..cache", kind: "star", alsoUses: [] }] };
    const dottedServer = await startGalaxyServer(dottedGalaxy, viewDir, { codebaseRoot: dotted.root });
    try {
      const response = await fetch(new URL("source?star=..cache%2Fa.ts", dottedServer.url));
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("export const a = 1;\n");
    } finally {
      await dottedServer.close();
      dotted.cleanup();
    }
  });

  describe("symlinks", () => {
    /** Links a folder: a real symlink where allowed, else a Windows junction (needs no privileges). */
    const linkFolder = (target: string, path: string) => {
      try {
        symlinkSync(target, path, "dir");
      } catch {
        symlinkSync(target, path, "junction");
      }
    };

    it("gives 404 for a star whose real path is outside the codebase root", async () => {
      const outside = createFixtureProject({ "secret.ts": "export const secret = 1;\n" });
      const linked = createFixtureProject({ "src/main.ts": "\n" });
      linkFolder(outside.root, join(linked.root, "src/linked"));
      const linkedGalaxy: Galaxy = { ...galaxy, stars: [{ id: "src/linked/secret.ts", folder: "src/linked", kind: "star", alsoUses: [] }] };
      const linkedServer = await startGalaxyServer(linkedGalaxy, viewDir, { codebaseRoot: linked.root });
      try {
        expect((await fetch(new URL("source?star=src%2Flinked%2Fsecret.ts", linkedServer.url))).status).toBe(404);
      } finally {
        await linkedServer.close();
        linked.cleanup();
        outside.cleanup();
      }
    });

    it("serves a star through a symlink that stays inside the codebase root", async () => {
      const linked = createFixtureProject({ "src/real/a.ts": "export const a = 1;\n" });
      linkFolder(join(linked.root, "src/real"), join(linked.root, "src/alias"));
      const linkedGalaxy: Galaxy = { ...galaxy, stars: [{ id: "src/alias/a.ts", folder: "src/alias", kind: "star", alsoUses: [] }] };
      const linkedServer = await startGalaxyServer(linkedGalaxy, viewDir, { codebaseRoot: linked.root });
      try {
        const response = await fetch(new URL("source?star=src%2Falias%2Fa.ts", linkedServer.url));
        expect(response.status).toBe(200);
        expect(await response.text()).toBe("export const a = 1;\n");
      } finally {
        await linkedServer.close();
        linked.cleanup();
      }
    });
  });

  it("gives 404 for every star when the server has no codebase root", async () => {
    const rootless = await startGalaxyServer(galaxy, viewDir);
    try {
      expect((await fetch(new URL("source?star=src%2Fmath.ts", rootless.url))).status).toBe(404);
    } finally {
      await rootless.close();
    }
  });
});

describe("the rest of the server", () => {
  it("listens on 127.0.0.1", () => {
    expect(new URL(server.url).hostname).toBe("127.0.0.1");
  });

  it("serves /galaxy.json as before", async () => {
    const response = await get("galaxy.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(galaxy);
  });

  it("serves the view's own files as before, and nothing else", async () => {
    expect(await (await get("")).text()).toContain("<title>Galaxy</title>");
    expect(await (await get("main.js")).text()).toBe("console.log('view');");
    expect((await get("package.json")).status).toBe(404);
    expect((await get("src/math.ts")).status).toBe(404);
  });
});
