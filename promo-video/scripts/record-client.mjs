// Records the client clips from the running app.
//   node scripts/record-client.mjs journey|cases|draft|chat   (older: overview|intake|matching)
// Intake creates (and confirms) a real case for the demo client in the LOCAL demo DB.
import fs from "node:fs";
import path from "node:path";
import { APP, ROOT, glideClick, glideTo, login, openBrowser, sleep, startRecording, typeSlow } from "./recorder.mjs";
import { answerFor } from "./intakeAnswers.mjs";
import { chequeAnswer } from "./chequeAnswers.mjs";

const CLIENT = "Demo client (with data)";
const which = process.argv[2];
const STATE = path.join(ROOT, "out", "last-case.json");

const btn = (page, re) => page.locator("button", { hasText: re }).first();

/** Wait until the page text stops changing (AI answer finished streaming). */
async function waitSettled(page, { quiet = 3500, max = 120000 } = {}) {
  const t0 = Date.now();
  let last = "";
  let stableSince = Date.now();
  while (Date.now() - t0 < max) {
    await sleep(500);
    const cur = await page.locator("main, body").first().innerText().catch(() => "");
    if (cur !== last) {
      last = cur;
      stableSince = Date.now();
    } else if (Date.now() - stableSince > quiet) return;
  }
}

async function scrollBy(page, dy, steps = 18) {
  await page.mouse.move(1150, 620, { steps: 8 });
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, dy / steps);
    await sleep(28);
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

