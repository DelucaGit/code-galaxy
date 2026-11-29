import { Node, SyntaxKind, type CallExpression, type SourceFile } from "ts-morph";
import { dataFlowOf, dataFlowOfCall, type ImportedName } from "./data-flow.js";

/** One place where a file reaches another module: its specifier, the file it resolves to, and the names it brings in. */
export type ModuleReference = {
  specifier: string;
  /** The file the specifier resolves to, if any. */
  target: SourceFile | undefined;
  names: () => ImportedName[];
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
      };
    });
  return [...declarations, ...calls];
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
