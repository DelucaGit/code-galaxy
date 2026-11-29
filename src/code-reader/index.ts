import { basename, relative, resolve, sep } from "node:path";
import { Project, ts, type SourceFile } from "ts-morph";
import type { Connection, Galaxy, Star } from "../galaxy.js";

/** File types that become stars. */
const CODE_FILES = "**/*.{ts,tsx,js,jsx,mjs,cjs}";

/** Folders that are never read (later tickets grow this into the full hiding rules). */
const ALWAYS_HIDDEN = ["node_modules", "dist", "out", ".next", ".git"];

/**
 * The code reader: folder in, galaxy data out.
 * Everything about how the code is read (ts-morph today) stays behind this function.
 */
export async function readGalaxy(folder: string): Promise<Galaxy> {
  const root = resolve(folder);
  const project = new Project({
    compilerOptions: {
      allowJs: true,
      jsx: ts.JsxEmit.Preserve,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      noEmit: true,
    },
    skipAddingFilesFromTsConfig: true,
  });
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

/** Files reached through relative `import ... from` and `export ... from`. */
function importedFiles(file: SourceFile): SourceFile[] {
  const declarations = [...file.getImportDeclarations(), ...file.getExportDeclarations()];
  return declarations
    .filter((declaration) => declaration.getModuleSpecifierValue()?.startsWith("."))
    .map((declaration) => declaration.getModuleSpecifierSourceFile())
    .filter((target): target is SourceFile => target !== undefined);
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
}
