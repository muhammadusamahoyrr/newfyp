// Records the real running app (light theme, 1920x1080) into promo-video/public/footage/.
// Frames come from Chrome's screencast at full resolution and are encoded with
// Remotion's bundled ffmpeg into constant-30fps H.264 (sharper than Playwright's VP8 video).
//
// Credentials are read from the local demo-accounts.txt inside this process and
// are never printed.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "..");
export const FOOTAGE = path.join(ROOT, "public", "footage");
export const APP = process.env.APP_URL || "http://localhost:3001";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const FFMPEG = path.join(ROOT, "node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe");
const ACCOUNTS = "C:/Users/The Laptop Hut/Documents/AttorneyAI demo documents/demo-accounts.txt";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function account(label) {
  const line = fs
    .readFileSync(ACCOUNTS, "utf8")
    .split(/\r?\n/)
    .find((l) => l.toLowerCase().startsWith(label.toLowerCase() + ":"));
  if (!line) throw new Error(`No account line "${label}"`);
  const [email, password] = line.slice(line.indexOf(":") + 1).trim().split(/\s*\/\s*/);
  return { email, password };
}

// A visible pointer: headless screencasts have no cursor, so clicks would look like magic.
const CURSOR_SCRIPT = `
(() => {
  if (window.__promoCursor) return; window.__promoCursor = true;
  const add = () => {
    const c = document.createElement('div');
    c.id = '__promo_cursor';
    c.style.cssText = 'position:fixed;left:-40px;top:-40px;width:22px;height:22px;z-index:2147483647;pointer-events:none;transition:transform .12s ease';
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2 L3 18 L7.5 13.8 L10.6 20.4 L13.4 19.1 L10.3 12.6 L16.6 12.6 Z" fill="#1A2E35" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    document.addEventListener('mousemove', e => { c.style.left = e.clientX - 3 + 'px'; c.style.top = e.clientY - 2 + 'px'; }, true);
    document.addEventListener('mousedown', e => {
      c.style.transform = 'scale(.85)';
      const r = document.createElement('div');
      r.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border-radius:50%;border:2px solid #078F80;width:10px;height:10px;left:'+(e.clientX-5)+'px;top:'+(e.clientY-5)+'px;transition:all .45s ease-out;opacity:.9';
      document.documentElement.appendChild(r);
      requestAnimationFrame(() => { r.style.width='44px'; r.style.height='44px'; r.style.left=(e.clientX-22)+'px'; r.style.top=(e.clientY-22)+'px'; r.style.opacity='0'; });
      setTimeout(() => r.remove(), 500);
    }, true);
    document.addEventListener('mouseup', () => { c.style.transform = 'scale(1)'; }, true);
  };
  if (document.documentElement) add(); else document.addEventListener('DOMContentLoaded', add);
})();`;

export async function openBrowser() {
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--hide-scrollbars", "--force-color-profile=srgb", "--disable-features=Translate"],
  });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    colorScheme: "light",
    locale: "en-US",
  });
  await context.addInitScript(CURSOR_SCRIPT);
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  return { browser, context, page };
}

/** Smooth, human-speed pointer move then click. */
export async function glideClick(page, locator, { pause = 350 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("element not visible");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y, { steps: 22 });
  await sleep(pause);
  await page.mouse.down();
  await sleep(70);
  await page.mouse.up();
}

export async function glideTo(page, locator) {
  const box = await locator.boundingBox({ timeout: 5000 }).catch(() => null);
  if (!box) console.warn("glideTo: target not found, skipped");
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 22 });
}

/** Type like a person (visible typing). */
export async function typeSlow(page, locator, text, delay = 45) {
  await glideClick(page, locator);
  await page.keyboard.type(text, { delay });
}

export async function login(page, label) {
  const { email, password } = account(label);
  await page.goto(APP + "/login", { waitUntil: "networkidle" });
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 });
  await page.waitForLoadState("networkidle").catch(() => {});
}

/**
 * Start capturing. Returns stop(name), which encodes public/footage/<name>.mp4 and
 * writes public/footage/<name>.json beside it:
 *   { duration, routes: [{t, path}], fast: [{from, to, speed}], marks: {label: t} }
 * (all times in seconds of the OUTPUT video).
 *
 *   stop.speed(6)   from now on play 6x faster (AI waits); stop.speed(1) = real time again.
 *                   The film shows a "sped up" badge over these parts, so nothing is hidden.
 *   stop.mark("x")  remember when something happens (for labels and callouts).
 */
