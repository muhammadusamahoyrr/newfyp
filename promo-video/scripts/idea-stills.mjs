// Contact sheet of chosen seconds from the idea sample, using one browser.
//   node scripts/idea-stills.mjs 1.4,2.6,3.6 [scale]   then: python scripts/idea-sheet.py out/sheet.jpg
import path from "node:path";
import fs from "node:fs";
import { openBrowser, renderStill, selectComposition } from "@remotion/renderer";
const [times, scale = "0.333"] = process.argv.slice(2);
const serveUrl = path.resolve("out/idea-bundle");
const chromiumOptions = { gl: "swangle" };
const browser = await openBrowser("chrome", { chromiumOptions });
const common = { serveUrl, puppeteerInstance: browser, chromiumOptions, inputProps: { voice: "sonia" } };
const dir = path.resolve("out/idea-st");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const T0 = Date.now();
const logo = await selectComposition({ ...common, id: "LogoCheck" });
await renderStill({ ...common, composition: logo, output: path.resolve("out/idea-logo-check.png"), scale: 0.6 });
const composition = await selectComposition({ ...common, id: "IdeaSample" });
const list = times.split(",").map(Number);
for (const [i, s] of list.entries()) {
  const a = Date.now();
  await renderStill({ ...common, composition, frame: Math.round(s * 30), output: path.join(dir, `${String(i).padStart(2, "0")}.png`), scale: Number(scale) });
  process.stdout.write(`${s}s:${Date.now() - a}ms `);
}
await browser.close({ silent: true });
console.log(`\ntotal ${Date.now() - T0}ms`);
