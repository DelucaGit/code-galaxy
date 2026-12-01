import type { StarKind } from "../../galaxy.js";

export type PrototypeStar = { id: string; kind: StarKind | "sun" };

export type PrototypeStep = {
  from: string;
  to: string;
  name: string;
  direction: "call" | "return";
  branch?: { path: number; condition: string };
};

export const STARS: PrototypeStar[] = [
  { id: "src/cli.ts", kind: "sun" },
  { id: "src/code-reader/index.ts", kind: "star" },
  { id: "src/code-reader/hidden.ts", kind: "star" },
  { id: "src/code-reader/module-references.ts", kind: "star" },
  { id: "src/code-reader/star-kind.ts", kind: "star" },
  { id: "src/code-reader/data-flow.ts", kind: "star" },
  { id: "src/code-reader/neighbour-galaxies.ts", kind: "star" },
  { id: "src/code-reader/used-exports.ts", kind: "star" },
  { id: "src/galaxy.ts", kind: "star" },
  { id: "src/server.ts", kind: "star" },
  { id: "src/open-browser.ts", kind: "star" },
  { id: "src/subfolder-question.ts", kind: "star" },
  { id: "src/view/main.ts", kind: "entry-point" },
  { id: "src/view/code-view.ts", kind: "star" },
  { id: "src/view/colours.ts", kind: "star" },
  { id: "src/view/highlight.ts", kind: "star" },
  { id: "src/view/legend.ts", kind: "star" },
  { id: "src/view/solar-system.ts", kind: "star" },
  { id: "src/view/star-kind-style.ts", kind: "star" },
  { id: "src/view/starlight.ts", kind: "star" },
  { id: "src/view/sun.ts", kind: "star" },
  { id: "src/view/smoke-test-hooks.ts", kind: "star" },
  { id: "test/code-reader.test.ts", kind: "test-star" },
  { id: "test/fixture.ts", kind: "test-star" },
  { id: "test/server.test.ts", kind: "test-star" },
  { id: "test/subfolder-question.test.ts", kind: "test-star" },
  { id: "test/view.smoke.test.ts", kind: "test-star" },
  { id: "test/repo-rules.test.ts", kind: "test-star" },
];

const CLI = "src/cli.ts";
const READER = "src/code-reader/index.ts";

const roundTrip = (to: string, name: string, result: string): PrototypeStep[] => [
  { from: READER, to, name, direction: "call" },
  { from: to, to: READER, name: `← ${result}`, direction: "return" },
];

export const BEHAVIOUR = {
  name: "readGalaxy",
  tests: ["loads a small galaxy", "hides generated folders", "finds the tsconfig"],
  forkAt: CLI,
  forkQuestion: "result.kind ?",
  endedPaths: ["'no-code' → prints a message and stops"],
  steps: [
    { from: CLI, to: READER, name: "readGalaxy(folder)", direction: "call" },
    ...roundTrip("src/code-reader/hidden.ts", "hiddenFiles(root)", "Hidden"),
    ...roundTrip("src/code-reader/module-references.ts", "moduleReferences(file)", "ModuleReference[]"),
    ...roundTrip("src/code-reader/star-kind.ts", "starKind(file)", "StarKind"),
    ...roundTrip("src/code-reader/data-flow.ts", "dataFlow(connection)", "DataFlow"),
    ...roundTrip("src/code-reader/neighbour-galaxies.ts", "neighbourGalaxy(package)", "Star"),
    { from: READER, to: CLI, name: "← ReadResult", direction: "return" },
    { from: CLI, to: "src/server.ts", name: "startGalaxyServer(galaxy)", direction: "call", branch: { path: 0, condition: "'galaxy'" } },
    { from: "src/server.ts", to: CLI, name: "← GalaxyServer", direction: "return", branch: { path: 0, condition: "'galaxy'" } },
    { from: CLI, to: "src/open-browser.ts", name: "openBrowser(url)", direction: "call", branch: { path: 0, condition: "'galaxy'" } },
    { from: CLI, to: "src/subfolder-question.ts", name: "askSubfolder(choices)", direction: "call", branch: { path: 1, condition: "'choose-subfolder'" } },
    { from: "src/subfolder-question.ts", to: CLI, name: "← chosen folder", direction: "return", branch: { path: 1, condition: "'choose-subfolder'" } },
  ] satisfies PrototypeStep[],
};
