import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import ignore, { type Ignore } from "ignore";

/** Folders that are always hidden: generated output and installed packages. */
export const ALWAYS_HIDDEN = ["node_modules", "dist", "out", ".next", ".git"];

/**
 * Builds the rule that decides whether a file is hidden.
 * Takes a path relative to the codebase root, with forward slashes (a trailing slash means a folder).
 *
 * Hidden are: the ALWAYS_HIDDEN folders, everything matched by `.gitignore` files (as git reads
 * them: each file's patterns apply relative to its own folder, deeper files win, and nothing inside
 * an ignored folder comes back), and everything matched by `galaxignoreFileLines` (the file lines of the
 * root `.galaxignore`, from `readGalaxignore`).
 * When the codebase is a subfolder of a git repo, the `.gitignore` files between the repo root and
 * the codebase count too; nothing above the repo root (or above the codebase, outside a repo) is read.
 */
export function hiddenFileRule(root: string, galaxignoreFileLines: string[]): (relativePath: string) => boolean {
  const alwaysHidden = ignore().add(ALWAYS_HIDDEN.map((name) => `${name}/`));
  const galaxignore = ignore().add(galaxignoreFileLines);

  const top = gitRepoRootAbove(root) ?? root;
  const prefix = relative(top, root).split(sep).filter(Boolean);
  const gitignores = new Map<string, Ignore | undefined>();
  const gitignoreIn = (dir: string): Ignore | undefined => {
    if (!gitignores.has(dir)) {
      const text = readIfExists(join(top, dir, ".gitignore"));
      gitignores.set(dir, text === undefined ? undefined : ignore().add(text));
    }
    return gitignores.get(dir);
  };

  /** Whether the .gitignore files hide this path (segments relative to `top`). */
  const gitignored = (segments: string[], isFolder: boolean): boolean => {
    let ignored = false;
    for (let depth = 0; depth < segments.length; depth++) {
      const rules = gitignoreIn(segments.slice(0, depth).join("/"));
      if (!rules) continue;
      const path = segments.slice(depth).join("/") + (isFolder ? "/" : "");
      const result = rules.test(path);
      if (result.ignored) ignored = true;
      else if (result.unignored) ignored = false;
    }
    return ignored;
  };

  return (relativePath) => {
    if (alwaysHidden.ignores(relativePath)) return true;
    const galaxy = galaxignore.test(relativePath);
    if (galaxy.ignored) return true;
    if (galaxy.unignored) return false;

    const isFolder = relativePath.endsWith("/");
    const segments = relativePath.split("/").filter(Boolean);
    // Git does not look inside an ignored folder, so check each folder on the way down first.
    for (let length = 1; length <= segments.length; length++) {
      const lastIsFolder = length < segments.length || isFolder;
      if (gitignored([...prefix, ...segments.slice(0, length)], lastIsFolder)) return true;
    }
    return false;
  };
}

/** The root `.galaxignore`, split into file lines (gitignore syntax) and package lines. */
export type Galaxignore = { fileLines: string[]; packageLines: string[] };

/**
 * Splits the root `.galaxignore` into file lines and package lines. A line is a package line when it
 * starts with `pkg:` (which is dropped, e.g. `pkg:lodash`) or with `@` (a scope, e.g. `@types/*`),
 * optionally after a `!`. Every other line is a file line in gitignore syntax.
 */
export function readGalaxignore(root: string): Galaxignore {
  const fileLines: string[] = [];
  const packageLines: string[] = [];
  for (const line of (readIfExists(join(root, ".galaxignore")) ?? "").split(/\r?\n/)) {
    const negation = line.startsWith("!") ? "!" : "";
    const rest = line.slice(negation.length);
    if (rest.startsWith(PACKAGE_LINE_PREFIX)) packageLines.push(negation + rest.slice(PACKAGE_LINE_PREFIX.length));
    else if (rest.startsWith("@")) packageLines.push(line);
    else fileLines.push(line);
  }
  return { fileLines, packageLines };
}

const PACKAGE_LINE_PREFIX = "pkg:";

/** The nearest folder at or above `folder` that holds `.git`, if any. */
function gitRepoRootAbove(folder: string): string | undefined {
  for (let dir = folder; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return dir;
    if (dirname(dir) === dir) return undefined;
  }
}

function readIfExists(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}
