import { Node, ts, type CallExpression, type ExportDeclaration, type ImportDeclaration, type Signature, type Type } from "ts-morph";
import type { StepData } from "../galaxy.js";

/** Types longer than this are shortened on the label. */
const MAX_TYPE_LENGTH = 80;

const TYPE_FORMAT = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;

const JAVASCRIPT_FILE = /\.[cm]?jsx?$/;

const JSDOC_TYPE_TAGS = new Set([ts.SyntaxKind.JSDocParameterTag, ts.SyntaxKind.JSDocReturnTag, ts.SyntaxKind.JSDocTypeTag]);

/** One name that flows across an import, with the (shortened) type shown for it. */
export type ImportedName = { name: string; type: string };

/** How an imported name is written in the galaxy data: "name: type". */
export function formatImportedName({ name, type }: ImportedName): string {
  return `${name}: ${type}`;
}

/**
 * The data flow across one import or re-export: each name it brings in, with its type.
 * Functions are written as signatures, interfaces and type aliases as "type".
 */
export function dataFlowOf(declaration: ImportDeclaration | ExportDeclaration): ImportedName[] {
  const names: Node[] = [];
  if (Node.isImportDeclaration(declaration)) {
    const defaultImport = declaration.getDefaultImport();
    if (defaultImport) names.push(defaultImport);
    const namespaceImport = declaration.getNamespaceImport();
    if (namespaceImport) return [...names.map(label), { name: namespaceImport.getText(), type: "module" }];
    for (const named of declaration.getNamedImports()) names.push(named.getAliasNode() ?? named.getNameNode());
  } else {
    for (const named of declaration.getNamedExports()) names.push(named.getAliasNode() ?? named.getNameNode());
  }
  return names.map(label);
}

/**
 * The data flow across a `require("x")` or `import("x")` call: destructured names with their types,
 * a whole module bound to one name with the type "module", otherwise nothing.
 */
export function dataFlowOfCall(call: CallExpression): ImportedName[] {
  let parent = call.getParent();
  if (parent && Node.isAwaitExpression(parent)) parent = parent.getParent();
  if (!parent || !Node.isVariableDeclaration(parent)) return [];
  const binding = parent.getNameNode();
  if (Node.isIdentifier(binding)) return [{ name: binding.getText(), type: "module" }];
  if (!Node.isObjectBindingPattern(binding)) return [];
  return binding.getElements().map((element) => label(element.getNameNode()));
}

function label(name: Node): ImportedName {
  return { name: name.getText(), type: typeLabelOf(name) };
}

/** The (shortened) type shown for a name: a signature for functions, "type" for interfaces and type aliases. */
function typeLabelOf(name: Node): string {
  return shorten(typeOf(name));
}

function typeOf(name: Node): string {
  const symbol = name.getSymbol();
  const target = symbol?.isAlias() ? symbol.getAliasedSymbol() : symbol;
  const declarations = target?.getDeclarations() ?? [];
  if (declarations.length > 0 && declarations.every((d) => Node.isInterfaceDeclaration(d) || Node.isTypeAliasDeclaration(d))) {
    return "type";
  }

  const type = name.getType();
  const signatures = type.getCallSignatures();
  if (signatures.length > 0 && type.getConstructSignatures().length === 0) return signatureText(signatures[0]!, name);
  return typeText(type.isLiteral() ? type.getBaseTypeOfLiteralType() : type);
}

/** `(email: string, password: string) => Promise<AuthSession>` instead of `typeof login`. */
function signatureText(signature: Signature, at: Node): string {
  return `(${parameterTexts(signature, at).join(", ")}) => ${typeText(signature.getReturnType())}`;
}

export function stepDataOf(calledFunction: Node): StepData | undefined {
  const signature = calledFunction.getType().getCallSignatures()[0];
  if (!signature || !hasTypeInformation(calledFunction)) return undefined;
  return { in: parameterTexts(signature, calledFunction).map(shorten), out: shorten(typeText(signature.getReturnType())) };
}

function hasTypeInformation(calledFunction: Node): boolean {
  if (!JAVASCRIPT_FILE.test(calledFunction.getSourceFile().getFilePath())) return true;
  const functionNode = Node.isVariableDeclaration(calledFunction) ? calledFunction.getInitializer() : calledFunction;
  return Boolean(functionNode) && ts.getJSDocTags(functionNode!.compilerNode).some((tag) => JSDOC_TYPE_TAGS.has(tag.kind));
}

function parameterTexts(signature: Signature, at: Node): string[] {
  return signature.getParameters().map((parameter) => {
    const declaration = parameter.getValueDeclaration();
    const optional = declaration && Node.isParameterDeclaration(declaration) && declaration.isOptional() ? "?" : "";
    const rest = declaration && Node.isParameterDeclaration(declaration) && declaration.isRestParameter() ? "..." : "";
    const type = declaration ? parameter.getTypeAtLocation(declaration) : parameter.getTypeAtLocation(at);
    const text = typeText(type);
    const shown = optional ? text.split(" | ").filter((part) => part !== "undefined").join(" | ") : text;
    return `${rest}${parameter.getName()}${optional}: ${shown}`;
  });
}

/** Without an enclosing node the type is written by name, not as `import("./auth").AuthSession`. */
function typeText(type: Type): string {
  return type.getText(undefined, TYPE_FORMAT);
}

function shorten(type: string): string {
  return type.length <= MAX_TYPE_LENGTH ? type : `${type.slice(0, MAX_TYPE_LENGTH - 1)}…`;
}
