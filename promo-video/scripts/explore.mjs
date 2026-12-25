// Usage: node scripts/explore.mjs "<account label>" /path1 /path2 ...
// Logs in and saves a screenshot of each path to out/peek-*.png (for scripting clips).
import { APP, login, openBrowser, peek, sleep } from "./recorder.mjs";

const [label, ...paths] = process.argv.slice(2);
const { browser, page } = await openBrowser();
try {
  await login(page, label);
  console.log("landed on", new URL(page.url()).pathname);
  await sleep(2500);
  await peek(page, "landing");
  for (const p of paths) {
    await page.goto(APP + p, { waitUntil: "networkidle" }).catch(() => {});
    await sleep(3000);
    const name = p.replace(/[^a-z0-9]+/gi, "_") || "root";
    await peek(page, name);
    console.log("peeked", p, "->", new URL(page.url()).pathname);
  }
} finally {
  await browser.close();
}
