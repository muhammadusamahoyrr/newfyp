// Records the lawyer clips from the running app (LOCAL demo DB).
//   node scripts/record-lawyer.mjs journey|cases   (older: dashboard|appointments|research|drafting)
// research adds one conversation to the demo lawyer's history; drafting is not saved.
import path from "node:path";
import { APP, ROOT, glideClick, glideTo, login, openBrowser, sleep, startRecording, typeSlow } from "./recorder.mjs";

const LAWYER = "Demo lawyer (with data)";
const which = process.argv[2];
const btn = (page, re) => page.locator("button", { hasText: re }).first();

async function scrollBy(page, dy, steps = 18, at = [1150, 620]) {
  await page.mouse.move(at[0], at[1], { steps: 8 });
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, dy / steps);
    await sleep(30);
  }
}

/** Wait (fast-forwarded) until fn() is truthy. */
async function waitFast(stop, fn, { max = 300000, speed = 8 } = {}) {
  stop.speed(speed);
  const t0 = Date.now();
  try {
    while (Date.now() - t0 < max) {
      if (await fn().catch(() => false)) return true;
      await sleep(400);
    }
    throw new Error("waitFast timed out");
  } finally {
    stop.speed(1);
  }
}

const nav = (page, re) => page.locator("button", { hasText: re }).first();

