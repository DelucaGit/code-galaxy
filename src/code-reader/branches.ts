import { Node, SyntaxKind, type CaseClause, type DefaultClause, type IfStatement } from "ts-morph";
import type { Branch } from "../galaxy.js";

type Path = { site: Node; path: number; condition: string };

export function branchOf(call: Node, star: string): Branch | undefined {
  let child = call;
  for (const ancestor of call.getAncestors()) {
    if (Node.isFunctionLikeDeclaration(ancestor) || Node.isSourceFile(ancestor)) return undefined;
    const path = pathTakenThrough(ancestor, child);
    if (path) return { star, line: path.site.getStartLineNumber(), path: path.path, condition: path.condition };
    child = ancestor;
  }
  return undefined;
}

function pathTakenThrough(site: Node, child: Node): Path | undefined {
  if (Node.isIfStatement(site)) return ifChainPath(site, child);
  if (Node.isConditionalExpression(site)) {
    if (child === site.getWhenTrue()) return { site, path: 0, condition: textOf(site.getCondition()) };
    if (child === site.getWhenFalse()) return { site, path: 1, condition: "else" };
  }
  if (Node.isCaseClause(site) || Node.isDefaultClause(site)) return switchPath(site, child);
  return undefined;
}

function ifChainPath(arm: IfStatement, child: Node): Path | undefined {
  let head = arm;
  let armIndex = 0;
  for (let parent = head.getParent(); Node.isIfStatement(parent) && parent.getElseStatement() === head; parent = head.getParent()) {
    head = parent;
    armIndex++;
  }
  if (child === arm.getThenStatement()) return { site: head, path: armIndex, condition: textOf(arm.getExpression()) };
  if (child === arm.getElseStatement()) return { site: head, path: armIndex + 1, condition: "else" };
  return undefined;
}

function switchPath(clause: CaseClause | DefaultClause, child: Node): Path | undefined {
  if (Node.isCaseClause(clause) && child === clause.getExpression()) return undefined;
  const caseBlock = clause.getParentIfKindOrThrow(SyntaxKind.CaseBlock);
  const site = caseBlock.getParentIfKindOrThrow(SyntaxKind.SwitchStatement);
  const condition = Node.isCaseClause(clause) ? `${textOf(site.getExpression())} === ${textOf(clause.getExpression())}` : "default";
  return { site, path: caseBlock.getClauses().indexOf(clause), condition };
}

function textOf(node: Node): string {
  return node.getText().replace(/\s+/g, " ");
}
