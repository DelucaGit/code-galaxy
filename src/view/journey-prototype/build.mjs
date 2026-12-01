import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const out = "dist/journey-prototype";
mkdirSync(out, { recursive: true });
await build({
  entryPoints: ["src/view/journey-prototype/main.ts"],
  outfile: `${out}/main.js`,
  bundle: true,
  format: "iife",
  target: "es2022",
  logLevel: "warning",
});
copyFileSync("src/view/journey-prototype/index.html", `${out}/index.html`);
console.log(`Open file:///${resolve(out, "index.html").replaceAll("\\", "/")}`);
