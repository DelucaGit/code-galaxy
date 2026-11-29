import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ignore from "ignore";

/** Folders that are always hidden: generated output and installed packages. */
export const ALWAYS_HIDDEN = ["node_modules", "dist", "out", ".next", ".git"];

/** Files in the project root whose lines (gitignore syntax) hide files. */
const IGNORE_FILES = [".gitignore", ".galaxignore"];

/**
 * Builds the rule that decides whether a file is hidden.
 * Takes a path relative to the project root, with forward slashes.
 */
export function hiddenFileRule(root: string): (relativePath: string) => boolean {
  const rules = ignore().add(ALWAYS_HIDDEN.map((name) => `${name}/`));
  for (const name of IGNORE_FILES) {
    const path = join(root, name);
    if (existsSync(path)) rules.add(readFileSync(path, "utf8"));
  }
  return (relativePath) => rules.ignores(relativePath);
}
