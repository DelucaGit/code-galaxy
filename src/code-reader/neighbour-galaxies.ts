import { builtinModules } from "node:module";
import ignore from "ignore";

/** Star ids of neighbour galaxies start with this, followed by the package name. */
export const NEIGHBOUR_GALAXY_PREFIX = "pkg:";

/**
 * The package an import specifier points to (`react`, `@scope/name`), or undefined when it is not a package:
 * relative and absolute paths, Node's built-in modules, and specifiers that look like path aliases (`@/x`, `~/x`, `#x`).
 */
export function packageNameOf(specifier: string): string | undefined {
  if (specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("#") || specifier.startsWith("~")) return undefined;
  if (specifier.startsWith("node:") || /^[a-zA-Z]:/.test(specifier)) return undefined;
  const parts = specifier.split("/");
  const name = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
  if (specifier.startsWith("@") && (parts.length < 2 || parts[0] === "@" || parts[1] === "")) return undefined;
  if (builtinModules.includes(name) || builtinModules.includes(specifier)) return undefined;
  return name;
}

/**
 * Builds the rule that decides whether a package is hidden by a package line of `.galaxignore` (`pkg:lodash`, `@types/*`).
 * Takes the package lines from `readGalaxignore`.
 */
export function hiddenPackageRule(galaxignorePackageLines: string[]): (packageName: string) => boolean {
  const rules = ignore().add(galaxignorePackageLines);
  return (packageName) => rules.ignores(packageName);
}
