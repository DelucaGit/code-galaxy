import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { Project, ts, type SourceFile } from "ts-morph";
import { NEIGHBOUR_GALAXY_PREFIX, type Connection, type Galaxy, type Star, type StarKind } from "../galaxy.js";
import { behavioursFoundThroughEntryPoints, behavioursFoundThroughTests, isTestSupport } from "./behaviours.js";
import { formatImportedName } from "./data-flow.js";
import { ALWAYS_HIDDEN, hiddenFileRule, readGalaxignore, type Galaxignore } from "./hidden.js";
import { moduleReferencesOf, type ModuleReference } from "./module-references.js";
import { hiddenPackageRule, packageNameOf } from "./neighbour-galaxies.js";
import { starKindRule } from "./star-kind.js";
import { uniqueSorted, usedExportLinesOf } from "./used-exports.js";

/** File types that become stars. */
const CODE_FILES = "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}";
const CODE_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
/** Declaration files for .mts/.cts modules, which never become stars. (A `.d.ts` file does.) */
const MODULE_DECLARATION_FILES = "**/*.d.{mts,cts}";
const MODULE_DECLARATION_FILE = /\.d\.(mts|cts)$/;

/** Imports of these files become a star's "Also uses", never stars or connections. */
const ALSO_USES_FILE = /\.(css|scss|sass|less|png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|json)$/i;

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
  | {
      kind: "choose-subfolder";
      subfolders: string[];
      /** Whether the folder has code files of its own outside those subfolders, so it can be read as the codebase instead. */
      rootHasCode: boolean;
    }
  | { kind: "no-code"; message: string };

/** Optional settings for the code reader. */
export type ReadOptions = {
  /** Called before the first file and after each file is read: `read` of `total` code files are done. */
  onProgress?: (read: number, total: number) => void;
  /** Read the folder itself as the codebase, even when only its subfolders have a tsconfig.json. */
  skipSubfolderNotice?: boolean;
};

/** How deep below the folder the code reader looks for subfolders with a tsconfig.json. */
const SUBFOLDER_SEARCH_DEPTH = 3;

/**
 * The code reader: folder in, galaxy data out.
 * Everything about how the code is read (ts-morph today) stays behind this function.
 */
export async function readGalaxy(folder: string, options: ReadOptions = {}): Promise<ReadResult> {
  const root = resolve(folder);
  const tsConfigFilePath = join(root, "tsconfig.json");
  const hasTsConfig = existsSync(tsConfigFilePath);
  const galaxignore = readGalaxignore(root);
  if (!hasTsConfig && !options.skipSubfolderNotice) {
    const subfolders = subfoldersWithTsConfig(root);
    if (subfolders.length > 0) {
      return { kind: "choose-subfolder", subfolders, rootHasCode: hasCodeOutside(root, subfolders, galaxignore) };
    }
  }

  const galaxy = await readCodebase(root, hasTsConfig ? tsConfigFilePath : undefined, galaxignore, options.onProgress);
  if (galaxy.stars.length === 0) {
    return {
      kind: "no-code",
      message: `No TypeScript or JavaScript files (.ts, .tsx, .mts, .cts, .js, .jsx, .mjs, .cjs) were found in ${root}, so there is no galaxy to show.`,
    };
  }
  return { kind: "galaxy", galaxy };
}