const clips = {
  /**
   * Case management: the case list -> a client's case -> set the first hearing date
   * (the client is notified) -> documents and schedule. Writes the hearing to the LOCAL demo DB.
   */
  async cases(page) {
    await page.goto(APP + "/lawyer/cases", { waitUntil: "networkidle" });
    await sleep(2500);
    await page.mouse.move(900, 300);
    const stop = await startRecording(page);
    await sleep(1500);
    await glideTo(page, page.locator("text=This week in court").first());
    await sleep(1600);
    await glideTo(page, page.locator("text=Rent arrears").first());
    await sleep(800);
    await glideClick(page, page.locator("text=Recovery of loan").first());
    await page.waitForSelector("text=Set the first hearing date", { timeout: 30000 });
    stop.mark("case");
    await sleep(2200);
    await glideTo(page, page.locator("text=Case file").first());
    await sleep(1500);
    await glideTo(page, page.locator("text=Set the first hearing date").first());
    await sleep(1000);
    const date = page.locator("input[type=date]").first();
    await glideClick(page, date);
    await date.fill("2027-01-12");
    await sleep(900);
    await typeSlow(page, page.getByPlaceholder(/Civil Court Lahore/).first(), "Civil Court Lahore", 70);
    await sleep(700);
    stop.mark("save");
    await glideClick(page, btn(page, /^Save hearing$/));
    await sleep(3500);
    await page.screenshot({ path: path.join(ROOT, "out", "peek-lcases-saved.png") });
    await glideTo(page, page.locator("text=Hearing set").first());
    await sleep(1500);
    await glideClick(page, btn(page, /^Documents/));
    await sleep(2800);
    await glideClick(page, btn(page, /^Schedule/));
    await sleep(3000);
    await stop("lawyer-cases");
  },

  /**
   * The lawyer's day in one take, moving through the sidebar: dashboard -> appointments
   * (accept a real pending request) -> AI research -> AI drafting. Accepting changes the
   * LOCAL demo DB; the draft is not saved.
   */
  async journey(page) {
    await page.goto(APP + "/lawyer", { waitUntil: "networkidle" });
    await sleep(2500);
    await page.mouse.move(900, 300);
    const stop = await startRecording(page);
    await sleep(1500);

    // Dashboard
    stop.mark("dashboard");
    await glideTo(page, page.locator("text=REVIEW REQUESTS").first());
    await sleep(1300);
    await scrollBy(page, 420, 24);
    await sleep(1800);
    await scrollBy(page, -420, 20);
    await sleep(500);

    // Appointments: accept the pending request
    await glideClick(page, nav(page, /^2\.\s*Appointments/));
    await page.waitForLoadState("networkidle").catch(() => {});
    await sleep(2200);
    stop.mark("appointments");
    await glideTo(page, page.locator("text=PENDING REQUESTS").first());
    await sleep(1300);
    await glideClick(page, btn(page, /Answer appointment requests/));
    await sleep(2200);
    await glideTo(page, page.locator("text=/stopped paying maintenance/").last());
    await sleep(1800);
    stop.mark("accept");
    // the new request is the last row with an enabled Accept button
    await glideClick(page, page.locator("button:not([disabled])", { hasText: /^Accept$/ }).last());
    await sleep(1500);
    const confirm = page.locator("[role=dialog] button", { hasText: /^(Accept|Confirm)/ }).first();
    if (await confirm.isVisible().catch(() => false)) {
      await glideClick(page, confirm);
      await sleep(1500);
    }
    stop.mark("accepted");
    await sleep(2500);

    // AI research
    await glideClick(page, nav(page, /^6\.\s*AI Assistant/));
    await page.waitForLoadState("networkidle").catch(() => {});
    await sleep(1500);
    const newChat = btn(page, /New Chat/);
    if (await newChat.isVisible().catch(() => false)) await glideClick(page, newChat);
    await sleep(1500);
    stop.mark("research");
    const before = await page.locator("button[aria-label='Copy']").count();
    const box = page.getByPlaceholder(/Ask Attorney AI/).first();
    await typeSlow(page, box, "What are the grounds for eviction of a tenant under the Punjab Rented Premises Act 2009?", 26);
    await sleep(500);
    await page.keyboard.press("Enter");
    await sleep(1200);
    const len0 = await page.evaluate(() => document.body.innerText.length);
    await waitFast(stop, () => page.evaluate((n) => document.body.innerText.length > n + 200, len0), { speed: 6 });
    stop.mark("answer");
    await page.waitForFunction((n) => document.querySelectorAll("button[aria-label='Copy']").length > n, before, {
      timeout: 300000,
      polling: 500,
    });
    await sleep(2000);
    await scrollBy(page, 450, 30);
    await sleep(2200);
    await scrollBy(page, 900, 40);
    stop.mark("evidence");
    await sleep(4200);

    // AI drafting
    await glideClick(page, nav(page, /^7\.\s*Documents/));
    await sleep(900);
    const drafting = btn(page, /^Legal Drafting$/);
    await glideClick(page, drafting);
    await page.waitForLoadState("networkidle").catch(() => {});
    await sleep(2000);
    stop.mark("templates");
    await scrollBy(page, 500, 24, [1080, 700]);
    await sleep(1600);
    await scrollBy(page, -500, 24, [1080, 700]);
    await sleep(700);
    await glideClick(page, page.locator("text=Draft with AI").first());
    await sleep(2300);
    stop.mark("draft");
    const sel = page.locator("select").filter({ hasText: /Choose before drafting/ }).first();
    await glideTo(page, sel);
    const opts = await sel.locator("option").allInnerTexts();
    await sel.selectOption({ label: opts.find((x) => /^Punjab/.test(x.trim())).trim() });
    await sleep(800);
    const pr = page.getByPlaceholder(/Enter prompt to generate/);
    await typeSlow(
      page,
      pr,
      "Legal notice from landlord Ahmed Raza to tenant Bilal Khan for six months of unpaid rent (Rs. 150,000) on a flat in Gulberg, Lahore. Pay within 15 days or eviction proceedings will be filed.",
      14,
    );
    await sleep(500);
    await glideClick(page, page.getByRole("button", { name: "Generate" }));
    await waitFast(
      stop,
      async () => {
        const w = await page.locator("text=/\\d+ words/").first().innerText();
        return parseInt(w, 10) > 100;
      },
      { speed: 6 },
    );
    await sleep(3000); // let it settle at real speed
    stop.mark("drafted");
    await glideTo(page, page.locator("text=Placeholders").first());
    await sleep(1800);
    await scrollBy(page, 520, 30, [890, 650]);
    await sleep(2800);
    await stop("lawyer-journey");
  },

  async dashboard(page) {
    await page.goto(APP + "/lawyer", { waitUntil: "networkidle" });
    await sleep(2500);
    await page.mouse.move(900, 300);
    const stop = await startRecording(page);
    await sleep(1500);
    await glideTo(page, page.locator("text=REVIEW REQUESTS").first());
    await sleep(1500);
    await glideTo(page, page.locator("text=PENDING").first());
    await sleep(1200);
    await scrollBy(page, 420, 24);
    await sleep(2200);
    await scrollBy(page, 420, 24);
    await sleep(2200);
    await stop("lawyer-dashboard");
  },

  async appointments(page) {
    await page.goto(APP + "/lawyer/appointments", { waitUntil: "networkidle" });
    await sleep(2500);
    await page.mouse.move(900, 300);
    const stop = await startRecording(page);
    await sleep(1500);
    await glideTo(page, page.locator("text=PENDING REQUESTS").first());
    await sleep(1400);
    await glideTo(page, page.locator("text=Client's summary").first());
    await sleep(1400);
    await glideClick(page, page.getByRole("button", { name: "Calendar", exact: true }).first());
    await sleep(3500);
    await scrollBy(page, 400, 20);
    await sleep(2500);
    await stop("lawyer-appointments");
  },

  async research(page) {
    await page.goto(APP + "/lawyer/ai-assistant", { waitUntil: "networkidle" });
    await sleep(1500);
    await btn(page, /New Chat/).click().catch(() => {});
    await sleep(1500);
    await page.mouse.move(1100, 300);
    const before = await page.locator("button[aria-label='Copy']").count();
    const stop = await startRecording(page);
    await sleep(1200);
    const box = page.getByPlaceholder(/Ask Attorney AI/).first();
    await typeSlow(page, box, "What are the grounds for eviction of a tenant under the Punjab Rented Premises Act 2009?", 30);
    await sleep(500);
    await page.keyboard.press("Enter");
    await page.waitForFunction((n) => document.querySelectorAll("button[aria-label='Copy']").length > n, before, {
      timeout: 300000,
      polling: 500,
    });
    await sleep(2500);
    await scrollBy(page, 450, 30);
    await sleep(2200);
    await scrollBy(page, 900, 40);
    await sleep(4000);
    await stop("lawyer-research");
  },

  async drafting(page) {
    await page.goto(APP + "/lawyer/doc-automation", { waitUntil: "networkidle" });
    await sleep(2500);
    await page.mouse.move(900, 300);
    const stop = await startRecording(page);
    await sleep(1500);
    await scrollBy(page, 500, 24, [1080, 700]);
    await sleep(1800);
    await scrollBy(page, -500, 24, [1080, 700]);
    await sleep(800);
    await glideClick(page, page.locator("text=Draft with AI").first());
    await sleep(2500);
    const sel = page.locator("select").filter({ hasText: /Choose before drafting/ }).first();
    await glideTo(page, sel);
    const opts = await sel.locator("option").allInnerTexts();
    await sel.selectOption({ label: opts.find((x) => /^Punjab/.test(x.trim())).trim() });
    await sleep(900);
    const box = page.getByPlaceholder(/Enter prompt to generate/);
    await glideClick(page, box);
    await typeSlow(
      page,
      box,
      "Legal notice from landlord Ahmed Raza to tenant Bilal Khan for six months of unpaid rent (Rs. 150,000) on a flat in Gulberg, Lahore. Pay within 15 days or eviction proceedings will be filed.",
      18,
    );
    await sleep(500);
    await glideClick(page, page.getByRole("button", { name: "Generate" }));
    const t0 = Date.now();
    let last = "",
      same = 0;
    while (Date.now() - t0 < 300000) {
      await sleep(1000);
      const w = await page.locator("text=/\\d+ words/").first().innerText().catch(() => "");
      if (w === last && w !== "0 words") {
        if (++same >= 5) break;
      } else same = 0;
      last = w;
    }
    await sleep(1000);
    await glideTo(page, page.locator("text=Placeholders").first());
    await sleep(1500);
    await scrollBy(page, 500, 30, [890, 650]);
    await sleep(2500);
    await stop("lawyer-drafting");
  },
};

const { browser, page } = await openBrowser();
try {
  await login(page, LAWYER);
  await clips[which](page);
} catch (e) {
  await page.screenshot({ path: path.join(ROOT, "out", `fail-${which}.png`) }).catch(() => {});
  throw e;
} finally {
  await browser.close();
}
