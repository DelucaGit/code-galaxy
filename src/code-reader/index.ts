import { existsSync, readdirSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { Project, ts, type SourceFile } from "ts-morph";
import type { Connection, Galaxy, Star } from "../galaxy.js";

/** File types that become stars. */
const CODE_FILES = "**/*.{ts,tsx,js,jsx,mjs,cjs}";

/** Folders that are never read (later tickets grow this into the full hiding rules). */
const ALWAYS_HIDDEN = ["node_modules", "dist", "out", ".next", ".git"];

/** Settings used when the codebase has no tsconfig.json. */
const DEFAULT_COMPILER_OPTIONS = {
  allowJs: true,
  jsx: ts.JsxEmit.Preserve,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  noEmit: true,
};

/**
 * What the code reader gives back: galaxy data, a notice that the user must choose a subfolder,
 * or an understandable message when there is no code to show.
 */
export type ReadResult =
  | { kind: "galaxy"; galaxy: Galaxy }
  | { kind: "choose-subfolder"; subfolders: string[] }
  | { kind: "no-code"; message: string };

/** How deep below the folder the code reader looks for subfolders with a tsconfig.json. */
const SUBFOLDER_SEARCH_DEPTH = 3;

/**
 * The code reader: folder in, galaxy data out.
 * Everything about how the code is read (ts-morph today) stays behind this function.
 */
export async function readGalaxy(folder: string): Promise<ReadResult> {
  const root = resolve(folder);
  const tsConfigFilePath = join(root, "tsconfig.json");
  const hasTsConfig = existsSync(tsConfigFilePath);
  if (!hasTsConfig) {
    const subfolders = subfoldersWithTsConfig(root);
    if (subfolders.length > 0) return { kind: "choose-subfolder", subfolders };
  }

  const galaxy = readCodebase(root, hasTsConfig ? tsConfigFilePath : undefined);
  if (galaxy.stars.length === 0) {
    return {
      kind: "no-code",
      message: `No TypeScript or JavaScript files (.ts, .tsx, .js, .jsx, .mjs, .cjs) were found in ${root}, so there is no galaxy to show.`,
    };
  }
  return { kind: "galaxy", galaxy };
}

function readCodebase(root: string, tsConfigFilePath?: string): Galaxy {
  const project = tsConfigFilePath
    ? // The project's own settings (path aliases like `@/`), but JS files always become stars.
      new Project({ tsConfigFilePath, compilerOptions: { allowJs: true, noEmit: true }, skipAddingFilesFromTsConfig: true })
    : new Project({ compilerOptions: DEFAULT_COMPILER_OPTIONS, skipAddingFilesFromTsConfig: true });
  project.addSourceFilesAtPaths([
    `${toPosix(root)}/${CODE_FILES}`,
    ...ALWAYS_HIDDEN.map((name) => `!${toPosix(root)}/**/${name}/**`),
  ]);

  const files = project.getSourceFiles();
  const idOf = (file: SourceFile) => toPosix(relative(root, file.getFilePath()));

  const stars: Star[] = files.map((file) => {
    const id = idOf(file);
    const slash = id.lastIndexOf("/");
    return { id, folder: slash === -1 ? "." : id.slice(0, slash), kind: "star", planets: [], alsoUses: [] };
  });

  const starIds = new Set(stars.map((star) => star.id));
  const connections: Connection[] = [];
  for (const file of files) {
    const from = idOf(file);
    const seen = new Set<string>();
    for (const target of importedFiles(file)) {
      const to = idOf(target);
      if (!starIds.has(to) || to === from || seen.has(to)) continue;
      seen.add(to);
      connections.push({ from, to, names: [] });
    }
  }

  return { project: basename(root), stars, connections };
}

/** Subfolders (relative, with "/") that have their own tsconfig.json; the search stops at the first one on each path. */
function subfoldersWithTsConfig(root: string): string[] {
  const found: string[] = [];
  const visit = (dir: string, depth: number) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || ALWAYS_HIDDEN.includes(entry.name)) continue;
      const path = join(dir, entry.name);
      if (existsSync(join(path, "tsconfig.json"))) found.push(toPosix(relative(root, path)));
      else if (depth < SUBFOLDER_SEARCH_DEPTH) visit(path, depth + 1);
    }
  };
  visit(root, 1);
  return found.sort((a, b) => a.localeCompare(b));
}

/** Files reached through `import ... from` and `export ... from` (relative paths and tsconfig aliases). */
function importedFiles(file: SourceFile): SourceFile[] {
  const declarations = [...file.getImportDeclarations(), ...file.getExportDeclarations()];
  return declarations
    .map((declaration) => declaration.getModuleSpecifierSourceFile())
    .filter((target): target is SourceFile => target !== undefined);
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
}
