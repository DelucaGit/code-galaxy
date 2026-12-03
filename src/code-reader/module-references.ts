import { Node, SyntaxKind, type CallExpression, type ExportDeclaration, type ImportDeclaration, type SourceFile } from "ts-morph";
import type { LineRange } from "../galaxy.js";
import { dataFlowOf, dataFlowOfCall, type ImportedName } from "./data-flow.js";
import { linesOf, type UsedExports } from "./used-exports.js";

/** One place where a file reaches another module: its specifier, the file it resolves to, and the names it brings in. */
export type ModuleReference = {
  specifier: string;
  /** The file the specifier resolves to, if any. */
  target: SourceFile | undefined;
  names: () => ImportedName[];
  /** The lines of the import declaration, `export … from` declaration or call, in the importing file. */
  lines: LineRange;
  /** Which of the target's exports this reference uses, by their exported names. */
  usedExports: () => UsedExports;
};

/**
 * `import ... from`, `export ... from`, and `require("...")` / `import("...")` calls with a string-literal specifier.
 * A barrel file (`index.ts` that re-exports) is the target itself; the import is not followed through it.
 */
export function moduleReferencesOf(file: SourceFile): ModuleReference[] {
  const declarations = [...file.getImportDeclarations(), ...file.getExportDeclarations()]
    .filter((declaration) => declaration.getModuleSpecifier() !== undefined)
    .map((declaration) => ({
      specifier: declaration.getModuleSpecifierValue() ?? "",
      target: declaration.getModuleSpecifierSourceFile(),
      names: () => dataFlowOf(declaration),
      lines: linesOf(declaration),
      usedExports: () => usedExportsOfDeclaration(declaration),
    }));
  const calls = file
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter(isRequireOrImportCall)
    .map((call) => {
      const literal = call.getArguments()[0]!;
      return {
        specifier: Node.isStringLiteral(literal) || Node.isNoSubstitutionTemplateLiteral(literal) ? literal.getLiteralValue() : "",
        target: literal.getSymbol()?.getDeclarations().find(Node.isSourceFile),
        names: () => dataFlowOfCall(call),
        lines: linesOf(call),
        usedExports: () => usedExportsOfCall(call),
      };
    });
  return [...declarations, ...calls];
}

/** Named imports and re-exports use those names, a default import "default", a namespace import or `export *` everything. */
function usedExportsOfDeclaration(declaration: ImportDeclaration | ExportDeclaration): UsedExports {
  if (Node.isExportDeclaration(declaration)) {
    if (!declaration.hasNamedExports()) return "all";
    return declaration.getNamedExports().map((named) => named.getName());
  }
  const names: string[] = [];
  if (declaration.getDefaultImport()) names.push("default");
  if (declaration.getNamespaceImport()) return "all";
  for (const named of declaration.getNamedImports()) names.push(named.getName());
  return names;
}

/** A destructured `require()`/`import()` uses the destructured names; any other use takes the whole module. */
function usedExportsOfCall(call: CallExpression): UsedExports {
  let parent = call.getParent();
  if (parent && Node.isAwaitExpression(parent)) parent = parent.getParent();
  if (!parent || !Node.isVariableDeclaration(parent)) return "all";
  const binding = parent.getNameNode();
  if (!Node.isObjectBindingPattern(binding)) return "all";
  return binding.getElements().map((element) => (element.getPropertyNameNode() ?? element.getNameNode()).getText());
}

/** `require("x")` or `import("x")`; calls with a non-literal specifier are ignored. */
function isRequireOrImportCall(call: CallExpression): boolean {
  const callee = call.getExpression();
  const isRequire = Node.isIdentifier(callee) && callee.getText() === "require";
  const isImport = callee.getKind() === SyntaxKind.ImportKeyword;
  if (!isRequire && !isImport) return false;
  const [first] = call.getArguments();
  return first !== undefined && (Node.isStringLiteral(first) || Node.isNoSubstitutionTemplateLiteral(first));
}
