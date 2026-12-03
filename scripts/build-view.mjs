// Bundles the galaxy view (three.js + 3d-force-graph included) into dist/view, so it works without a network.
import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("dist/view", { recursive: true });
await build({
  entryPoints: ["src/view/main.ts"],
  outfile: "dist/view/main.js",
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  logLevel: "warning",
});
copyFileSync("src/view/index.html", "dist/view/index.html");
