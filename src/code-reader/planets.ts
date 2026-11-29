import { Node, type SourceFile } from "ts-morph";
import type { Planet, PlanetKind } from "../galaxy.js";
import { shorten, typeLabelOf } from "./data-flow.js";

/** A star's planets: everything the file exports, each with its kind and type. */
export function planetsOf(file: SourceFile): Planet[] {
  const planets: Planet[] = [];
  for (const [exportName, declarations] of file.getExportedDeclarations()) {
    const declaration = declarations[0];
    if (!declaration) continue;
    const name = exportName === "default" ? (nameNodeOf(declaration)?.getText() ?? "default") : exportName;
    planets.push({ name, kind: kindOf(declaration, name), type: typeOfPlanet(declaration) });
  }
  return planets;
}

function kindOf(declaration: Node, name: string): PlanetKind {
  const functionKind: PlanetKind = /^[A-Z]/.test(name) ? "component" : "function";
  if (Node.isFunctionDeclaration(declaration)) return functionKind;
  if (Node.isInterfaceDeclaration(declaration) || Node.isTypeAliasDeclaration(declaration)) return "type";
  if (Node.isClassDeclaration(declaration)) return "class";
  if (Node.isEnumDeclaration(declaration)) return "enum";
  const type = declaration.getType();
  return type.getCallSignatures().length > 0 && type.getConstructSignatures().length === 0 ? functionKind : "variable";
}

function typeOfPlanet(declaration: Node): string {
  if (Node.isTypeAliasDeclaration(declaration)) return shorten(oneLine(declaration.getTypeNode()?.getText() ?? "type"));
  if (Node.isInterfaceDeclaration(declaration)) {
    return shorten(`{ ${declaration.getMembers().map((member) => oneLine(member.getText()).replace(/[;,]$/, "")).join("; ")} }`);
  }
  if (Node.isClassDeclaration(declaration)) return "class";
  if (Node.isEnumDeclaration(declaration)) return shorten(declaration.getMembers().map((member) => member.getName()).join(" | "));
  const nameNode = nameNodeOf(declaration);
  return nameNode ? typeLabelOf(nameNode) : shorten(oneLine(declaration.getType().getText(declaration)));
}

function nameNodeOf(declaration: Node): Node | undefined {
  if (
    Node.isFunctionDeclaration(declaration) ||
    Node.isVariableDeclaration(declaration) ||
    Node.isClassDeclaration(declaration) ||
    Node.isInterfaceDeclaration(declaration) ||
    Node.isTypeAliasDeclaration(declaration) ||
    Node.isEnumDeclaration(declaration)
  ) {
    return declaration.getNameNode();
  }
  return undefined;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
