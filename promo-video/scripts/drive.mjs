// Drive a long-lived headless Chrome step by step (for exploring/scripting clips).
//   node scripts/drive.mjs launch                 start Chrome on port 9333 (keeps running)
//   node scripts/drive.mjs login "<label>"        log in (fresh context state) as that account
//   node scripts/drive.mjs run <file.mjs>         run `export default async (page, h) => {}` on the open page
//   node scripts/drive.mjs shot <name>            screenshot to out/peek-<name>.png
//   node scripts/drive.mjs text                   print visible buttons/links/inputs (for selectors)
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as h from "./recorder.mjs";

const PORT = 9333;
const [cmd, arg] = process.argv.slice(2);

if (cmd === "launch") {
  const dir = path.join(h.ROOT, "out", "chrome-profile");
  fs.mkdirSync(dir, { recursive: true });
  const p = spawn(
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    [
      "--headless=new",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${dir}`,
      "--window-size=1920,1080",
      "--hide-scrollbars",
      "--force-color-profile=srgb",
      "--no-first-run",
      "about:blank",
    ],
    { detached: true, stdio: "ignore" },
  );
  p.unref();
  console.log("chrome pid", p.pid);
  process.exit(0);
}

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const context = browser.contexts()[0];
let page = context.pages()[0] ?? (await context.newPage());
await page.setViewportSize({ width: 1920, height: 1080 });
page.setDefaultTimeout(30000);

try {
  if (cmd === "login") {
    await context.clearCookies();
    await page.goto(h.APP + "/login");
    await page.evaluate(() => localStorage.clear());
    await h.login(page, arg);
    console.log("at", page.url());
  } else if (cmd === "run") {
    const mod = await import(pathToFileURL(path.resolve(arg)).href + "?t=" + Date.now());
    const r = await mod.default(page, h);
    if (r !== undefined) console.log(typeof r === "string" ? r : JSON.stringify(r, null, 1));
    console.log("at", page.url());
  } else if (cmd === "shot") {
    console.log(await h.peek(page, arg));
  } else if (cmd === "text") {
    const items = await page.evaluate(() =>
      [...document.querySelectorAll("button, a, input, textarea, [role=button], [role=tab]")]
        .filter((e) => e.offsetParent !== null)
        .map((e) => {
          const r = e.getBoundingClientRect();
          const t = (e.innerText || e.getAttribute("aria-label") || e.getAttribute("placeholder") || e.value || "").trim().replace(/\s+/g, " ");
          return `${e.tagName.toLowerCase()} @${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} "${t.slice(0, 70)}"`;
        }),
    );
    console.log(items.join("\n"));
  }
} finally {
  await browser.close().catch(() => {}); // disconnects only; Chrome keeps running
}