async function readCodebase(
  root: string,
  tsConfigFilePath: string | undefined,
  galaxignore: Galaxignore,
  onProgress: ReadOptions["onProgress"],
): Promise<Galaxy> {
  const project = tsConfigFilePath
    ? // The project's own settings (path aliases like `@/`), but JS files always become stars.
      new Project({ tsConfigFilePath, compilerOptions: { allowJs: true, noEmit: true }, skipAddingFilesFromTsConfig: true })
    : new Project({ compilerOptions: DEFAULT_COMPILER_OPTIONS, skipAddingFilesFromTsConfig: true });
  project.addSourceFilesAtPaths([
    `${toPosix(root)}/${CODE_FILES}`,
    `!${toPosix(root)}/${MODULE_DECLARATION_FILES}`,
    ...ALWAYS_HIDDEN.map((name) => `!${toPosix(root)}/**/${name}/**`),
  ]);

  const idOf = (file: SourceFile) => toPosix(relative(root, file.getFilePath()));
  const isHidden = hiddenFileRule(root, galaxignore.fileLines);
  const files = project.getSourceFiles().filter((file) => !isHidden(idOf(file)));
  const fileIds = files.map(idOf);
  const { outDir, rootDir } = project.getCompilerOptions();
  const kindOf = starKindRule(root, new Set(fileIds), { outDir, rootDir });

  const stars: Star[] = files.map((file, index) => {
    const id = fileIds[index]!;
    const slash = id.lastIndexOf("/");
    return newStar(id, slash === -1 ? "." : id.slice(0, slash), kindOf(id));
  });

  const starIds = new Set(stars.map((star) => star.id));
  const neighbourGalaxies = new Map<string, Star>();
  const isHiddenPackage = hiddenPackageRule(galaxignore.packageLines);
  /** The star an import reaches: one of the codebase's stars, a neighbour galaxy, or nothing (hidden). */
  const targetOf = (reference: ModuleReference): string | undefined => {
    const { target } = reference;
    if (target && !isInstalledPackage(target)) return idOf(target);
    const packageName = packageNameOf(reference.specifier);
    if (!packageName || isHiddenPackage(packageName)) return undefined;
    const id = `${NEIGHBOUR_GALAXY_PREFIX}${packageName}`;
    if (!neighbourGalaxies.has(id)) {
      neighbourGalaxies.set(id, newStar(id, id, "neighbour-galaxy"));
      starIds.add(id);
    }
    return id;
  };

  const connections: Connection[] = [];
  await reportProgress(onProgress, 0, files.length);
  for (const [index, file] of files.entries()) {
    const from = idOf(file);
    const byTarget = new Map<string, Connection>();
    for (const reference of moduleReferencesOf(file)) {
      const { specifier } = reference;
      if (ALSO_USES_FILE.test(specifier)) {
        const used = specifier.startsWith(".") ? toPosix(relative(root, join(dirname(file.getFilePath()), specifier))) : specifier;
        if (!stars[index]!.alsoUses.includes(used)) stars[index]!.alsoUses.push(used);
        continue;
      }
      const to = targetOf(reference);
      if (!to || !starIds.has(to) || to === from) continue;
      let connection = byTarget.get(to);
      if (!connection) {
        connection = { from, to, dataFlow: [], importLines: [], usedExportLines: [] };
        byTarget.set(to, connection);
        connections.push(connection);
      }
      connection.importLines.push(reference.lines);
      // A neighbour galaxy's files are never read, so it has no export lines.
      if (!neighbourGalaxies.has(to) && reference.target) {
        connection.usedExportLines.push(...usedExportLinesOf(reference.target, reference.usedExports()));
      }
      for (const imported of reference.names()) {
        const text = formatImportedName(imported);
        if (!connection.dataFlow.includes(text)) connection.dataFlow.push(text);
      }
    }
    for (const connection of byTarget.values()) {
      connection.importLines.sort((a, b) => a.start - b.start);
      connection.usedExportLines = uniqueSorted(connection.usedExportLines);
    }
    await reportProgress(onProgress, index + 1, files.length);
  }

  const testStarIds = new Set(stars.filter((star) => star.kind === "test-star").map((star) => star.id));
  const appStarIds = new Set(
    stars.filter((star) => star.kind !== "test-star" && !isTestSupport(star.id)).map((star) => star.id),
  );
  const appStarOf = (file: SourceFile) => (appStarIds.has(idOf(file)) ? idOf(file) : undefined);
  const testStars = files.filter((file) => testStarIds.has(idOf(file)));
  const entryPointIds = new Set(stars.filter((star) => star.kind === "entry-point").map((star) => star.id));
  const entryPoints = files.filter((file) => entryPointIds.has(idOf(file)));

  const neighbourGalaxyOf = (specifier: string) => {
    const packageName = packageNameOf(specifier);
    const id = `${NEIGHBOUR_GALAXY_PREFIX}${packageName}`;
    return packageName && neighbourGalaxies.has(id) ? id : undefined;
  };

  return {
    codebase: basename(root),
    stars: [...stars, ...neighbourGalaxies.values()],
    connections,
    behaviours:
      testStars.length > 0
        ? behavioursFoundThroughTests(testStars, appStarOf, neighbourGalaxyOf)
        : behavioursFoundThroughEntryPoints(entryPoints, appStarOf, neighbourGalaxyOf),
  };
}

/** Tells the listener how far reading has come, then lets the event loop run so a terminal can show it. */
async function reportProgress(onProgress: ReadOptions["onProgress"], read: number, total: number): Promise<void> {
  if (!onProgress) return;
  onProgress(read, total);
  await new Promise((resolve) => setImmediate(resolve));
}

/** A star without also-uses files yet; those are filled in while the files are read. */
function newStar(id: string, folder: string, kind: StarKind): Star {
  return { id, folder, kind, alsoUses: [] };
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

/** Whether the folder has a (not hidden) code file anywhere outside the given subfolders. */
function hasCodeOutside(root: string, subfolders: string[], galaxignore: Galaxignore): boolean {
  const isHidden = hiddenFileRule(root, galaxignore.fileLines);
  const visit = (dir: string): boolean =>
    readdirSync(dir, { withFileTypes: true }).some((entry) => {
      const path = join(dir, entry.name);
      const id = toPosix(relative(root, path));
      if (entry.isDirectory()) {
        if (ALWAYS_HIDDEN.includes(entry.name) || subfolders.includes(id) || isHidden(`${id}/`)) return false;
        return visit(path);
      }
      return CODE_FILE.test(entry.name) && !MODULE_DECLARATION_FILE.test(entry.name) && !isHidden(id);
    });
  return visit(root);
}

/** The package's own files are never read: an import that resolves into node_modules goes to a neighbour galaxy. */
function isInstalledPackage(file: SourceFile): boolean {
  return file.getFilePath().includes("/node_modules/");
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
}
