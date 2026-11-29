import { Node, type SourceFile } from "ts-morph";
import type { LineRange } from "../galaxy.js";

/** The exports an import uses, by their exported names ("default" for the default export), or all of them. */
export type UsedExports = string[] | "all";

/** Where a file's exports are declared. */
type ExportLines = {
  /** Lines of the declarations behind each exported name. */
  byName: Map<string, LineRange[]>;
  /** Lines of `export * from` declarations, which may hold any name not found in `byName`. */
  exportAll: LineRange[];
};

const cache = new WeakMap<SourceFile, ExportLines>();

/** The lines of a node, 1-based and inclusive, without its leading comments. */
export function linesOf(node: Node): LineRange {
  return { start: node.getStartLineNumber(), end: node.getEndLineNumber() };
}

/**
 * The lines in `file` of the exported declarations an import uses: the whole function, class, interface, type alias
 * or enum, or the whole variable statement. A barrel file's `export … from` lines are its exports.
 */
export function usedExportLinesOf(file: SourceFile, used: UsedExports): LineRange[] {
  const { byName, exportAll } = exportLinesOf(file);
  const ranges =
    used === "all" ? [...[...byName.values()].flat(), ...exportAll] : used.flatMap((name) => byName.get(name) ?? exportAll);
  return uniqueSorted(ranges);
}

/** Merges equal ranges and sorts them by their first line. */
export function uniqueSorted(ranges: LineRange[]): LineRange[] {
  const unique = new Map(ranges.map((range) => [`${range.start}-${range.end}`, range]));
  return [...unique.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

function exportLinesOf(file: SourceFile): ExportLines {
  const cached = cache.get(file);
  if (cached) return cached;
  const lines: ExportLines = { byName: new Map(), exportAll: [] };
  const add = (name: string, range: LineRange) => lines.byName.set(name, [...(lines.byName.get(name) ?? []), range]);

  for (const statement of file.getStatements()) {
    if (Node.isExportDeclaration(statement)) {
      const namespace = statement.getNamespaceExport();
      if (namespace) add(namespace.getName(), linesOf(statement));
      else if (!statement.hasNamedExports()) lines.exportAll.push(linesOf(statement));
      for (const named of statement.getNamedExports()) {
        const name = named.getAliasNode()?.getText() ?? named.getName();
        // `export { a }` without `from` points at a's own declaration; a re-export points at its own line.
        const local = statement.hasModuleSpecifier() ? [] : named.getLocalTargetDeclarations();
        const ranges = local.map((declaration) => linesOf(statementOf(declaration)));
        for (const range of ranges.length > 0 ? ranges : [linesOf(statement)]) add(name, range);
      }
    } else if (Node.isExportAssignment(statement)) {
      add("default", linesOf(statement));
    } else if (Node.isVariableStatement(statement)) {
      if (!statement.hasExportKeyword()) continue;
      for (const declaration of statement.getDeclarations()) {
        for (const name of bindingNames(declaration.getNameNode())) add(name, linesOf(statement));
      }
    } else if (Node.isExportable(statement) && statement.hasExportKeyword()) {
      const name = statement.hasDefaultKeyword() ? "default" : Node.hasName(statement) ? statement.getName() : undefined;
      if (name) add(name, linesOf(statement));
    }
  }
  cache.set(file, lines);
  return lines;
}

/** The names a variable declaration binds, also inside `{ a, b }` and `[a, b]` patterns. */
function bindingNames(name: Node): string[] {
  if (Node.isIdentifier(name)) return [name.getText()];
  if (Node.isObjectBindingPattern(name) || Node.isArrayBindingPattern(name)) {
    return name.getElements().flatMap((element) => (Node.isBindingElement(element) ? bindingNames(element.getNameNode()) : []));
  }
  return [];
}

/** A variable declaration's whole statement; other declarations are their own statement. */
function statementOf(declaration: Node): Node {
  return declaration.getFirstAncestor(Node.isVariableStatement) ?? declaration;
}
