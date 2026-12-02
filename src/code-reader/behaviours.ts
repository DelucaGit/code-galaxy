import {
  Node,
  SyntaxKind,
  type CallExpression,
  type NoSubstitutionTemplateLiteral,
  type SourceFile,
  type StringLiteral,
  type Symbol as MorphSymbol,
} from "ts-morph";
import { callsIntoAnotherStar, type Behaviour, type Branch, type Step } from "../galaxy.js";
import { branchOf } from "./branches.js";
import { stepDataOf } from "./data-flow.js";
import { stopAtAMethodWithSeveralVersions, stopWhereTheTrailIsLost, type NeighbourGalaxyOf, type TrailLostRules } from "./trail-lost.js";

const TEST_CASE_FUNCTIONS = new Set(["it", "test"]);

const TEST_GROUP_FUNCTIONS = new Set(["describe", "suite"]);

const MODIFIERS_THAT_DO_NOT_RUN_THE_TEST = new Set(["each", "skip", "todo"]);

const SKIPPED_TEST_FUNCTIONS = new Set(["xit", "xtest", "xdescribe"]);

const TEST_SUPPORT_FOLDER = /(^|\/)(tests?|__tests__|__mocks__|mocks|__fixtures__|fixtures)\//;
const TEST_SUPPORT_FILE = /\.(mocks?|fixtures?)\.[^/]+$/;

const MAX_JOURNEY_SIZE = 1000;

const ROOM_FOR_A_CALL_AND_ITS_RETURN = 2;

const ARRAY_METHODS_THAT_REPEAT = new Set([
  "map",
  "flatMap",
  "forEach",
  "filter",
  "reduce",
  "reduceRight",
  "some",
  "every",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "sort",
]);

export function isTestSupport(starId: string): boolean {
  return TEST_SUPPORT_FOLDER.test(starId) || TEST_SUPPORT_FILE.test(starId);
}

type TestCase = { name: string; body: Node };

type CalledFunction = { name: string; star: string; declaration: Node };

type AppStarOf = (file: SourceFile) => string | undefined;

export function behavioursFoundThroughTests(
  testStars: SourceFile[],
  appStarOf: AppStarOf,
  neighbourGalaxyOf: NeighbourGalaxyOf,
): Behaviour[] {
  const rules = trailLostRules(appStarOf, neighbourGalaxyOf);
  const behaviours = new Map<string, Behaviour>();
  for (const testCase of testStars.flatMap(testCasesIn)) {
    for (const called of appFunctionsReachedBy(testCase.body, appStarOf, new Set())) {
      const key = `${called.star}#${called.name}`;
      const behaviour = behaviours.get(key) ?? {
        name: called.name,
        star: called.star,
        tests: [],
        ...journeyThrough(called.declaration, callsIn(called.declaration), called.star, rules),
      };
      behaviours.set(key, behaviour);
      if (!behaviour.tests.includes(testCase.name)) behaviour.tests.push(testCase.name);
    }
  }
  return largestJourneyFirst([...behaviours.values()]);
}