const clips = {
  /**
   * The client's whole journey in one take: cheque-bounce intake (demo script facts) ->
   * AI questions -> structured case -> confirm -> AI lawyer match -> profile -> book a
   * consultation. Creates a real case and a real appointment request in the LOCAL demo DB.
   */
  async journey(page) {
    await page.goto(APP + "/intake", { waitUntil: "networkidle" });
    await sleep(1500);
    const start = btn(page, /^Start a new case$/);
    if (await start.isVisible().catch(() => false)) await start.click();
    await sleep(2000);
    await page.mouse.move(960, 260);
    const stop = await startRecording(page);
    await sleep(1200);

    // Step 1: about you
    stop.mark("step1");
    await glideClick(page, btn(page, /FIR, bail, cheque bounce/));
    await sleep(600);
    await glideClick(page, btn(page, /^Cheque bounce$/));
    await sleep(900);
    const chip = (t) => page.locator("button", { hasText: new RegExp("^" + t + "$") }).first();
    // the option button inside the smallest block that holds that question
    const pick = (question, option) =>
      page
        .locator("div")
        .filter({ hasText: question })
        .filter({ has: chip(option) })
        .last()
        .locator("button", { hasText: new RegExp("^" + option + "$") })
        .first();
    await glideClick(page, chip("The one who got the cheque"));
    await typeSlow(page, page.getByLabel("Cheque amount"), "PKR 250,000", 35);
    await typeSlow(page, page.getByLabel("Date on the cheque"), "5 November 2026", 30);
    await glideClick(page, pick("Bank's return slip?", "I have it"));
    await glideClick(page, pick("Police complaint or FIR filed?", "No"), { pause: 150 });
    await glideClick(page, pick("Who gave the cheque?", "A person"), { pause: 150 });
    await glideClick(page, chip("Get the money"), { pause: 150 });
    await glideClick(page, chip("Start a criminal case"), { pause: 150 });
    await glideClick(page, btn(page, /I'm taking action/));
    await glideClick(page, btn(page, /Lahore, Rawalpindi/));
    await typeSlow(page, page.getByPlaceholder("e.g. Karachi East"), "Lahore", 50);
    await sleep(500);
    await glideClick(page, btn(page, /^Continue/));
    await sleep(2000);

    // Step 2: the story (pasted, as in the demo script) and papers
    stop.mark("step2");
    const story =
      "I lent PKR 250,000 to a business acquaintance in Lahore. To return the money he gave me a cheque dated 5 November 2026. When I deposited it, the bank returned it unpaid because of insufficient funds and gave me the return slip. He has stopped answering my calls. I have not gone to the police yet. I want my money back and I want to take action against him.";
    const area = page.getByPlaceholder(/describe the events/);
    await glideClick(page, area);
    await area.pressSequentially(story.slice(0, 70), { delay: 25 });
    await area.fill(story);
    await sleep(2200);
    await scrollBy(page, 320);
    await sleep(600);
    for (const doc of [/^\s*The cheque/, /^\s*Bank.s return slip/, /^\s*A valid CNIC/]) {
      const row = page
        .locator("div", { hasText: doc })
        .filter({ has: page.locator("button", { hasText: "I have it" }) })
        .last();
      const b = row.locator("button", { hasText: "I have it" }).first();
      if (await b.isVisible().catch(() => false)) await glideClick(page, b, { pause: 200 });
      else console.warn("paper row not found:", doc);
    }
    const med = btn(page, /^Medium$/);
    if (await med.isVisible().catch(() => false)) await glideClick(page, med);
    await sleep(700);
    await glideClick(page, page.locator("button", { hasText: /^Continue/ }).last());

    // Step 3: the AI's follow-up questions
    stop.mark("step3");
    const qNow = async () =>
      (await page.locator(".in-bub[data-now]").first().innerText().catch(() => "")).split("\n").slice(1).join(" ");
    const reviewShown = () => page.getByText("Here is your case, structured").isVisible();
    await waitFast(stop, async () => (await reviewShown()) || (await qNow()));
    for (let i = 0; i < 6; i++) {
      await sleep(1300);
      if (await reviewShown().catch(() => false)) break;
      const q = await qNow();
      const ans = chequeAnswer(q);
      console.log("Q:", q.slice(0, 90), "->", ans ? ans.slice(0, 40) : "I don't know");
      const box = page.getByPlaceholder(/Type your answer/);
      if (ans) {
        await typeSlow(page, box, ans, 20);
        await sleep(300);
        if ((await box.inputValue()) !== ans) await box.fill(ans);
      } else await glideClick(page, btn(page, /^I don't know$/));
      await sleep(700);
      const last = await btn(page, /Complete & Continue/).isVisible().catch(() => false);
      await glideClick(page, btn(page, last ? /Complete & Continue/ : /Next Question/));
      if (last) break;
      const doneBtn = btn(page, /Complete & Continue/);
      await waitFast(
        stop,
        async () => (await reviewShown()) || (await doneBtn.isVisible()) || ((await qNow()) && (await qNow()) !== q),
      );
      // the AI decided it has enough: no new question, just "Complete & Continue"
      const qAfter = await qNow();
      if ((await doneBtn.isVisible().catch(() => false)) && (!qAfter || qAfter === q)) {
        await sleep(900);
        await glideClick(page, doneBtn);
        break;
      }
    }

    // Step 4: the structured case (the AI analysis runs here)
    await waitFast(stop, reviewShown, { max: 360000 });
    stop.mark("review");
    await sleep(3000);
    for (let i = 0; i < 4; i++) {
      await scrollBy(page, 380, 30);
      await sleep(2600);
    }
    const cite = page.locator("text=/489-F/").first();
    if (await cite.isVisible().catch(() => false)) {
      await glideTo(page, cite);
      stop.mark("cite");
      await sleep(2500);
    }
    await glideClick(page, btn(page, /Continue to category/));
    await sleep(2000);

    // Step 5: confirm
    stop.mark("confirm");
    await glideClick(page, btn(page, /Confirm & open case/));
    await waitFast(stop, () => page.getByText("Case Intake Complete").isVisible(), { max: 120000, speed: 4 });
    await sleep(2500);
    await glideClick(page, btn(page, /^Find a lawyer/));
    await page.waitForURL(/case_id=/, { timeout: 30000 });
    fs.writeFileSync(STATE, JSON.stringify({ url: page.url() }));
    await page.waitForLoadState("networkidle").catch(() => {});

    // Lawyer match
    stop.mark("lawyers");
    await sleep(2000);
    if (await btn(page, /Find My Match/).isVisible().catch(() => false)) {
      await glideClick(page, btn(page, /Find My Match/));
      await waitFast(stop, () => btn(page, /View Match/).isVisible(), { max: 120000 });
    }
    await glideTo(page, page.locator("text=AI-Recommended Match").first());
    stop.mark("match");
    await sleep(3500);
    await glideClick(page, btn(page, /View Match/));
    await sleep(2500);
    stop.mark("profile");
    await glideTo(page, page.locator("text=Credentials & practice areas").first());
    await sleep(2200);

    // Book a consultation
    await glideClick(page, btn(page, /Book Appointment/));
    await sleep(1800);
    stop.mark("book");
    const date = page.locator("input[type=date]").first();
    await glideClick(page, date);
    await date.fill("2026-12-21");
    await sleep(1200);
    const slot = page.locator("button", { hasText: /^\d\d:\d\d$/ }).first();
    await slot.waitFor({ timeout: 15000 });
    await glideClick(page, slot);
    await glideClick(page, btn(page, /^Video call$/), { pause: 200 });
    const notes = page.locator("textarea").last();
    await typeSlow(page, notes, "Cheque of PKR 250,000 bounced. I have the cheque and the bank's return slip.", 18);
    await sleep(900);
    await glideClick(page, btn(page, /^Send request$/));
    await sleep(3500);
    stop.mark("sent");
    await stop("client-journey");
  },

  async overview(page) {
    await page.goto(APP + "/dashboard", { waitUntil: "networkidle" });
    await sleep(1500);
    const stop = await startRecording(page);
    await page.mouse.move(700, 300);
    await sleep(1200);
    await glideTo(page, page.locator("text=/needs you/i").first());
    await sleep(1400);
    await glideTo(page, page.locator("text=Active cases").first());
    await sleep(900);
    await glideTo(page, page.locator("text=Lawyers").last());
    await sleep(900);
    await glideTo(page, page.locator("text=Your lawyer").first());
    await sleep(1200);
    await scrollBy(page, 420);
    await sleep(1500);
    await glideTo(page, page.locator("text=Latest activity").first());
    await sleep(1500);
    await stop("client-overview");
  },

  async intake(page) {
    await page.goto(APP + "/intake", { waitUntil: "networkidle" });
    await sleep(1500);
    const start = btn(page, /^Start a new case$/);
    if (await start.isVisible().catch(() => false)) await start.click();
    await sleep(2000);
    await page.mouse.move(960, 200);
    const stop = await startRecording(page);
    await sleep(1000);

    // Step 1: about you
    await glideClick(page, btn(page, /Khula, custody/));
    await sleep(700);
    await glideClick(page, btn(page, /^Maintenance \(nafqa\)$/));
    await sleep(900);
    const chip = (t) => page.locator("button", { hasText: new RegExp("^" + t + "$") }).first();
    await glideClick(page, chip("Me"));
    await glideClick(page, chip("The children"), { pause: 150 });
    await typeSlow(page, page.getByPlaceholder("e.g. August 2026"), "August 2026", 40);
    await glideClick(page, chip("Separated"));
    await glideClick(page, chip("Monthly maintenance"));
    await glideClick(page, btn(page, /I'm taking action/));
    await glideClick(page, btn(page, /Lahore, Rawalpindi/));
    await typeSlow(page, page.getByPlaceholder("e.g. Karachi East"), "Lahore", 60);
    await sleep(600);
    await glideClick(page, btn(page, /^Continue/));
    await sleep(2200);

    // Step 2: the story
    const story = fs.readFileSync(path.join(ROOT, "out", "story.txt"), "utf8").trim();
    const area = page.getByPlaceholder(/describe the events/);
    await glideClick(page, area);
    await area.pressSequentially(story.slice(0, 120), { delay: 18 });
    await area.fill(story); // rest instantly; the clip is trimmed here
    await sleep(800);
    await scrollBy(page, 300);
    for (const doc of ["Nikah nama", "A valid CNIC", "Children's B-forms"]) {
      const row = page.locator("div", { hasText: doc }).filter({ has: page.locator("button", { hasText: "I have it" }) }).last();
      await glideClick(page, row.locator("button", { hasText: "I have it" }).first(), { pause: 200 });
    }
    await glideClick(page, btn(page, /^Medium$/));
    await sleep(700);
    await glideClick(page, page.locator("button", { hasText: /^Continue/ }).last());

    // Step 3: AI follow-up questions (they differ per run; answered from the same facts)
    for (let i = 0; i < 6; i++) {
      await page.locator(".in-bub[data-now]").or(page.getByText("Here is your case, structured")).first().waitFor({ timeout: 180000 });
      await sleep(1200);
      if (await page.locator("text=Here is your case, structured").isVisible().catch(() => false)) break;
      const q = (await page.locator(".in-bub[data-now]").first().innerText()).split("\n").slice(1).join(" ");
      const ans = answerFor(q);
      console.log("Q:", q.slice(0, 90), "->", ans ? ans.slice(0, 40) : "I don't know");
      const box = page.getByPlaceholder(/Type your answer/);
      if (ans) {
        await typeSlow(page, box, ans, 22);
        await sleep(300);
        const v = await box.inputValue();
        if (v !== ans) { console.log("  (box held", JSON.stringify(v.slice(0, 60)), "- reset)"); await box.fill(ans); }
      } else await glideClick(page, btn(page, /^I don't know$/));
      await sleep(800);
      const last = await btn(page, /Complete & Continue/).isVisible().catch(() => false);
      await glideClick(page, btn(page, last ? /Complete & Continue/ : /Next Question/));
      if (last) break;
      // wait until the AI has put up the NEXT question (or the review)
      const before = q;
      for (let w = 0; w < 240; w++) {
        await sleep(500);
        if (await page.getByText("Here is your case, structured").isVisible().catch(() => false)) break;
        const now = await page.locator(".in-bub[data-now]").first().innerText().catch(() => "");
        if (now && now.split("\n").slice(1).join(" ") !== before) break;
      }
    }

    // Step 4: the structured case
    await page.waitForSelector("text=Here is your case, structured", { timeout: 240000 });
    await sleep(2500);
    await scrollBy(page, 520, 30);
    await sleep(2500);
    await scrollBy(page, 700, 30);
    await sleep(3000);
    await glideClick(page, btn(page, /Continue to category/));
    await sleep(2200);

    // Step 5: confirm
    await glideClick(page, btn(page, /Confirm & open case/));
    await page.waitForSelector("text=Case Intake Complete", { timeout: 120000 });
    await sleep(3000);
    await glideTo(page, btn(page, /^Find a lawyer/));
    await sleep(1200);
    await stop("client-intake");
    // remember the case for the matching clip
    await glideClick(page, btn(page, /^Find a lawyer/));
    await page.waitForURL(/case_id=/, { timeout: 30000 });
    fs.writeFileSync(STATE, JSON.stringify({ url: page.url() }));
  },

  async matching(page) {
    const { url } = JSON.parse(fs.readFileSync(STATE, "utf8"));
    await page.goto(url, { waitUntil: "networkidle" });
    await sleep(2000);
    await page.mouse.move(900, 300);
    const stop = await startRecording(page);
    await sleep(1500);
    if (await btn(page, /Find My Match/).isVisible().catch(() => false)) {
      await glideTo(page, page.locator("text=Not sure who to choose?").first());
      await sleep(900);
      await glideClick(page, btn(page, /Find My Match/));
      await page.waitForSelector("button:has-text('View Match')", { timeout: 90000 });
    }
    await glideTo(page, page.locator("text=AI-Recommended Match").first());
    await sleep(3200);
    await glideClick(page, btn(page, /View Match/));
    await sleep(2500);
    await glideTo(page, page.locator("text=Credentials & practice areas").first());
    await sleep(1800);
    await glideTo(page, btn(page, /Book Appointment/));
    await sleep(1500);
    await stop("client-matching");
  },

  /** My Cases -> a case with a hired lawyer: progress, overview, timeline, payments. Read-only. */
  async cases(page) {
    await page.goto(APP + "/tracking", { waitUntil: "networkidle" });
    await sleep(2500);
    await page.mouse.move(900, 300);
    const stop = await startRecording(page);
    await sleep(1500);
    await glideTo(page, page.locator("text=Choosing a lawyer").first());
    await sleep(1400);
    const title = page.locator("tr", { hasText: "DEMO-2026-102" }).first().locator("text=Recovery of loan").first();
    await glideTo(page, title);
    await sleep(800);
    await glideClick(page, title);
    await page.waitForSelector("text=/What happens now/i", { timeout: 30000 });
    await sleep(1500);
    stop.mark("case");
    await glideTo(page, page.locator("text=/next hearing is in/i").first());
    await sleep(2200);
    await scrollBy(page, 420, 26);
    await sleep(2200);
    await scrollBy(page, -420, 20);
    await sleep(600);
    await glideClick(page, btn(page, /^Timeline$/));
    await sleep(3200);
    await glideClick(page, btn(page, /^Payments$/));
    await sleep(3200);
    await stop("client-cases");
  },

  /** AI drafting: describe a document -> AI outline -> fill the missing details -> full draft. Saves a draft. */
  async draft(page) {
    await page.goto(APP + "/documents", { waitUntil: "networkidle" });
    await sleep(2500);
    await page.mouse.move(900, 300);
    const stop = await startRecording(page);
    await sleep(1200);
    await glideClick(page, page.locator("a, button", { hasText: /^AI drafting$/ }).first());
    await sleep(2500);
    await typeSlow(
      page,
      page.locator("textarea").first(),
      "Legal notice to the person who gave me a cheque of PKR 250,000 dated 5 November 2026 that bounced, asking him to pay within 15 days. I live in Lahore.",
      28,
    );
    await sleep(800);
    stop.mark("plan");
    await glideClick(page, btn(page, /Plan my draft/));
    await waitFast(stop, () => page.locator("input[placeholder^='Enter']").first().isVisible(), { speed: 8 });
    await sleep(2500);
    const vals = { sender: "Sana Riaz", "recipient name": "Kamran Ali", "recipient address": "House 12, Street 4, Model Town, Lahore" };
    for (let i = 0; i < 4; i++) {
      const input = page.locator("input[placeholder^='Enter']:visible").first();
      if (!(await input.count())) break;
      const ph = ((await input.getAttribute("placeholder")) || "").toLowerCase();
      const key = Object.keys(vals).find((k) => ph.includes(k));
      if (!key) break;
      await glideClick(page, input);
      await typeSlow(page, input, vals[key], 55);
      await sleep(400);
      await glideClick(page, btn(page, /Save & next/));
      await sleep(1400);
    }
    stop.mark("confirm");
    await glideClick(page, btn(page, /^Confirm plan$/));
    await waitFast(stop, () => btn(page, /^Generate document$/).isVisible(), { speed: 8 });
    await sleep(1200);
    await glideClick(page, btn(page, /^Generate document$/));
    await waitFast(stop, () => btn(page, /^Send to lawyer$/).isVisible(), { speed: 8 });
    stop.mark("doc");
    await sleep(2800);
    await scrollBy(page, 560, 34);
    await sleep(2600);
    await glideTo(page, btn(page, /^PDF$/));
    await sleep(1200);
    await glideTo(page, btn(page, /^Send to lawyer$/));
    await sleep(1800);
    await stop("client-draft");
  },

  async chat(page) {
    await page.goto(APP + "/chat", { waitUntil: "networkidle" });
    await sleep(1500);
    await btn(page, /^New Chat$/).click();
    await sleep(1500);
    const answers = () => page.locator("button[aria-label='Copy'], button[aria-label='Copied']").count();
    const ask = async (text, cps) => {
      const before = await answers();
      await typeSlow(page, page.getByPlaceholder(/Ask Attorney AI|Ask a follow|Message/).first(), text, cps);
      await sleep(500);
      await page.keyboard.press("Enter");
      await sleep(1500);
      // fast-forward the search, slow down again as soon as the answer starts to appear
      stop.speed(6);
      const len0 = await page.evaluate(() => document.body.innerText.length);
      await page
        .waitForFunction((n) => document.body.innerText.length > n + 150, len0, { timeout: 240000, polling: 300 })
        .catch(() => {});
      stop.speed(1);
      await page.waitForFunction(
        (n) => document.querySelectorAll("button[aria-label='Copy'], button[aria-label='Copied']").length > n,
        before, { timeout: 240000, polling: 500 });
    };
    const stop = await startRecording(page);
    await sleep(1000);
    await ask("What is the punishment for issuing a cheque that bounces in Pakistan?", 32);
    await sleep(2500);
    await scrollBy(page, 500, 30);
    await sleep(3500);
    await ask("Kya is case mein zamanat ho sakti hai?", 40);
    await sleep(2500);
    await scrollBy(page, 700, 30);
    await sleep(3500);
    await stop("client-chat");
  },
};

const { browser, page } = await openBrowser();
try {
  await login(page, CLIENT);
  await clips[which](page);
} catch (e) {
  await page.screenshot({ path: path.join(ROOT, "out", `fail-${which}.png`) }).catch(() => {});
  throw e;
} finally {
  await browser.close();
}
