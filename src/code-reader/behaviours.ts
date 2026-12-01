import {
  Node,
  SyntaxKind,
  type CallExpression,
  type NoSubstitutionTemplateLiteral,
  type SourceFile,
  type StringLiteral,
  type Symbol as MorphSymbol,
} from "ts-morph";
import type { Behaviour } from "../galaxy.js";

const TEST_CASE_FUNCTIONS = new Set(["it", "test"]);

const TEST_SUPPORT_FOLDER = /(^|\/)(tests?|__tests__|__mocks__|mocks|__fixtures__|fixtures)\//;
const TEST_SUPPORT_FILE = /\.(mocks?|fixtures?)\.[^/]+$/;

export function isTestSupport(starId: string): boolean {
  return TEST_SUPPORT_FOLDER.test(starId) || TEST_SUPPORT_FILE.test(starId);
}

type TestCase = { name: string; body: Node };

type CalledFunction = { name: string; star: string };

export function behavioursFoundThroughTests(
  testStars: SourceFile[],
  appStarOf: (file: SourceFile) => string | undefined,
): Behaviour[] {
  const behaviours = new Map<string, Behaviour>();
  for (const testCase of testStars.flatMap(testCasesIn)) {
    for (const called of appFunctionsCalledBy(testCase, appStarOf)) {
      const key = `${called.star}#${called.name}`;
      const behaviour = behaviours.get(key) ?? { ...called, tests: [] };
      behaviours.set(key, behaviour);
      if (!behaviour.tests.includes(testCase.name)) behaviour.tests.push(testCase.name);
    }
  }
  return [...behaviours.values()];
}

function testCasesIn(testStar: SourceFile): TestCase[] {
  return testStar.getDescendantsOfKind(SyntaxKind.CallExpression).flatMap((call) => {
    if (!isTestCaseCall(call)) return [];
    const [nameArgument] = call.getArguments();
    const body = call.getArguments().find((argument) => Node.isArrowFunction(argument) || Node.isFunctionExpression(argument));
    if (!body || !isLiteralName(nameArgument)) return [];
    return [{ name: nameArgument.getLiteralText(), body }];
  });
}

function isLiteralName(argument: Node | undefined): argument is StringLiteral | NoSubstitutionTemplateLiteral {
  return Node.isStringLiteral(argument) || Node.isNoSubstitutionTemplateLiteral(argument);
}

function isTestCaseCall(call: CallExpression): boolean {
  const callee = call.getExpression();
  if (Node.isIdentifier(callee)) return TEST_CASE_FUNCTIONS.has(callee.getText());
  if (Node.isPropertyAccessExpression(callee)) {
    const base = callee.getExpression();
    return Node.isIdentifier(base) && TEST_CASE_FUNCTIONS.has(base.getText()) && callee.getName() !== "each";
  }
  return false;
}

function appFunctionsCalledBy(testCase: TestCase, appStarOf: (file: SourceFile) => string | undefined): CalledFunction[] {
  return testCase.body.getDescendantsOfKind(SyntaxKind.CallExpression).flatMap((call) => {
    const declaration = declarationOfCallee(call);
    if (!declaration) return [];
    const star = appStarOf(declaration.getSourceFile());
    const name = functionNameOf(declaration);
    return star === undefined || name === undefined ? [] : [{ name, star }];
  });
}

function declarationOfCallee(call: CallExpression): Node | undefined {
  const callee = call.getExpression();
  const nameNode = Node.isPropertyAccessExpression(callee) ? callee.getNameNode() : callee;
  if (!Node.isIdentifier(nameNode)) return undefined;
  const symbol = originalSymbol(nameNode.getSymbol());
  return symbol?.getDeclarations().find((declaration) => functionNameOf(declaration) !== undefined);
}

function originalSymbol(symbol: MorphSymbol | undefined): MorphSymbol | undefined {
  return symbol?.isAlias() ? symbol.getAliasedSymbol() : symbol;
}

function functionNameOf(declaration: Node): string | undefined {
  if (Node.isFunctionDeclaration(declaration)) return declaration.getName();
  if (Node.isMethodDeclaration(declaration)) {
    const owner = declaration.getParent();
    const ownerName = Node.isClassDeclaration(owner) ? owner.getName() : undefined;
    return ownerName ? `${ownerName}.${declaration.getName()}` : declaration.getName();
  }
  if (Node.isVariableDeclaration(declaration)) {
    const initializer = declaration.getInitializer();
    const isFunction = Node.isArrowFunction(initializer) || Node.isFunctionExpression(initializer);
    return isFunction ? declaration.getName() : undefined;
  }
  return undefined;
}
