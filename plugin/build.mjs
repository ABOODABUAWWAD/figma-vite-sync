/**
 * Build the Weavlon Sync plugin bundles (WVL-40).
 *
 *   node plugin/build.mjs [--watch]
 *
 * Outputs plugin/dist/main.js (main thread, IIFE) and plugin/dist/ui.html
 * (UI bundle inlined into the html template — Figma requires a single file).
 */

import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, "dist");
mkdirSync(dist, { recursive: true });

const common = {
  bundle: true,
  format: "iife",
  target: "es2020",
  logLevel: "info",
  minify: false,
};

await build({
  ...common,
  entryPoints: [join(here, "src", "main.ts")],
  outfile: join(dist, "main.js"),
});

const ui = await build({
  ...common,
  entryPoints: [join(here, "src", "ui", "ui.ts")],
  write: false,
});

const js = ui.outputFiles[0].text;
const template = readFileSync(join(here, "src", "ui", "ui.html"), "utf8");
if (!template.includes("/*__UI_JS__*/")) {
  throw new Error("ui.html template is missing the /*__UI_JS__*/ placeholder");
}
writeFileSync(join(dist, "ui.html"), template.replace("/*__UI_JS__*/", () => js));
console.log("plugin/dist/ui.html written");