export async function startRecording(page) {
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", async (f) => {
    frames.push({ data: f.data, t: f.metadata.timestamp });
    try {
      await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId });
    } catch {}
  });
  const now = () => Date.now() / 1000;
  const t0 = now();
  const speeds = [{ w: t0, k: 1 }];
  const marks = [];
  const routes = [{ w: t0, path: new URL(page.url()).pathname }];
  const onNav = (fr) => {
    if (fr !== page.mainFrame()) return;
    const p = new URL(fr.url()).pathname;
    if (routes[routes.length - 1].path !== p) routes.push({ w: now(), path: p });
  };
  page.on("framenavigated", onNav);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });

  // wall-clock seconds -> output seconds (each segment plays at 1/k)
  const outAt = (w) => {
    let out = 0;
    for (let i = 0; i < speeds.length; i++) {
      const a = speeds[i].w;
      const b = i + 1 < speeds.length ? speeds[i + 1].w : Infinity;
      if (w <= a) break;
      out += (Math.min(w, b) - a) / speeds[i].k;
    }
    return out;
  };

  const stop = async function stop(name) {
    const tEnd = now();
    page.off("framenavigated", onNav);
    await cdp.send("Page.stopScreencast").catch(() => {});
    if (!frames.length) throw new Error("no frames captured");
    const start = Math.min(t0, frames[0].t);
    const rel = (w) => outAt(w) - outAt(start);
    const dir = fs.mkdtempSync(path.join(ROOT, "out", "rec-"));
    // Keep at most one frame per 1/30 s of OUTPUT time (sped-up parts would otherwise
    // pile up sub-frame durations and drift the video away from the marks).
    const kept = [];
    for (const f of frames) {
      const s = Math.max(0, rel(f.t));
      if (!kept.length || s >= kept[kept.length - 1].s + 1 / 30) kept.push({ f, s });
      else kept[kept.length - 1].f = f; // newest picture for this slot
    }
    const endS = rel(tEnd);
    const lines = [];
    let lastFile = "";
    kept.forEach((k, i) => {
      const file = path.join(dir, `f${String(i).padStart(6, "0")}.jpg`);
      fs.writeFileSync(file, Buffer.from(k.f.data, "base64"));
      const next = i + 1 < kept.length ? kept[i + 1].s : endS;
      lastFile = file.replace(/\\/g, "/");
      lines.push(`file '${lastFile}'`, `duration ${Math.max(1 / 30, next - k.s).toFixed(4)}`);
    });
    lines.push(`file '${lastFile}'`);
    fs.writeFileSync(path.join(dir, "list.txt"), lines.join("\n"));
    fs.mkdirSync(FOOTAGE, { recursive: true });
    const out = path.join(FOOTAGE, `${name}.mp4`);
    execFileSync(FFMPEG, [
      "-y", "-loglevel", "error",
      "-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"),
      "-r", "30", "-fps_mode", "cfr", "-pix_fmt", "yuv420p",
      "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-movflags", "+faststart",
      out,
    ]);
    fs.rmSync(dir, { recursive: true, force: true });
    const r2 = (x) => Math.round(x * 100) / 100;
    const fast = speeds
      .map((s, i) => ({ from: r2(rel(s.w)), to: r2(rel(i + 1 < speeds.length ? speeds[i + 1].w : tEnd)), speed: s.k }))
      .filter((s) => s.speed !== 1 && s.to > s.from);
    const meta = {
      duration: r2(rel(tEnd)),
      routes: routes.map((r) => ({ t: r2(Math.max(0, rel(r.w))), path: r.path })),
      fast,
      marks: Object.fromEntries(marks.map((m) => [m.label, r2(rel(m.w))])),
    };
    fs.writeFileSync(path.join(FOOTAGE, `${name}.json`), JSON.stringify(meta, null, 2));
    writeFootageIndex();
    console.log(`saved ${name}.mp4  (${frames.length} frames, ${meta.duration}s out, ${(tEnd - start).toFixed(1)}s real)`);
    console.log("marks " + JSON.stringify(meta.marks));
    return out;
  };
  stop.speed = (k) => speeds.push({ w: now(), k });
  stop.mark = (label) => marks.push({ label, w: now() });
  return stop;
}

/** Rebuild src/config/footageMeta.generated.ts from every public/footage/*.json. */
export function writeFootageIndex() {
  const metas = {};
  for (const f of fs.readdirSync(FOOTAGE).filter((x) => x.endsWith(".json")).sort()) {
    metas[`footage/${f.replace(/\.json$/, ".mp4")}`] = JSON.parse(fs.readFileSync(path.join(FOOTAGE, f), "utf8"));
  }
  const ts =
    "// GENERATED by scripts/recorder.mjs after each recording. Do not edit.\n" +
    'import type { FootageMeta } from "./footageMeta";\n\n' +
    `export const footageMeta: Record<string, FootageMeta> = ${JSON.stringify(metas, null, 2)};\n`;
  fs.writeFileSync(path.join(ROOT, "src", "config", "footageMeta.generated.ts"), ts);
}

/** Screenshot for exploring a page while scripting a clip. */
export async function peek(page, name) {
  const p = path.join(ROOT, "out", `peek-${name}.png`);
  await page.screenshot({ path: p });
  return p;
}
