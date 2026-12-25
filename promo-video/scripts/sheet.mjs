// Contact sheet of a clip with timestamps: node scripts/sheet.mjs client-intake 6 4 [from] [to]
import { chromium } from "playwright-core";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./recorder.mjs";

const [name, c = "4", r = "3", from, to] = process.argv.slice(2);
const times = process.env.T;
const b = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const p = await b.newPage({ viewport: { width: 1920, height: 960 } });
const v = pathToFileURL(path.join(ROOT, "public/footage", name + ".mp4")).href;
const u = pathToFileURL(path.join(ROOT, "scripts/sheet.html")).href + `?v=${encodeURIComponent(v)}&c=${c}&r=${r}` + (from ? `&from=${from}&to=${to}` : "") + (times ? `&t=${times}` : "");
await p.goto(u);
await p.waitForFunction("window.done === true", null, { timeout: 120000 });
const out = path.join(ROOT, "out", `sheet-${name}${times ? "-t" : from ? "-" + from : ""}.jpg`);
await p.screenshot({ path: out, type: "jpeg", quality: 80 });
console.log(out);
await b.close();
