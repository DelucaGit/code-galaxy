import { Node, SyntaxKind, type CallExpression, type SourceFile } from "ts-morph";
import { NEIGHBOUR_GALAXY_PREFIX, type Step } from "../galaxy.js";

export type NeighbourGalaxyOf = (specifier: string) => string | undefined;

export type TrailLostRules = {
  appStarOf: (file: SourceFile) => string | undefined;
  neighbourGalaxyOf: NeighbourGalaxyOf;
  appFunctionNameOf: (expression: Node) => string | undefined;
};

const ONLY_KNOWN_WHEN_RUNNING = "which one runs is only known when the code runs";

const TRAIL_LOST_REASONS = {
  pickedFromData: `The function is picked from data: ${ONLY_KNOWN_WHEN_RUNNING}.`,
  handedIn: `The function is handed in from elsewhere: ${ONLY_KNOWN_WHEN_RUNNING}.`,
  severalVersions: `This method can have several versions: ${ONLY_KNOWN_WHEN_RUNNING}.`,
  handedToPackage: (callback: string, packageName: string) => `${callback} is handed to ${packageName}, which calls it later.`,
};

export function stopWhereTheTrailIsLost(call: CallExpression, here: string, rules: TrailLostRules): Step | undefined {
  const line = call.getStartLineNumber();
  const packageCall = packageCalledBy(call, rules.neighbourGalaxyOf);
  if (packageCall) {
    const step: Step = { from: here, to: packageCall.galaxy, function: packageCall.function, line };
    const callback = call.getArguments().map(rules.appFunctionNameOf).find((name) => name !== undefined);
    return callback ? { ...step, trailLost: TRAIL_LOST_REASONS.handedToPackage(callback, packageCall.packageName) } : step;
  }
  const unclear = unclearCallee(call, rules.appStarOf);
  return unclear && { from: here, to: here, function: unclear.function, line, trailLost: unclear.reason };
}

type PackageCall = { galaxy: string; packageName: string; function: string };

function packageCalledBy(call: CallExpression, neighbourGalaxyOf: NeighbourGalaxyOf): PackageCall | undefined {
  const callee = call.getExpression();
  const imported = Node.isPropertyAccessExpression(callee) ? callee.getExpression() : callee;
  if (!Node.isIdentifier(imported)) return undefined;
  const specifier = importSpecifierOf(imported);
  const galaxy = specifier && neighbourGalaxyOf(specifier);
  if (!galaxy) return undefined;
  const name = Node.isPropertyAccessExpression(callee) ? callee.getName() : imported.getText();
  return { galaxy, packageName: galaxy.slice(NEIGHBOUR_GALAXY_PREFIX.length), function: name };
}

function importSpecifierOf(identifier: Node): string | undefined {
  const declaration = identifier.getSymbol()?.getDeclarations()[0];
  if (!declaration) return undefined;
  if (!Node.isImportSpecifier(declaration) && !Node.isImportClause(declaration) && !Node.isNamespaceImport(declaration)) return undefined;
  return declaration.getFirstAncestorByKind(SyntaxKind.ImportDeclaration)?.getModuleSpecifierValue();
}

type UnclearCallee = { function: string; reason: string };

function unclearCallee(call: CallExpression, appStarOf: TrailLostRules["appStarOf"]): UnclearCallee | undefined {
  const callee = withoutWrappers(call.getExpression());
  if (Node.isElementAccessExpression(callee)) return { function: callee.getText(), reason: TRAIL_LOST_REASONS.pickedFromData };
  const nameNode = Node.isPropertyAccessExpression(callee) ? callee.getNameNode() : callee;
  const declarations = (nameNode.getSymbol()?.getDeclarations() ?? []).filter(
    (declaration) => appStarOf(declaration.getSourceFile()) !== undefined,
  );
  const [declaration] = declarations;
  if (!declaration) return undefined;
  if (Node.isMethodSignature(declaration)) {
    return { function: methodNameOf(declaration, callee.getText()), reason: TRAIL_LOST_REASONS.severalVersions };
  }
  if (Node.isParameterDeclaration(declaration) || Node.isPropertySignature(declaration)) {
    return { function: callee.getText(), reason: TRAIL_LOST_REASONS.handedIn };
  }
  if (isDataHoldingAFunction(declaration)) return { function: callee.getText(), reason: TRAIL_LOST_REASONS.pickedFromData };
  return undefined;
}

function isDataHoldingAFunction(declaration: Node): boolean {
  return (
    Node.isVariableDeclaration(declaration) ||
    Node.isBindingElement(declaration) ||
    Node.isPropertyAssignment(declaration) ||
    Node.isShorthandPropertyAssignment(declaration)
  );
}

function methodNameOf(declaration: Node, calleeText: string): string {
  const owner = declaration.getParent();
  return Node.isInterfaceDeclaration(owner) ? `${owner.getName()}.${declaration.getSymbol()?.getName()}` : calleeText;
}

function withoutWrappers(expression: Node): Node {
  if (Node.isNonNullExpression(expression) || Node.isParenthesizedExpression(expression)) return withoutWrappers(expression.getExpression());
  return expression;
}