function testCasesIn(testStar: SourceFile): TestCase[] {
  return callsIn(testStar).flatMap((call) => {
    if (!isTestCaseCall(call) || isInsideASkippedGroup(call)) return [];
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
    return Node.isIdentifier(base) && TEST_CASE_FUNCTIONS.has(base.getText()) && !MODIFIERS_THAT_DO_NOT_RUN_THE_TEST.has(callee.getName());
  }
  return false;
}

function isInsideASkippedGroup(call: CallExpression): boolean {
  return call.getAncestors().some((ancestor) => Node.isCallExpression(ancestor) && isSkippedGroupCall(ancestor));
}

function isSkippedGroupCall(call: CallExpression): boolean {
  const callee = call.getExpression();
  if (Node.isIdentifier(callee)) return SKIPPED_TEST_FUNCTIONS.has(callee.getText());
  if (!Node.isPropertyAccessExpression(callee)) return false;
  const base = callee.getExpression();
  return Node.isIdentifier(base) && TEST_GROUP_FUNCTIONS.has(base.getText()) && MODIFIERS_THAT_DO_NOT_RUN_THE_TEST.has(callee.getName());
}

function appFunctionsReachedBy(body: Node, appStarOf: AppStarOf, followedHelpers: Set<Node>): CalledFunction[] {
  return callsIn(body).flatMap((call) => {
    const declaration = declarationOfCallee(call);
    if (!declaration) return [];
    if (declaration.getSourceFile() === body.getSourceFile()) {
      if (followedHelpers.has(declaration)) return [];
      followedHelpers.add(declaration);
      return appFunctionsReachedBy(declaration, appStarOf, followedHelpers);
    }
    const star = appStarOf(declaration.getSourceFile());
    const name = functionNameOf(declaration);
    return star === undefined || name === undefined ? [] : [{ name, star, declaration }];
  });
}

export function behavioursFoundThroughEntryPoints(
  entryPoints: SourceFile[],
  appStarOf: AppStarOf,
  neighbourGalaxyOf: NeighbourGalaxyOf,
): Behaviour[] {
  const rules = trailLostRules(appStarOf, neighbourGalaxyOf);
  return largestJourneyFirst(
    entryPoints.flatMap((file) => {
      const star = appStarOf(file);
      if (star === undefined) return [];
      return [{ name: star, star, tests: [], ...journeyThrough(file, firstCallsOf(file), star, rules) }];
    }),
  );
}

function largestJourneyFirst(behaviours: Behaviour[]): Behaviour[] {
  return behaviours.sort((a, b) => callsIntoAnotherStar(b.journey) - callsIntoAnotherStar(a.journey));
}

function firstCallsOf(entryPoint: SourceFile): CallExpression[] {
  const callsWhenLoaded = callsOutsideFunctionsIn(entryPoint);
  return callsWhenLoaded.length > 0 ? callsWhenLoaded : exportedFunctionsOf(entryPoint).flatMap(callsIn);
}

function exportedFunctionsOf(file: SourceFile): Node[] {
  return [...file.getExportedDeclarations().values()]
    .flat()
    .filter((declaration) => declaration.getSourceFile() === file && isFunction(declaration))
    .sort((a, b) => a.getStart() - b.getStart());
}

function isFunction(declaration: Node): boolean {
  if (Node.isFunctionDeclaration(declaration)) return true;
  if (!Node.isVariableDeclaration(declaration)) return false;
  const initializer = declaration.getInitializer();
  return Node.isArrowFunction(initializer) || Node.isFunctionExpression(initializer);
}

function callsOutsideFunctionsIn(file: SourceFile): CallExpression[] {
  return callsIn(file).filter((call) => !call.getFirstAncestor((ancestor) => Node.isFunctionLikeDeclaration(ancestor)));
}

function trailLostRules(appStarOf: AppStarOf, neighbourGalaxyOf: NeighbourGalaxyOf): TrailLostRules {
  return { appStarOf, neighbourGalaxyOf, appFunctionNameOf: (expression) => appFunctionNameOf(expression, appStarOf) };
}

function appFunctionNameOf(expression: Node, appStarOf: AppStarOf): string | undefined {
  if (!Node.isIdentifier(expression)) return undefined;
  const declaration = originalSymbol(expression.getSymbol())?.getDeclarations().find((found) => functionNameOf(found) !== undefined);
  return declaration && appStarOf(declaration.getSourceFile()) !== undefined ? functionNameOf(declaration) : undefined;
}

type JourneyWithFoldedCalls = Pick<Behaviour, "journey" | "foldedCalls">;

function journeyThrough(start: Node, firstCalls: CallExpression[], firstStar: string, rules: TrailLostRules): JourneyWithFoldedCalls {
  const { appStarOf } = rules;
  const steps: Step[] = [];
  const foldedIntoFirstStar: string[] = [];
  const onTheWay = new Set<Node>([start]);
  let roomLeft = MAX_JOURNEY_SIZE;
  const walk = (calls: CallExpression[], here: string, foldedHere: string[], branchSoFar?: Branch) => {
    for (const call of calls) {
      if (roomLeft < ROOM_FOR_A_CALL_AND_ITS_RETURN) break;
      const target = appFunctionCalledBy(call, appStarOf);
      const branch = branchOf(call, here) ?? branchSoFar;
      const stop = target
        ? stopAtAMethodWithSeveralVersions(call, target.declaration, target.name, here)
        : stopWhereTheTrailIsLost(call, here, rules);
      if (stop) {
        steps.push({ ...stop, ...(branch && { branch }) });
        roomLeft--;
      }
      if (stop || !target) continue;
      const { declaration: called, star: there, name } = target;
      const step = there === here ? undefined : stepBetween(here, there, name, call, called, branch);
      if (step) steps.push(step);
      else foldedHere.push(name);
      roomLeft -= step ? ROOM_FOR_A_CALL_AND_ITS_RETURN : 1;
      if (!onTheWay.has(called)) {
        const foldedInCalledStar = step ? [] : foldedHere;
        onTheWay.add(called);
        walk(callsIn(called), there, foldedInCalledStar, branch);
        onTheWay.delete(called);
        if (step) Object.assign(step, withFoldedCalls(foldedInCalledStar));
      }
      if (step) steps.push(returnFrom(step));
    }
  };
  walk(firstCalls, firstStar, foldedIntoFirstStar);
  return { journey: steps, ...withFoldedCalls(foldedIntoFirstStar) };
}

function appFunctionCalledBy(call: CallExpression, appStarOf: AppStarOf): CalledFunction | undefined {
  const declaration = declarationOfCallee(call);
  const star = declaration && appStarOf(declaration.getSourceFile());
  return declaration && star !== undefined ? { declaration, star, name: functionNameOf(declaration)! } : undefined;
}

function stepBetween(here: string, there: string, name: string, call: CallExpression, called: Node, branch: Branch | undefined): Step {
  const data = stepDataOf(called);
  return {
    from: here,
    to: there,
    function: name,
    line: call.getStartLineNumber(),
    ...(data && { data }),
    ...(runsInALoop(call) && { repeated: true }),
    ...(branch && { branch }),
  };
}

function returnFrom({ from, to, function: name, line, data, repeated, branch }: Step): Step {
  return { from: to, to: from, function: name, line, ...(data && { data }), ...(repeated && { repeated }), ...(branch && { branch }), returns: true };
}

function withFoldedCalls(foldedCalls: string[]): { foldedCalls?: string[] } {
  return foldedCalls.length > 0 ? { foldedCalls } : {};
}

function runsInALoop(call: CallExpression): boolean {
  let inside: Node = call;
  for (let around = call.getParent(); around; inside = around, around = around.getParent()) {
    if (Node.isIterationStatement(around) && around.getStatement() === inside) return true;
    if (Node.isArrowFunction(around) || Node.isFunctionExpression(around)) return isHandedToAnArrayMethod(around);
    if (Node.isFunctionLikeDeclaration(around)) return false;
  }
  return false;
}

function isHandedToAnArrayMethod(callback: Node): boolean {
  const call = callback.getParent();
  if (!Node.isCallExpression(call) || !call.getArguments().includes(callback)) return false;
  const callee = call.getExpression();
  return Node.isPropertyAccessExpression(callee) && ARRAY_METHODS_THAT_REPEAT.has(callee.getName());
}

function callsIn(node: Node): CallExpression[] {
  return node.getDescendantsOfKind(SyntaxKind.CallExpression);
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
  if (Node.isVariableDeclaration(declaration)) return isFunction(declaration) ? declaration.getName() : undefined;
  return undefined;
}
