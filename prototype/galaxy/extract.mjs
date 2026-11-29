// PROTOTYPE, throwaway. Reads a TS/JS codebase with ts-morph and writes data.js for the prototype.
// Run: node extract.mjs "<path to project>"
import { Project, Node } from "ts-morph";
import path from "node:path";
import fs from "node:fs";

const root = path.resolve(process.argv[2] ?? ".");
const rel = (p) => path.relative(root, p).split(path.sep).join("/");
const project = new Project({
  tsConfigFilePath: path.join(root, "tsconfig.json"),
  compilerOptions: { allowJs: true },
});
const checker = project.getTypeChecker();
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const mainEntry = pkg.main ? rel(path.resolve(root, pkg.main)) : null;

const isOwn = (f) => {
  const p = f.getFilePath();
  return p.startsWith(root.split(path.sep).join("/")) && !p.includes("/node_modules/") && !f.isDeclarationFile() && !p.includes("/.next/");
};
const files = project.getSourceFiles().filter(isOwn);

const kindOf = (d) =>
  Node.isFunctionDeclaration(d) ? (/^[A-Z]/.test(d.getName() ?? "") ? "component" : "function")
  : Node.isInterfaceDeclaration(d) || Node.isTypeAliasDeclaration(d) ? "type"
  : Node.isClassDeclaration(d) ? "class"
  : Node.isVariableDeclaration(d) ? (/^[A-Z]/.test(d.getName()) && d.getType().getCallSignatures().length ? "component" : d.getType().getCallSignatures().length ? "function" : "variable")
  : Node.isEnumDeclaration(d) ? "enum" : "other";

const sigText = (type, at) => {
  const sig = type.getCallSignatures()[0];
  if (!sig) return checker.getTypeText(type, at);
  const ps = sig.getParameters().map((p) => `${p.getName()}: ${checker.getTypeText(p.getTypeAtLocation(at), at)}`);
  return `(${ps.join(", ")}) => ${checker.getTypeText(sig.getReturnType(), at)}`;
};
const importedType = (n) => {
  const sym = n.getNameNode().getSymbol();
  const real = sym?.getAliasedSymbol() ?? sym;
  const d = real?.getDeclarations()[0];
  if (!d) return "?";
  if (Node.isInterfaceDeclaration(d) || Node.isTypeAliasDeclaration(d)) return "type";
  if (Node.isSourceFile(d)) return "module";
  try { return sigText(d.getType(), d); } catch { return "?"; }
};
const short = (t) => (t.length > 80 ? t.slice(0, 77) + "…" : t);
const nodes = new Map();
const links = [];
const pkgName = (spec) => (spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);

for (const f of files) {
  const id = rel(f.getFilePath());
  const isTest = /\.(test|spec)\.[jt]sx?$/.test(id) || id.includes("__tests__/");
  const isStart = id === mainEntry || /(^|\/)app\/(.*\/)?(page|layout|route|loading|error|not-found)\.[jt]sx?$/.test(id) || /^(src\/)?middleware\.[jt]s$/.test(id) || id === "App.tsx";
  const planets = [];
  for (const [name, decls] of f.getExportedDeclarations()) {
    const d = decls[0];
    planets.push({ name, kind: kindOf(d), type: short(sigText(d.getType(), d)) });
  }
  nodes.set(id, {
    id, folder: id.includes("/") ? id.split("/").slice(0, -1).join("/") : "(root)",
    kind: isTest ? "test" : isStart ? "start" : "star", planets, alsoUses: [],
  });
}

for (const f of files) {
  const from = rel(f.getFilePath());
  for (const imp of f.getImportDeclarations()) {
    const spec = imp.getModuleSpecifierValue();
    const target = imp.getModuleSpecifierSourceFile();
    const names = imp.getNamedImports().map((n) => {
      return `${n.getName()}: ${short(importedType(n))}`;
    });
    const def = imp.getDefaultImport();
    if (def) names.unshift(`${def.getText()} (default)`);
    if (/\.(css|png|jpe?g|svg|json|ttf|otf)$/.test(spec)) { nodes.get(from).alsoUses.push(spec); continue; }
    if (target && isOwn(target)) {
      links.push({ source: from, target: rel(target.getFilePath()), names });
    } else if (!spec.startsWith(".") && !spec.startsWith("node:")) {
      const p = pkgName(spec);
      const pid = "pkg:" + p;
      if (!nodes.has(pid)) nodes.set(pid, { id: pid, folder: "(package)", kind: "package", planets: [], alsoUses: [] });
      const pn = nodes.get(pid);
      for (const n of imp.getNamedImports()) if (!pn.planets.some((x) => x.name === n.getName())) pn.planets.push({ name: n.getName(), kind: "import", type: "" });
      links.push({ source: from, target: pid, names });
    }
  }
}

const data = { project: path.basename(path.dirname(root)) + "/" + path.basename(root), nodes: [...nodes.values()], links };
fs.writeFileSync(new URL("./data.js", import.meta.url), "window.GALAXY_DATA = " + JSON.stringify(data) + ";\n");
const c = (k) => data.nodes.filter((n) => n.kind === k).length;
console.log(`stars ${c("star")}, entry points ${c("start")}, test stars ${c("test")}, neighbour galaxies ${c("package")}, connections ${links.length}`);
