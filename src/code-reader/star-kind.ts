import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import type { StarKind } from "../galaxy.js";

/** Next.js files that the framework calls itself, when they sit under `app/`. */
const NEXT_APP_FILES = new Set(["page", "layout", "route", "loading", "error", "not-found"]);

/** Extensions a source star can have, tried in this order when mapping build output back to source. */
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx"];

/** The tsconfig's output and source folders (absolute or relative to the codebase root). */
export interface BuildFolders {
  outDir?: string;
  rootDir?: string;
}

/**
 * Decides the kind of a star from its path (relative to the codebase root, with "/").
 * `starIds` are all stars of the codebase, so that package.json paths into build output can be mapped back to them.
 * Neighbour galaxies are not decided here.
 */
export function starKindRule(root: string, starIds: ReadonlySet<string>, buildFolders: BuildFolders = {}): (id: string) => StarKind {
  const packageEntryPoints = new Set(
    packageJsonEntryPoints(root).flatMap((path) => {
      const star = sourceStarOf(path, starIds, folderId(root, buildFolders.outDir), folderId(root, buildFolders.rootDir));
      return star === undefined ? [] : [star];
    }),
  );
  return (id) => {
    if (isTestStar(id)) return "test-star";
    if (packageEntryPoints.has(id) || isFrameworkEntryPoint(id)) return "entry-point";
    return "star";
  };
}

/** `*.test.*`, `*.spec.*` or anything inside a `__tests__/` folder. */
function isTestStar(id: string): boolean {
  return /\.(test|spec)\.[^/]+$/.test(id) || /(^|\/)__tests__\//.test(id);
}

function isFrameworkEntryPoint(id: string): boolean {
  const name = baseName(id);
  if (/^(src\/)?app\//.test(id) && NEXT_APP_FILES.has(name)) return true;
  if (/^(src\/)?[^/]+$/.test(id) && name === "middleware") return true;
  return false;
}

/** The files named by `main` and `bin` in the root package.json, as star ids. */
function packageJsonEntryPoints(root: string): string[] {
  const path = join(root, "package.json");
  if (!existsSync(path)) return [];
  let manifest: { main?: unknown; bin?: unknown };
  try {
    manifest = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return [];
  }
  const bin = manifest.bin;
  const paths = [manifest.main, ...(typeof bin === "object" && bin !== null ? Object.values(bin) : [bin])];
  return paths.filter((p): p is string => typeof p === "string").map(normalisePath);
}

/**
 * The star a package.json path stands for. `main`/`bin` often point into build output (`dist/index.js`),
 * which is hidden, so the path is mapped back to its source: via the tsconfig's outDir/rootDir when the path
 * is inside outDir, otherwise by trying `src/` with the same name. Undefined when no star matches.
 */
function sourceStarOf(path: string, starIds: ReadonlySet<string>, outDir: string | undefined, rootDir: string | undefined): string | undefined {
  if (starIds.has(path)) return path;
  const candidates: string[] = [];
  const insideOutDir = outDir !== undefined && outDir !== "" ? stripFolder(path, outDir) : undefined;
  if (insideOutDir !== undefined) {
    candidates.push(rootDir ? `${rootDir}/${insideOutDir}` : insideOutDir, `src/${insideOutDir}`);
  }
  candidates.push(path);
  const slash = path.indexOf("/");
  if (slash !== -1) candidates.push(`src/${path.slice(slash + 1)}`);
  for (const candidate of candidates) {
    const stem = withoutExtension(candidate);
    const star = SOURCE_EXTENSIONS.map((extension) => stem + extension).find((id) => starIds.has(id));
    if (star !== undefined) return star;
  }
  return undefined;
}

/** A tsconfig folder as a path relative to the codebase root, with "/" and no trailing slash. */
function folderId(root: string, folder: string | undefined): string | undefined {
  if (folder === undefined) return undefined;
  const relativePath = isAbsolute(folder) ? relative(root, folder) : folder;
  return normalisePath(relativePath).replace(/\/+$/, "").replace(/^\.$/, "");
}

/** "dist/cli/run.js" without folder "dist" -> "cli/run.js"; undefined when the path is not inside the folder. */
function stripFolder(path: string, folder: string): string | undefined {
  return path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : undefined;
}

/** "cli/run.mjs" -> "cli/run" */
function withoutExtension(path: string): string {
  return path.replace(/\.[^./]+$/, "");
}

/** "./bin/cli.js" -> "bin/cli.js" */
function normalisePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
}

/** File name without folder and without extension. */
function baseName(id: string): string {
  const file = id.slice(id.lastIndexOf("/") + 1);
  const dot = file.indexOf(".");
  return dot === -1 ? file : file.slice(0, dot);
}
