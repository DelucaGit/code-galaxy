import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { StarKind } from "../galaxy.js";

/** Next.js files that the framework calls itself, when they sit under `app/`. */
const NEXT_APP_FILES = new Set(["page", "layout", "route", "loading", "error", "not-found"]);

/**
 * Decides the kind of a star from its path (relative to the project root, with "/").
 * Neighbour galaxies are not decided here.
 */
export function starKindRule(root: string): (id: string) => StarKind {
  const packageEntryPoints = packageJsonEntryPoints(root);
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
function packageJsonEntryPoints(root: string): Set<string> {
  const path = join(root, "package.json");
  if (!existsSync(path)) return new Set();
  let manifest: { main?: unknown; bin?: unknown };
  try {
    manifest = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return new Set();
  }
  const bin = manifest.bin;
  const paths = [manifest.main, ...(typeof bin === "object" && bin !== null ? Object.values(bin) : [bin])];
  return new Set(paths.filter((p): p is string => typeof p === "string").map(normalisePath));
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
