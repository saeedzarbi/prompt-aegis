// Bundles the extension into ./dist. Load that folder via chrome://extensions -> "Load unpacked".
import { build } from "esbuild";
import { copyFile, mkdir, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });

await build({
  entryPoints: { content: "src/content/index.ts", popup: "src/popup/popup.ts" },
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome110",
  minify: false, // keep output readable: auditability matters more than size
  sourcemap: false,
  logLevel: "info",
});

await copyFile("manifest.json", "dist/manifest.json");
await copyFile("src/popup/index.html", "dist/popup.html");
await copyFile("src/popup/popup.css", "dist/popup.css");
console.log("Built extension in ./dist");
