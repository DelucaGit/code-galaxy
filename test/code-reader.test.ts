import { afterEach, describe, expect, it } from "vitest";
import { readGalaxy } from "../src/code-reader/index.js";
import { createFixtureProject } from "./fixture.js";

let cleanup: (() => void) | undefined;
afterEach(() => cleanup?.());

function project(files: Record<string, string>): string {
  const fixture = createFixtureProject(files);
  cleanup = fixture.cleanup;
  return fixture.root;
}

describe("code reader", () => {
  it("makes one star per code file, coloured by its folder", async () => {
    const root = project({
      "src/main.ts": "export const start = 1;\n",
      "src/components/Button.tsx": "export function Button() { return null; }\n",
    });

    const galaxy = await readGalaxy(root);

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

    const galaxy = await readGalaxy(root);

    const connections = galaxy.connections.map((c) => `${c.from} -> ${c.to}`).sort();
    expect(connections).toEqual([
      "src/components/Button.tsx -> src/lib/math.ts",
      "src/main.ts -> src/components/Button.tsx",
      "src/main.ts -> src/lib/math.ts",
    ]);
  });
});
