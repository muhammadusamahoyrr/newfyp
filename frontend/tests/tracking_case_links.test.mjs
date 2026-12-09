/* My Matters (/tracking) opens the EXACT case a link names (2026-11-23).
 *
 * Tracking kept the open case in React state only and always chose the
 * newest of the first 20 cases, so "Open case" and every notification opened
 * the wrong case. Hire requests were also listed for EVERY case above the
 * selected one, so a client on Case A saw terms for Case B as if they were A's.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/tracking" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event",
                    "CustomEvent", "MouseEvent", "MutationObserver", "getComputedStyle", "localStorage",
                    "requestAnimationFrame", "cancelAnimationFrame"]) {
    define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);
dom.window.HTMLElement.prototype.scrollIntoView = function () {};

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const h = React.createElement;
const realSetTimeout = setTimeout;
const nav = () => (globalThis.__nav ||= { pushed: [], replaced: [], params: new Map() });

async function mountTracking(params = {}) {
    nav().params.clear();
    for (const [k, v] of Object.entries(params)) nav().params.set(k, v);
    const Module7 = (await import("../src/components/client/ModTracking.jsx")).default;
    const { CaseCtx } = await import("../src/components/shared/CaseContext.jsx");
    const container = dom.window.document.createElement("div");
    dom.window.document.body.appendChild(container);
    const root = createRoot(container);
    const ctx = { notifications: [], markNotificationDone: () => {}, markAllNotificationsDone: () => {}, appointmentMilestones: [] };
    await act(async () => { root.render(h(CaseCtx.Provider, { value: ctx }, h(Module7, { isDark: true }))); });
    await act(async () => { await new Promise(r => realSetTimeout(r, 80)); });
    return { container, text: () => container.textContent,
             unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}

const caseRow = (id, title) => ({ _id: id, title, status: "open", case_number: id });

test.beforeEach(() => {
    api.__reset();
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "u1", role: "client" } });
    api.__respond("getNotifications", { data: { items: [] } });
    api.__respond("listAppointments", { data: { items: [] } });
    api.__respond("listCases", { data: { items: [caseRow("C1", "Newest matter"), caseRow("C2", "Rent dispute")] } });
    // Successful, empty reads by default: an unanswered read is a FAILED read
    // (and says so), not "nothing" (2026-11-23).
    api.__respond("listPayments", { data: [] });
    api.__respond("listMeetingProposals", { data: [] });
    api.__respond("myDocumentsV2", { data: { items: [] } });
    api.__respond("listDocuments", { data: [] });
    api.__respond("listMessages", { data: [] });
    api.__respond("listEngagements", { data: [
        { id: "E1", case_id: "C1", status: "requested", lawyer_name: "Adv Omar", case_title: "Newest matter" },
        { id: "E2", case_id: "C2", status: "terms_proposed", lawyer_name: "Adv Sana", case_title: "Rent dispute", fee_amount: 5000 },
    ] });
});
test.after(() => dom.window.close());

test("?case= opens that case, not the newest", async () => {
    const ui = await mountTracking({ case: "C2", tab: "summary" });
    assert.match(ui.text(), /Rent dispute/);
    assert.doesNotMatch(ui.text(), /Newest matter — /, "the newest case is shown as chosen");
    await ui.unmount();
});

test("a case outside the loaded list is read directly", async () => {
    api.__respond("getCase", { data: caseRow("C99", "Old land case") });
    const ui = await mountTracking({ case: "C99" });
    assert.equal(api.__calls("getCase").length, 1);
    assert.equal(api.__calls("getCase")[0].args[0], "C99");
    assert.match(ui.text(), /Old land case/);
    await ui.unmount();
});

test("a direct case link still opens when the case-list request fails", async () => {
    api.__respond("listCases", { data: null, error: { message: "Offline" }, status: 0 });
    api.__respond("getCase", { data: caseRow("C9", "Direct matter") });
    const ui = await mountTracking({ case: "C9" });
    assert.match(ui.text(), /Direct matter/);
    assert.equal(ui.container.querySelector("[data-case-link-loading]"), null);
    await ui.unmount();
});

test("a failed direct case read is retryable, never a permanent opening spinner", async () => {
    api.__respond("listCases", { data: null, error: { message: "Offline" }, status: 0 });
    api.__respond("getCase", { data: null, error: { message: "Offline" }, status: 0 });
    const ui = await mountTracking({ case: "C9" });
    assert.equal(ui.container.querySelector("[data-case-link-loading]"), null);
    assert.equal(ui.container.querySelector("[data-case-link-error]")?.getAttribute("data-case-link-error"), "load");
    assert.ok(ui.container.querySelector("[data-retry-case-link]"), "no retry for the failed direct read");
    await ui.unmount();
});

test("an older case-list refresh cannot overwrite a newer notification refresh", async () => {
    let call = 0, releaseOld;
    api.__respond("listCases", () => {
        call += 1;
        if (call === 1) return { data: { items: [caseRow("C1", "Original")] } };
        if (call === 2) return new Promise(resolve => { releaseOld = resolve; });
        return { data: { items: [caseRow("C1", "Newest server title")] } };
    });
    const ui = await mountTracking({ case: "C1" });
    await notify({ type: "case_update", payload: { case_id: "C1" } });
    await notify({ type: "case_update", payload: { case_id: "C1" } });
    await act(async () => { await new Promise(r => realSetTimeout(r, 30)); });
    assert.match(ui.text(), /Newest server title/);
    await act(async () => { releaseOld({ data: { items: [caseRow("C1", "Stale title")] } }); });
    await act(async () => { await new Promise(r => realSetTimeout(r, 30)); });
    assert.match(ui.text(), /Newest server title/);
    assert.doesNotMatch(ui.text(), /Stale title/);
    await ui.unmount();
});

test("a case that cannot be opened says so, and shows no other case instead", async () => {
    api.__respond("getCase", { data: null, error: { message: "Case not found" }, status: 404 });
    const ui = await mountTracking({ case: "GONE" });
    const box = ui.container.querySelector("[data-case-link-error]");
    assert.ok(box, "no cannot-open state");
    assert.match(box.textContent, /could not be opened/);
    assert.doesNotMatch(ui.text(), /Hire requests for this case|Adv Omar/, "another case's data was shown instead");
    await ui.unmount();
});

test("a draft case named in a link points to the intake", async () => {
    api.__respond("getCase", { data: { _id: "D1", title: "Draft", status: "draft" } });
    const ui = await mountTracking({ case: "D1" });
    assert.equal(ui.container.querySelector("[data-case-link-error]")?.getAttribute("data-case-link-error"), "draft");
    await ui.unmount();
});

test("hire requests belong to the open case only; another case's terms wait on My matters", async () => {
    const ui = await mountTracking({ case: "C1", tab: "summary", engagement: "E1" });
    const box = ui.container.querySelector("[data-hire-requests]");
    assert.ok(box, "hire requests missing");
    assert.match(box.textContent, /Hire requests for this case/);
    assert.ok(box.querySelector('[data-engagement="E1"]'), "this case's request is missing");
    assert.equal(box.querySelector('[data-engagement="E2"]'), null, "Case B's terms were listed as Case A's");
    // One case means one case (review item 4): nothing about other cases here.
    assert.equal(ui.container.querySelector("[data-elsewhere-actions]"), null);
    assert.doesNotMatch(ui.container.querySelector("[data-hire-requests]").textContent, /Rent dispute|another case/);
    // ...and nothing is hidden: My matters shows Case B's terms as waiting.
    await click(ui.container.querySelector("[data-to-matters]"));
    const b = ui.container.querySelector('[data-matter="C2"]');
    assert.ok(b, "Case B is missing from My matters");
    assert.match(b.textContent, /Needs you/);
    assert.match(b.textContent, /Answer Adv Sana's terms/);
    await ui.unmount();
});

test("?engagement= highlights that request", async () => {
    const ui = await mountTracking({ case: "C2", engagement: "E2" });
    const row = ui.container.querySelector('[data-engagement="E2"]');
    assert.ok(row, "the linked request is not on screen");
    assert.ok(row.hasAttribute("data-focused"), "the linked request is not highlighted");
    await ui.unmount();
});

test("a failed read of hire requests says so instead of hiding them", async () => {
    api.__respond("listEngagements", { data: null, error: { message: "Network error" }, status: 0 });
    const ui = await mountTracking({ case: "C1", engagement: "E1" });
    const err = ui.container.querySelector("[data-hire-requests-error]");
    assert.ok(err, "a failed read looked like 'no requests'");
    assert.match(err.textContent, /Couldn't load your hire requests/);
    await ui.unmount();
});

/* ── item 4: a failed read is never "nothing" (2026-11-23) ───────────────── */

test("a failed timeline read says so and can be retried", async () => {
    api.__respond("getCaseTimeline", { data: null, error: { message: "Network error" }, status: 0 });
    const ui = await mountTracking({ case: "C1", tab: "timeline" });
    const box = ui.container.querySelector('[data-timeline-state="error"]');
    assert.ok(box, "a failed timeline read looked like 'no hearings'");
    assert.match(box.textContent, /Couldn't load this case's timeline/);
    const calls = api.__calls("getCaseTimeline").length;
    api.__respond("getCaseTimeline", { data: { milestones: [], hearing_dates: [] } });
    const retry = [...box.querySelectorAll("button")].find(b => /Try again/.test(b.textContent));
    await act(async () => { retry.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); });
    await act(async () => { await new Promise(r => realSetTimeout(r, 60)); });
    assert.ok(api.__calls("getCaseTimeline").length > calls, "Try again did not read again");
    assert.equal(ui.container.querySelector('[data-timeline-state="error"]'), null);
    await ui.unmount();
});

test("payments under a case show ONLY that case's fees; All my payments holds the rest", async () => {
    api.__respond("listPayments", { data: [
        { id: "P1", case_id: "C1", amount: 3000, status: "paid", purpose: "peshi_fee", case_snapshot: { title: "Newest matter" } },
        { id: "P2", case_id: "C2", amount: 9000, status: "created", purpose: "professional_fee", case_snapshot: { title: "Rent dispute" } },
    ] });
    const ui = await mountTracking({ case: "C1", tab: "payments" });
    assert.match(ui.text(), /PKR 3,000/);
    assert.doesNotMatch(ui.text(), /PKR 9,000/, "another case's fee was listed under this case");
    // One case means one case (review item 4): no cross-case switch or note here.
    assert.equal(ui.container.querySelector("[data-payments-elsewhere]"), null);
    assert.equal([...ui.container.querySelectorAll("button")].find(b => b.textContent === "This case"), undefined);
    await click(ui.container.querySelector("[data-open-all-payments]"));
    assert.ok(ui.container.querySelector("[data-all-payments]"), "the link did not open All my payments");
    assert.equal(ui.container.querySelector("[data-case-bar]"), null);
    assert.match(ui.text(), /PKR 9,000/);
    await ui.unmount();
});

test("a failed payments read says a fee may be due, not 'no fee requests'", async () => {
    api.__respond("listPayments", { data: null, error: { message: "Network error" }, status: 0 });
    const ui = await mountTracking({ case: "C1", tab: "payments" });
    const err = ui.container.querySelector("[data-payments-error]");
    assert.ok(err, "a failed read looked like 'no fee requests'");
    assert.match(err.textContent, /A fee may be due/);
    assert.equal(ui.container.querySelector("[data-payments-empty]"), null);
    await ui.unmount();
});

test("?payment= opens that fee, switching to all payments when it is on another case", async () => {
    api.__respond("listPayments", { data: [
        { id: "P1", case_id: "C1", amount: 3000, status: "paid", purpose: "peshi_fee" },
        { id: "P3", case_id: "C2", amount: 9000, status: "failed", purpose: "professional_fee" },
    ] });
    // A link with a payment but no case opens All my payments (review item 2).
    const ui = await mountTracking({ tab: "payments", payment: "P3" });
    await act(async () => { await new Promise(r => realSetTimeout(r, 30)); });
    const row = ui.container.querySelector('[data-payment="P3"]');
    assert.ok(row, "the linked fee was hidden by the case filter");
    assert.ok(row.hasAttribute("data-focused"), "the linked fee is not highlighted");
    await ui.unmount();
});

test("a link to a payment that is not listed says so", async () => {
    api.__respond("listPayments", { data: [{ id: "P1", case_id: "C1", amount: 3000, status: "paid" }] });
    const ui = await mountTracking({ case: "C1", tab: "payments", payment: "GONE" });
    assert.ok(ui.container.querySelector("[data-payment-missing]"), "a missing payment was not mentioned");
    await ui.unmount();
});

/* ── item 7: decline / end / complete use an in-app dialog (2026-11-23) ──── */

const click = async el => { await act(async () => { el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); }); };
const typeInto = async (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value").set;
    await act(async () => { setter.call(el, value); el.dispatchEvent(new dom.window.Event("input", { bubbles: true })); });
};
const btnIn = (root, re) => [...root.querySelectorAll("button")].find(b => re.test(b.textContent));
const dialog = () => dom.window.document.querySelector("[data-note-dialog]");

test("no browser prompt is used for hire request actions", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync(new URL("../src/components/client/HireRequests.jsx", import.meta.url), "utf8");
    assert.doesNotMatch(src, /window\.prompt/);
});

test("Decline opens a dialog; Cancel sends nothing, Confirm sends the reason", async () => {
    let prompted = false;
    dom.window.prompt = () => { prompted = true; return ""; };
    api.__respond("declineEngagementTerms", { data: { id: "E2", status: "declined" } });
    const ui = await mountTracking({ case: "C2", engagement: "E2" });
    await click(btnIn(ui.container.querySelector('[data-engagement="E2"]'), /^Decline$/));
    assert.equal(prompted, false, "a browser prompt opened");
    assert.equal(dialog()?.getAttribute("data-note-dialog"), "decline");
    await click(dialog().querySelector("[data-note-cancel]"));
    assert.equal(dialog(), null, "Cancel did not close the dialog");
    assert.equal(api.__calls("declineEngagementTerms").length, 0, "Cancel declined the terms");

    await click(btnIn(ui.container.querySelector('[data-engagement="E2"]'), /^Decline$/));
    await typeInto(dialog().querySelector("textarea"), "  Too expensive  ");
    await click(dialog().querySelector("[data-note-confirm]"));
    const calls = api.__calls("declineEngagementTerms");
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].args, ["E2", "Too expensive"]);
    assert.equal(dialog(), null, "the dialog stayed open after success");
    await ui.unmount();
});

test("ending an engagement needs a reason before it can be confirmed", async () => {
    api.__respond("listEngagements", { data: [{ id: "E5", case_id: "C1", status: "accepted", lawyer_name: "Adv Omar", case_title: "Newest matter" }] });
    api.__respond("terminateEngagement", { data: { id: "E5", status: "terminated" } });
    const ui = await mountTracking({ case: "C1", engagement: "E5" });
    await click(btnIn(ui.container.querySelector('[data-engagement="E5"]'), /End engagement/));
    assert.equal(dialog()?.getAttribute("data-note-dialog"), "end");
    assert.match(dialog().textContent, /released/);
    const confirm = dialog().querySelector("[data-note-confirm]");
    assert.ok(confirm.disabled, "End could be confirmed without a reason");
    await typeInto(dialog().querySelector("textarea"), "   ");
    assert.ok(dialog().querySelector("[data-note-confirm]").disabled, "a blank reason was accepted");
    await typeInto(dialog().querySelector("textarea"), "Moving abroad");
    await click(dialog().querySelector("[data-note-confirm]"));
    assert.deepEqual(api.__calls("terminateEngagement")[0].args, ["E5", "Moving abroad"]);
    await ui.unmount();
});

test("a failed action keeps the dialog open with the text", async () => {
    api.__respond("listEngagements", { data: [{ id: "E6", case_id: "C1", status: "accepted", lawyer_name: "Adv Omar", completion_proposed_by: "lawyer" }] });
    api.__respond("completeEngagement", { data: null, error: { message: "Network error" }, status: 0 });
    const ui = await mountTracking({ case: "C1", engagement: "E6" });
    await click(btnIn(ui.container.querySelector('[data-engagement="E6"]'), /Confirm complete/));
    assert.equal(dialog()?.getAttribute("data-note-dialog"), "confirmComplete");
    await typeInto(dialog().querySelector("textarea"), "Settled");
    await click(dialog().querySelector("[data-note-confirm]"));
    assert.deepEqual(api.__calls("completeEngagement")[0].args, ["E6", { note: "Settled" }]);
    assert.ok(dialog(), "a failed request closed the dialog and lost the note");
    assert.equal(dialog().querySelector("textarea").value, "Settled");
    await click(dialog().querySelector("[data-note-cancel]"));
    await ui.unmount();
});

/* ── item 8: controls that looked saved but were not (2026-11-23) ────────── */

const sideNav = async (ui, label) => {
    // Sidebar items are clickable divs; the label's own element bubbles the click up.
    const target = [...ui.container.querySelectorAll("div, span")].find(n => n.children.length === 0 && n.textContent.trim() === label);
    assert.ok(target, `no "${label}" in the sidebar`);
    await click(target);
    await act(async () => { await new Promise(r => realSetTimeout(r, 30)); });
};

test("timeline milestones have no browser-only 'Add Note / Tag Lawyer'", async () => {
    api.__respond("getCaseTimeline", { data: { milestones: [{ title: "Plaint filed", date: "2026-11-01T10:00:00Z", completed: true }], hearing_dates: [] } });
    const ui = await mountTracking({ case: "C1", tab: "timeline" });
    assert.match(ui.text(), /Plaint filed/);
    assert.doesNotMatch(ui.text(), /Add Note|Tag lawyer|Save Note/i);
    await ui.unmount();
});

test("no Reminders page or reminder controls remain (v2: what is due is on the Overview's to-do)", async () => {
    const ui = await mountTracking({ case: "C1" });
    assert.doesNotMatch(ui.text(), /All Events & Deadlines|New Reminder|Create Reminder|Set Custom Reminder|Action Required/);
    await ui.unmount();
});


/* ── item 9: one notification list, the app's drawer (2026-11-23) ────────── */

test("Tracking has no notifications list or bell of its own: the app sidebar's bell is the one", async () => {
    const ui = await mountTracking({ case: "C1" });
    const tabs = [...ui.container.querySelectorAll("[data-case-tab]")].map(b => b.textContent.trim());
    assert.ok(tabs.includes("Overview"), "the case tabs were not found");
    assert.ok(!tabs.includes("Notifications"), "Tracking still has its own Notifications page");
    assert.equal(ui.container.querySelector('button[aria-label="Notifications"]'), null, "Tracking still draws its own bell");
    assert.doesNotMatch(ui.text(), /Mark All Read|Sorted by urgency/, "a Tracking notifications list is still drawn");
    await ui.unmount();
});

/* ── v2 step A: one case bar, no second sidebar or top bar (2026-11-23) ───── */

test("the case bar names the case by title, never by its database id", async () => {
    api.__respond("listCases", { data: { items: [
        { ...caseRow("C1", "Newest matter"), case_number: "ATT-1" },
        { ...caseRow("C2", "Rent dispute"), case_number: "ATT-2" },
    ] } });
    const ui = await mountTracking({ case: "C2" });
    const bar = ui.container.querySelector("[data-case-bar]");
    assert.ok(bar, "no case bar");
    assert.equal(bar.querySelector("[data-case-bar-title]").textContent, "Rent dispute");
    assert.doesNotMatch(bar.textContent, /C2 —/, "the raw id is shown as the case's name");
    assert.equal(ui.container.querySelector('button[aria-label="Notifications"]'), null, "a second bell is drawn");
    await ui.unmount();
});

test("Switch lists the other cases by title and number, and opens the one chosen", async () => {
    api.__respond("listCases", { data: { items: [
        { ...caseRow("C1", "Newest matter"), case_number: "ATT-1" },
        { ...caseRow("C2", "Rent dispute"), case_number: "ATT-2" },
    ] } });
    const ui = await mountTracking({ case: "C2" });
    await click(ui.container.querySelector("[data-case-switch]"));
    const opts = [...ui.container.querySelectorAll("[data-case-option]")];
    assert.deepEqual(opts.map(o => o.textContent), ["Newest matter · ATT-1"], "the open case was offered, or ids were shown");
    await click(opts[0]);
    assert.equal(ui.container.querySelector("[data-case-bar-title]").textContent, "Newest matter");
    await ui.unmount();
});

test("the case's sections are real tabs, and the open one is marked", async () => {
    const ui = await mountTracking({ case: "C1", tab: "payments" });
    const tabs = [...ui.container.querySelectorAll("[data-case-tab]")];
    assert.deepEqual(tabs.map(b => b.textContent.trim()), ["Overview", "Timeline", "Documents", "Messages", "Payments"]);
    assert.ok(tabs.every(b => b.tagName === "BUTTON"), "a tab is not a button");
    assert.equal(ui.container.querySelector('[data-case-tab][aria-current="page"]').textContent, "Payments");
    await click(tabs[1]);
    assert.equal(ui.container.querySelector('[data-case-tab][aria-current="page"]').textContent, "Timeline");
    await ui.unmount();
});

/* 2026-12-04, option A: underline tabs. Every tab has a plain icon in one
 * grey; only the open tab's icon is coloured and only it is underlined. */
test("case tabs are underline tabs: one grey icon each, only the open tab coloured", async () => {
    const ui = await mountTracking({ case: "C1", tab: "payments" });
    const icons = () => [...ui.container.querySelectorAll("[data-case-tab] [data-tab-chip]")];
    assert.equal(icons().length, 5);
    assert.deepEqual(icons().map(c => c.dataset.tabChip), ["", "", "", "", "on"]);
    const rest = icons().filter(c => !c.dataset.tabChip).map(c => c.style.color);
    assert.equal(new Set(rest).size, 1, "the closed tabs' icons are not one grey");
    assert.notEqual(icons()[4].style.color, rest[0], "the open tab's icon is not coloured");
    assert.equal(icons().some(c => c.style.background), false, "an icon still sits in a coloured box");
    const tabs = () => [...ui.container.querySelectorAll("[data-case-tab]")];
    assert.deepEqual(tabs().map(b => b.classList.contains("on")), [false, false, false, false, true]);
    await click(ui.container.querySelector('[data-case-tab="timeline"]'));
    assert.deepEqual(icons().map(c => c.dataset.tabChip), ["", "on", "", "", ""]);
    assert.deepEqual(tabs().map(b => b.classList.contains("on")), [false, true, false, false, false]);
    await ui.unmount();
});

/* ── v2 step B: the status card (2026-11-23) ─────────────────────────────── */

test("the status card leads with the next hearing, not a ring, a bar and the raw id", async () => {
    const { pktToday } = await import("../src/lib/bookingTime.js");
    const d = new Date(`${pktToday()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 5);
    api.__respond("getCaseTimeline", { data: { milestones: [
        { title: "Notice sent", date: "2026-11-01T10:00:00Z", completed: true },
        { title: "First hearing", date: d.toISOString(), completed: false },
    ], hearing_dates: [{ _id: "h1", date: d.toISOString(), time: "10:00", court: "Civil Court, Lahore", outcome: null }] } });
    const ui = await mountTracking({ case: "C1" });
    const hero = ui.container.querySelector("[data-case-hero]");
    assert.ok(hero, "no status card");
    assert.equal(hero.querySelector("[data-hero-headline]").textContent, "Your next hearing is in 5 days");
    assert.match(hero.textContent, /Civil Court, Lahore/);
    // The stage track is in the case header (2026-12-04), shown on every tab.
    assert.deepEqual([...ui.container.querySelectorAll("[data-case-bar] [data-hero-stages] [data-stage]")].map(s => s.getAttribute("data-stage")), ["done", "now"]);
    assert.doesNotMatch(ui.text(), /CASE ID|\d+% ?done/, "the old card's id box or ring is still there");
    await ui.unmount();
});

test("terms on this case lead the card, and Review terms highlights the request below it", async () => {
    const ui = await mountTracking({ case: "C2" });
    const hero = ui.container.querySelector("[data-case-hero]");
    assert.equal(hero.getAttribute("data-case-hero"), "warn");
    assert.equal(hero.querySelector("[data-hero-headline]").textContent, "Adv Sana sent you terms");
    assert.equal(ui.container.querySelector("[data-hire-requests]"), null, "the hire box shows before it is asked for (preview: on demand)");
    // Review terms is once on the page: in Your lawyer (right rail), not again in What happens now.
    assert.equal(ui.container.querySelectorAll('[data-hero-action="engagement"], [data-person-action="engagement"]').length, 1, "Review terms shown twice");
    await click(ui.container.querySelector('[data-hero-person] [data-person-action="engagement"]'));
    assert.ok(ui.container.querySelector('[data-engagement="E2"]').hasAttribute("data-focused"), "the request was not highlighted");
    const row = ui.container.querySelector('[data-engagement="E2"]');
    assert.match(row.querySelector("[data-eng-decline]").getAttribute("style"), /--danger/, "Decline is not in the danger colour");
    assert.match(row.querySelector("[data-eng-accept]").getAttribute("style"), /--brand-solid/, "Accept is not the brand button");
    const h = el => el.getAttribute("style").match(/height: (\d+)px/)?.[1];
    assert.deepEqual([row.querySelector("[data-eng-badge]"), row.querySelector("[data-eng-decline]"), row.querySelector("[data-eng-accept]")].map(h), ["36", "36", "36"], "chip and buttons differ in height");
    await ui.unmount();
});

test("with no milestones the stage line shows the case's journey from real facts (as the preview)", async () => {
    api.__respond("getCaseTimeline", { data: { milestones: [], hearing_dates: [] } });
    const ui = await mountTracking({ case: "C1" });
    const line = ui.container.querySelector("[data-hero-stages]");
    assert.ok(line, "no stage line on a case without milestones");
    const st = [...line.querySelectorAll("[data-stage]")].map(li => [li.getAttribute("data-stage"), li.querySelector("b").textContent]);
    // Only a hire REQUEST (not accepted): described is done, choosing a lawyer is where they are.
    assert.deepEqual(st, [["done", "Problem described"], ["now", "Choosing a lawyer"], ["next", "Case filed"], ["next", "Hearings"], ["next", "Decision"]]);
    assert.match(line.querySelector('[data-stage="now"]').textContent, /You are here/);
    assert.equal(ui.container.querySelector("[data-hero-no-stages]"), null);
    assert.equal(ui.container.querySelector("[data-hero-headline]").textContent, "Waiting for Adv Omar to reply");
    await ui.unmount();
});

/* ── v2 step C: your to-do (2026-11-23) ──────────────────────────────────── */

test("a fee due on the case is on the to-do, and Pay now opens that fee in Payments", async () => {
    api.__respond("listPayments", { data: [
        { id: "P1", case_id: "C1", amount: 5000, status: "created", purpose: "peshi_fee" },
        { id: "P2", case_id: "C2", amount: 9000, status: "created", purpose: "professional_fee" },
    ] });
    const ui = await mountTracking({ case: "C1" });
    const box = ui.container.querySelector("[data-case-todos]");
    assert.ok(box, "no to-do");
    const cards = [...box.querySelectorAll("[data-todo]")];
    assert.deepEqual(cards.map(c => c.getAttribute("data-todo")), ["pay"], "another case's fee, or nothing, was listed");
    assert.match(cards[0].textContent, /PKR 5,000/);
    await click([...cards[0].querySelectorAll("button")].find(b => /Pay now/.test(b.textContent)));
    await act(async () => { await new Promise(r => realSetTimeout(r, 40)); });
    assert.equal(ui.container.querySelector('[data-case-tab][aria-current="page"]').textContent, "Payments");
    assert.ok(ui.container.querySelector('[data-payment="P1"]')?.hasAttribute("data-focused"), "the fee was not opened");
    await ui.unmount();
});

test("with nothing waiting, the to-do says so instead of showing empty cards", async () => {
    api.__respond("listPayments", { data: [] });
    const ui = await mountTracking({ case: "C1" });
    const box = ui.container.querySelector("[data-case-todos]");
    assert.equal(box.getAttribute("data-case-todos"), "0");
    assert.match(box.textContent, /Nothing is waiting on you right now/);
    assert.equal(box.querySelectorAll("[data-todo]").length, 0);
    await ui.unmount();
});

/* ── v2 step D: updates feed + reply + details (2026-11-23) ──────────────── */

const withLawyer = () => api.__respond("listEngagements", { data: [
    { id: "E9", case_id: "C1", status: "accepted", lawyer_name: "Adv. Ayesha Khan", fee_amount: 40000, fee_type: "fixed", accepted_at: "2026-11-10T09:00:00Z" },
] });
const typeIn = async (input, value) => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
    await act(async () => { setter.call(input, value); input.dispatchEvent(new dom.window.Event("input", { bubbles: true })); });
};

test("the updates feed shows the case's real messages and fees, newest first", async () => {
    withLawyer();
    api.__respond("listMessages", { data: [
        { _id: "m1", sender_role: "lawyer", sender_name: "Adv. Ayesha Khan", text: "Hearing fixed for 2 Dec.", created_at: "2026-11-22T06:00:00Z" },
        { _id: "m0", sender_role: "client", text: "Any news?", created_at: "2026-11-20T06:00:00Z" },
    ] });
    api.__respond("listPayments", { data: [{ id: "P1", case_id: "C1", amount: 3000, status: "paid", purpose: "professional_fee", paid_at: "2026-11-21T06:00:00Z", created_at: "2026-11-19T06:00:00Z" }] });
    const ui = await mountTracking({ case: "C1" });
    const feed = ui.container.querySelector("[data-case-updates]");
    assert.ok(feed, "no updates feed");
    const kinds = [...feed.querySelectorAll("[data-update]")].map(u => u.getAttribute("data-update"));
    assert.deepEqual(kinds, ["msg", "fee", "msg", "fee"], "not newest first, or an invented update");
    assert.match(feed.textContent, /Hearing fixed for 2 Dec\./);
    assert.match(feed.textContent, /You paid/);
    await ui.unmount();
});

test("a reply is sent to the case conversation and the feed re-reads", async () => {
    withLawyer();
    api.__respond("listMessages", { data: [] });
    api.__respond("sendMessage", { data: { _id: "m2", sender_role: "client", text: "Thanks", created_at: new Date().toISOString() } });
    const ui = await mountTracking({ case: "C1" });
    const input = ui.container.querySelector("[data-case-reply]");
    assert.ok(input, "no reply box with a lawyer on the case");
    assert.match(input.getAttribute("placeholder"), /Write to Ayesha/);
    await typeIn(input, "Thanks");
    const reads = api.__calls("listMessages").length;
    await click(ui.container.querySelector("[data-case-send]"));
    await act(async () => { await new Promise(r => realSetTimeout(r, 30)); });
    // 2026-12-09: a third argument, the message's own key (a retry reuses it).
    const sent = api.__calls("sendMessage")[0].args;
    assert.deepEqual(sent.slice(0, 2), ["C1", "Thanks"]);
    assert.match(sent[2], /^cm-/);
    assert.ok(api.__calls("listMessages").length > reads, "the feed did not re-read after sending");
    await ui.unmount();
});

test("a failed send keeps the text and says why", async () => {
    withLawyer();
    api.__respond("sendMessage", { data: null, error: { message: "Network error" }, status: 0 });
    const ui = await mountTracking({ case: "C1" });
    await typeIn(ui.container.querySelector("[data-case-reply]"), "Hello");
    await click(ui.container.querySelector("[data-case-send]"));
    assert.equal(ui.container.querySelector("[data-case-reply]").value, "Hello");
    assert.match(ui.text(), /Network error/);
    await ui.unmount();
});

test("with no lawyer on the case there is no reply box, and it says when there will be", async () => {
    const ui = await mountTracking({ case: "C1" });
    assert.equal(ui.container.querySelector("[data-case-reply]"), null);
    assert.match(ui.container.querySelector("[data-case-updates]").textContent, /once a lawyer takes your case/);
    await ui.unmount();
});

test("details show the agreed fee, what was paid and what is due, from real records", async () => {
    withLawyer();
    api.__respond("listPayments", { data: [
        { id: "P1", case_id: "C1", amount: 3000, status: "paid" },
        { id: "P2", case_id: "C1", amount: 5000, status: "created" },
        { id: "P3", case_id: "C2", amount: 9000, status: "created" },
    ] });
    const ui = await mountTracking({ case: "C1" });
    const money = ui.container.querySelector('[data-details="money"]');
    assert.match(money.textContent, /Agreed feePKR 40,000/);
    assert.match(money.textContent, /PaidPKR 3,000/);
    assert.match(money.textContent, /DuePKR 5,000/, "another case's fee was counted, or the due fee is missing");
    await click([...money.querySelectorAll("button")].find(b => b.textContent === "Payments"));
    assert.equal(ui.container.querySelector('[data-case-tab][aria-current="page"]').textContent, "Payments");
    await ui.unmount();
});

/* ── v2 step E: My matters (2026-11-23) ──────────────────────────────────── */

test("/tracking with no case opens My matters, not silently the newest case", async () => {
    const ui = await mountTracking({});
    assert.ok(ui.container.querySelector("[data-my-matters]"), "the newest case was opened instead of the list");
    assert.equal(ui.container.querySelector("[data-case-hero]"), null);
    const rows = [...ui.container.querySelectorAll("[data-matter]")];
    assert.equal(rows.length, 2);
    // Terms waiting on Rent dispute (C2) put it first, with the same sentence as its status card.
    assert.equal(rows[0].getAttribute("data-matter"), "C2");
    assert.equal(rows[0].querySelector("[data-matter-headline]").textContent, "Adv Sana sent you terms");
    assert.match(ui.container.querySelector("[data-matters-summary]").textContent, /1 thing is waiting on you/);
    await ui.unmount();
});

test("the old /cases alias canonicalizes to My Matters and keeps navigation working", async () => {
    dom.window.history.replaceState(null, "", "/cases");
    const ui = await mountTracking({});
    assert.ok(ui.container.querySelector("[data-my-matters]"));
    assert.equal(dom.window.location.pathname, "/tracking");
    await ui.unmount();
});

test("Open case opens that case, and My matters in the case bar goes back to the list", async () => {
    const ui = await mountTracking({});
    await click(ui.container.querySelector('[data-open-matter="C1"]'));
    assert.equal(ui.container.querySelector("[data-case-bar-title]").textContent, "Newest matter");
    assert.ok(ui.container.querySelector("[data-case-hero]"));
    await click(ui.container.querySelector("[data-to-matters]"));
    assert.ok(ui.container.querySelector("[data-my-matters]"), "My matters did not go back to the list");
    await ui.unmount();
});

test("a link naming only a tab opens My matters, never an unrelated case", async () => {
    const ui = await mountTracking({ tab: "payments" });
    assert.ok(ui.container.querySelector("[data-my-matters]"));
    assert.equal(ui.container.querySelector("[data-case-hero]"), null);
    await ui.unmount();
});

test("My matters counts appointment times that require the client", async () => {
    api.__respond("listAppointments", { data: { items: [
        { id: "A-WAIT", case_id: "C1", status: "pending", lawyer_name: "Adv Noor",
            time_suggestion: { options: ["2099-12-01T10:00:00Z"] } },
    ], page: 1, pages: 1, total: 1 } });
    const ui = await mountTracking({});
    assert.match(ui.container.querySelector("[data-matters-summary]").textContent, /2 things are waiting on you/);
    const row = ui.container.querySelector('[data-matter="C1"]');
    assert.match(row.textContent, /Choose a consultation time/);
    await ui.unmount();
});

test("a case-less appointment action is shown under Other actions and opens exactly", async () => {
    api.__respond("listAppointments", { data: { items: [
        { id: "A-FREE", case_id: null, status: "pending", lawyer_name: "Adv Noor",
            time_suggestion: { options: ["2099-12-01T10:00:00Z"] } },
    ], page: 1, pages: 1, total: 1 } });
    const ui = await mountTracking({});
    assert.ok(ui.container.querySelector("[data-other-actions]"));
    assert.match(ui.container.querySelector("[data-matters-summary]").textContent, /2 things are waiting on you/);
    await click(ui.container.querySelector('[data-other-action="A-FREE"] button'));
    assert.equal(nav().pushed.at(-1), "/appointments?appointment=A-FREE");
    await ui.unmount();
});

test("no matters yet says so, with a way to start one", async () => {
    api.__respond("listCases", { data: { items: [] } });
    const ui = await mountTracking({});
    assert.ok(ui.container.querySelector("[data-matters-empty]"));
    assert.match(ui.text(), /No cases yet/);
    await ui.unmount();
});

test("a failed read of the matters says so instead of 'no matters'", async () => {
    api.__respond("listCases", { data: null, error: { message: "Network error" }, status: 0 });
    const ui = await mountTracking({});
    assert.ok(ui.container.querySelector("[data-matters-error]"));
    assert.equal(ui.container.querySelector("[data-matters-empty]"), null);
    await ui.unmount();
});

/* ── review item 1: a failed read is never "nothing waiting" (2026-11-23) ─── */

const FAIL = { data: null, error: { message: "Network error" }, status: 0 };

test("a failed fees read says the to-do could not be checked, never 'Nothing is waiting'", async () => {
    api.__respond("listPayments", FAIL);
    const ui = await mountTracking({ case: "C1" });
    const box = ui.container.querySelector("[data-case-todos]");
    assert.equal(box.getAttribute("data-todos-state"), "error");
    assert.doesNotMatch(box.textContent, /Nothing is waiting/);
    assert.match(box.textContent, /Couldn't check your fees\. Something may be waiting on you\./);
    // Try again re-reads, and a good answer clears it.
    api.__respond("listPayments", { data: [] });
    const calls = api.__calls("listPayments").length;
    await click([...box.querySelectorAll("button")].find(b => b.textContent === "Try again"));
    await act(async () => { await new Promise(r => realSetTimeout(r, 30)); });
    assert.ok(api.__calls("listPayments").length > calls, "Try again did not read again");
    assert.match(ui.container.querySelector("[data-case-todos]").textContent, /Nothing is waiting on you right now/);
    await ui.unmount();
});

test("V2 documents switched off are 'none', not a failure", async () => {
    api.__respond("myDocumentsV2", { data: null, status: 404, error: { code: "feature_disabled", message: "off" } });
    const ui = await mountTracking({ case: "C1" });
    assert.equal(ui.container.querySelector("[data-case-todos]").getAttribute("data-todos-state"), "ready");
    await ui.unmount();
});

test("a failed hire-request read never claims 'No lawyer on this case yet'", async () => {
    api.__respond("listEngagements", FAIL);
    api.__respond("getCaseTimeline", { data: { milestones: [], hearing_dates: [] } });
    const ui = await mountTracking({ case: "C1" });
    const hero = ui.container.querySelector("[data-case-hero]");
    assert.equal(hero.querySelector("[data-hero-headline]").textContent, "Couldn't check this case's latest status");
    assert.doesNotMatch(hero.textContent, /No lawyer on this case yet|Find a lawyer/);
    api.__respond("listEngagements", { data: [] });
    await click(hero.querySelector('[data-hero-action="retry-engagements"]'));
    await act(async () => { await new Promise(r => realSetTimeout(r, 30)); });
    assert.equal(ui.container.querySelector("[data-hero-headline]").textContent, "No lawyer on this case yet");
    await ui.unmount();
});

test("details say a failed read instead of PKR 0 or 0 documents", async () => {
    api.__respond("listPayments", FAIL);
    api.__respond("listDocuments", FAIL);
    const ui = await mountTracking({ case: "C1" });
    const money = ui.container.querySelector('[data-details="money"]');
    const files = ui.container.querySelector('[data-details="files"]');
    assert.match(money.textContent, /Couldn't load the fees on this case/);
    assert.doesNotMatch(money.textContent, /PKR 0/);
    assert.match(files.textContent, /Couldn't load this case's documents/);
    assert.match(ui.container.querySelector("[data-case-updates]").textContent, /Couldn't load the fees and documents on this case/);
    assert.equal(ui.container.querySelector("[data-updates-empty]"), null, "'Nothing has happened' was shown over failed reads");
    await ui.unmount();
});

test("My matters says it could not check, instead of 'Nothing is waiting'", async () => {
    api.__respond("listMeetingProposals", FAIL);
    api.__respond("listEngagements", { data: [] });
    const ui = await mountTracking({});
    const summary = ui.container.querySelector("[data-matters-summary]");
    assert.match(summary.textContent, /Couldn't check your meeting times/);
    assert.doesNotMatch(summary.textContent, /Nothing is waiting/);
    assert.ok([...ui.container.querySelectorAll("[data-matter]")].every(r => /Couldn't check/.test(r.textContent)), "a case claimed nothing was waiting");
    await ui.unmount();
});

/* ── review item 1, round 2: stale data, assigned lawyers, partial counts ─── */

const notify = async (n) => {
    const { broadcastNotification } = await import("../src/lib/notificationTarget.js");
    await act(async () => { broadcastNotification(n); });
    await act(async () => { await new Promise(r => realSetTimeout(r, 30)); });
};

test("an empty list that then fails to refresh no longer says 'Nothing is waiting'", async () => {
    const ui = await mountTracking({ case: "C1" });
    const box = () => ui.container.querySelector("[data-case-todos]");
    assert.match(box().textContent, /Nothing is waiting on you right now/);
    // A fee is requested; the refresh its notification triggers fails.
    api.__respond("listPayments", FAIL);
    await notify({ type: "payment_requested", payload: { case_id: "C1", payment_id: "P9" } });
    assert.equal(box().getAttribute("data-todos-state"), "error");
    assert.doesNotMatch(box().textContent, /Nothing is waiting/);
    assert.match(box().textContent, /Couldn't check your fees/);
    await ui.unmount();
});

test("a case WITH a lawyer whose hire request cannot be read shows a warning and Try again", async () => {
    api.__respond("listCases", { data: { items: [{ ...caseRow("C1", "Newest matter"), lawyer_id: "L1" }] } });
    api.__respond("listEngagements", FAIL);
    api.__respond("getCaseTimeline", { data: { milestones: [], hearing_dates: [] } });
    const ui = await mountTracking({ case: "C1" });
    const hero = ui.container.querySelector("[data-case-hero]");
    assert.equal(hero.querySelector("[data-hero-headline]").textContent, "Couldn't check this case's latest status");
    assert.doesNotMatch(hero.textContent, /is working on your case/, "the card claimed the lawyer is working over a failed read");
    assert.ok(hero.querySelector('[data-hero-action="retry-engagements"]'), "no Try again");
    await ui.unmount();
});

test("a hearing still leads when the hire request cannot be read, but a warning says it may be out of date", async () => {
    const { pktToday } = await import("../src/lib/bookingTime.js");
    const d = new Date(`${pktToday()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 3);
    api.__respond("listCases", { data: { items: [{ ...caseRow("C1", "Newest matter"), lawyer_id: "L1" }] } });
    api.__respond("listEngagements", FAIL);
    api.__respond("getCaseTimeline", { data: { milestones: [], hearing_dates: [{ _id: "h1", date: d.toISOString(), outcome: null }] } });
    const ui = await mountTracking({ case: "C1" });
    const hero = ui.container.querySelector("[data-case-hero]");
    assert.equal(hero.querySelector("[data-hero-headline]").textContent, "Your next hearing is in 3 days");
    assert.match(hero.querySelector("[data-hero-warning]").textContent, /Couldn't check the latest on your hire request/);
    await ui.unmount();
});

test("My matters marks a partial count as unfinished while a check is still running", async () => {
    api.__respond("listPayments", { data: [{ id: "P1", case_id: "C1", amount: 5000, status: "created" }] });
    api.__respond("listMeetingProposals", () => new Promise(() => {}));   // still loading
    api.__respond("listEngagements", { data: [] });
    const ui = await mountTracking({});
    const summary = ui.container.querySelector("[data-matters-summary]").textContent;
    assert.match(summary, /1 thing found so far · Still checking…/);
    assert.doesNotMatch(summary, /is waiting on you across your matters/, "a partial count was shown as final");
    await ui.unmount();
});

test("the to-do marks a partial list as unfinished while a check is still running", async () => {
    api.__respond("listPayments", { data: [{ id: "P1", case_id: "C1", amount: 5000, status: "created" }] });
    api.__respond("listMeetingProposals", () => new Promise(() => {}));
    const ui = await mountTracking({ case: "C1" });
    assert.match(ui.container.querySelector("[data-case-todos]").textContent, /1 found so far · Still checking…/);
    await ui.unmount();
});

test("hire requests that fail to refresh keep the list but say it may be out of date", async () => {
    const ui = await mountTracking({ case: "C1", engagement: "E1" });
    assert.equal(ui.container.querySelector("[data-hire-requests-stale]"), null);
    api.__respond("listEngagements", FAIL);
    await notify({ type: "engagement_terms_proposed", payload: { case_id: "C1", engagement_id: "E1" } });
    assert.ok(ui.container.querySelector("[data-hire-requests-stale]"), "a failed refresh was shown as current");
    assert.ok(ui.container.querySelector('[data-engagement="E1"]'), "the list was dropped");
    await ui.unmount();
});

/* ── review item 2: a fee link without a case opens All my payments ───────── */

test("a fee link with no case opens All my payments with no case header", async () => {
    api.__respond("listPayments", { data: [
        { id: "P1", case_id: "C1", amount: 3000, status: "paid", purpose: "peshi_fee" },
        { id: "P3", case_id: "C2", amount: 9000, status: "failed", purpose: "professional_fee" },
    ] });
    const ui = await mountTracking({ view: "payments", payment: "P3" });
    await act(async () => { await new Promise(r => realSetTimeout(r, 30)); });
    assert.ok(ui.container.querySelector("[data-all-payments]"), "not the All my payments view");
    assert.equal(ui.container.querySelector("[data-case-bar]"), null, "a case header was shown over the fee");
    assert.equal(ui.container.querySelector("[data-case-hero]"), null);
    assert.ok(ui.container.querySelector('[data-payment="P1"]') && ui.container.querySelector('[data-payment="P3"]'), "not every fee is listed");
    assert.ok(ui.container.querySelector('[data-payment="P3"]').hasAttribute("data-focused"));
    await ui.unmount();
});

test("an old link naming a payment but no case also opens All my payments", async () => {
    api.__respond("listPayments", { data: [{ id: "P3", case_id: "C2", amount: 9000, status: "failed" }] });
    const ui = await mountTracking({ tab: "payments", payment: "P3" });
    assert.ok(ui.container.querySelector("[data-all-payments]"));
    assert.equal(ui.container.querySelector("[data-case-bar]"), null);
    await ui.unmount();
});

test("My matters links to All my payments, and back", async () => {
    const ui = await mountTracking({});
    await click(ui.container.querySelector("[data-open-all-payments]"));
    assert.ok(ui.container.querySelector("[data-all-payments]"));
    await click(ui.container.querySelector("[data-all-payments] [data-to-matters]"));
    assert.ok(ui.container.querySelector("[data-my-matters]"));
    await ui.unmount();
});

/* ── review item 3: Back and Forward step through Tracking (2026-11-23) ───── */

const back = async () => { await act(async () => { dom.window.history.back(); await new Promise(r => realSetTimeout(r, 60)); }); };
const forward = async () => { await act(async () => { dom.window.history.forward(); await new Promise(r => realSetTimeout(r, 60)); }); };
const activeTab = ui => ui.container.querySelector('[data-case-tab][aria-current="page"]')?.textContent;

test("a tab is a history entry: Back returns to the previous tab, Forward again", async () => {
    dom.window.history.replaceState(null, "", "/tracking");
    const ui = await mountTracking({ case: "C1" });
    assert.equal(activeTab(ui), "Overview");
    await click(ui.container.querySelector('[data-case-tab="timeline"]'));
    assert.equal(dom.window.location.search, "?case=C1&tab=timeline");
    assert.equal(activeTab(ui), "Timeline");
    await back();
    assert.equal(activeTab(ui), "Overview", "Back did not return to the previous tab");
    await forward();
    assert.equal(activeTab(ui), "Timeline", "Forward did not return to the tab");
    await ui.unmount();
});

test("opening a case from My matters is a history entry: Back returns to My matters", async () => {
    dom.window.history.replaceState(null, "", "/tracking");
    const ui = await mountTracking({});
    // C1 has nothing waiting, so its button is a plain "Open case" (C2's is
    // "Review terms", which opens on the request -- tested on its own).
    await click(ui.container.querySelector('[data-open-matter="C1"]'));
    assert.equal(dom.window.location.search, "?case=C1&tab=summary");
    assert.ok(ui.container.querySelector("[data-case-hero]"));
    await back();
    assert.ok(ui.container.querySelector("[data-my-matters]"), "Back did not return to My matters");
    await ui.unmount();
});

test("All my payments is a history entry, and its back link is a visible button", async () => {
    dom.window.history.replaceState(null, "", "/tracking");
    const ui = await mountTracking({});
    await click(ui.container.querySelector("[data-open-all-payments]"));
    assert.equal(dom.window.location.search, "?view=payments");
    const link = ui.container.querySelector("[data-all-payments] [data-to-matters]");
    assert.equal(link.tagName, "BUTTON");
    assert.match(link.textContent, /My Cases/);
    assert.ok(link.querySelector("svg"), "the back link has no arrow");
    await back();
    assert.ok(ui.container.querySelector("[data-my-matters]"), "Back did not leave All my payments");
    await ui.unmount();
});

/* ── Documents + Payments tabs, redesigned (2026-11-23, approved preview) ─── */

const v2doc = (id, title, review_status, over = {}) => ({ id, title, review_status, case_id: "C1", revision_id: "r" + id,
    pdf_sha256: "h" + id, downloadable: true, created_at: "2026-11-20T05:00:00Z", ...over });

test("documents: a returned document leads under Needs you, once, and the rest is a plain list", async () => {
    api.__respond("myDocumentsV2", { data: { items: [v2doc("v1", "Written statement", "returned"), v2doc("v2", "Plaint", "approved")] } });
    const ui = await mountTracking({ case: "C1", tab: "documents" });
    const need = ui.container.querySelector("[data-docs-needs-you]");
    assert.ok(need, "no Needs you section");
    assert.ok(need.querySelector('[data-doc="v1"]'), "the returned document is not under Needs you");
    assert.match(need.textContent, /Your lawyer sent it back/);
    assert.equal(ui.container.querySelectorAll('[data-doc="v1"]').length, 1, "the returned document is listed twice");
    const row = ui.container.querySelector('[data-doc="v2"]');
    assert.equal(row.querySelector("[data-doc-status]").textContent, "Final", "not the app's own status word");
    const labels = [...row.querySelectorAll("button")].map(b => b.textContent);
    assert.deepEqual(labels, ["Open", "Download"]);
    assert.doesNotMatch(ui.text(), /from your lawyer|from you/, "who shared it is not on record");
    await ui.unmount();
});

test("documents: nothing on the case is one friendly panel, with no toolbar or '0 files'", async () => {
    const ui = await mountTracking({ case: "C1", tab: "documents" });
    const empty = ui.container.querySelector("[data-docs-empty]");
    assert.ok(empty, "no empty state");
    assert.match(empty.textContent, /No documents on this case yet/);
    assert.ok(empty.querySelector("[data-draft-document]"));
    assert.equal(ui.container.querySelector('select[aria-label="Sort documents"]'), null);
    assert.doesNotMatch(ui.text(), /0 files/);
    await ui.unmount();
});

test("documents: search appears only above 5, and a version without a PDF says so", async () => {
    const six = ["a", "b", "c", "d", "e", "f"].map(k => v2doc(k, "Doc " + k, "approved"));
    api.__respond("myDocumentsV2", { data: { items: six } });
    let ui = await mountTracking({ case: "C1", tab: "documents" });
    assert.ok(ui.container.querySelector('input[placeholder="Search"]'), "no search with 6 documents");
    await ui.unmount();
    api.__respond("myDocumentsV2", { data: { items: [v2doc("a", "Doc a", "approved"), v2doc("b", "Doc b", "none", { downloadable: false })] } });
    ui = await mountTracking({ case: "C1", tab: "documents" });
    assert.equal(ui.container.querySelector('input[placeholder="Search"]'), null, "search over 2 documents");
    const noPdf = ui.container.querySelector('[data-doc="b"]');
    assert.match(noPdf.textContent, /PDF not ready yet/);
    assert.equal(noPdf.querySelectorAll("button").length, 0, "Open/Download offered without a PDF");
    await ui.unmount();
});

/* ── long intake titles (2026-11-25): shortened, the full text in the tooltip ── */
test("My matters and the case bar shorten an intake-question title, keeping it in the tooltip", async () => {
    const long = "My name is Imran Ali and I live in Village Chak 45, Tehsil Kasur, District Kasur and my landlord will not give my money back";
    api.__respond("listCases", { data: { items: [{ _id: "C1", title: long, status: "open", case_number: "ATT-1" }, caseRow("C2", "Rent dispute")] } });
    let ui = await mountTracking({});
    // The Next step cell is text only: no status chip repeating the sentence (2026-12-04).
    assert.equal(ui.container.querySelector('[data-matter="C1"] [data-matter-side] [data-case-badge]'), null, "a status chip is back in Next step");
    assert.ok(ui.container.querySelector('[data-matter="C1"] [data-matter-side] [data-matter-headline]').textContent.trim());
    const t1 = ui.container.querySelector('[data-matter="C1"] [data-matter-title]');
    assert.ok(t1.textContent.length <= 60 && t1.textContent.endsWith("…"), `card title not shortened: ${t1.textContent}`);
    assert.equal(t1.getAttribute("title"), long);
    await ui.unmount();
    ui = await mountTracking({ case: "C1", tab: "summary" });
    const bar = ui.container.querySelector("[data-case-bar-title]");
    assert.ok(bar.textContent.length < long.length, "case bar shows the whole intake text");
    assert.match(ui.container.querySelector("[data-case-bar-number]").textContent, /ATT-1/);
    assert.equal(bar.getAttribute("title"), long);
    await ui.unmount();
});

/* ── My matters, as the approved preview (2026-11-25) ───────────────────── */
test("My matters: a case without milestones shows its 5-stage journey, and no status pill", async () => {
    const ui = await mountTracking({});
    const card = ui.container.querySelector('[data-matter="C1"]');
    const segs = [...card.querySelectorAll("[data-matter-journey] [data-seg]")].map(s => s.getAttribute("data-seg"));
    assert.deepEqual(segs, ["done", "now", "next", "next", "next"]);
    assert.match(card.querySelector("[data-matter-stage]").textContent, /^Stage 2 of 5 · Choosing a lawyer$/);
    assert.doesNotMatch(card.textContent, /No steps added yet/);
    assert.doesNotMatch(card.querySelector("[data-matter-title]").parentElement.textContent, /Awaiting Lawyer|\bOpen\b/, "a status pill in the title row");
    await ui.unmount();
});

test("My matters: terms waiting say 'Review terms' and open the case on that request", async () => {
    const ui = await mountTracking({});
    const btn = ui.container.querySelector('[data-next-action="C2"]');
    assert.equal(btn.textContent, "Review terms");
    // C1 already has a request out to a lawyer: nothing waits on the client.
    assert.equal(ui.container.querySelector('[data-next-action="C1"]').textContent, "Open case");
    assert.equal(ui.container.querySelector('[data-open-matter="C1"]').getAttribute("aria-label"), "Open case");
    await click(btn);
    assert.match(dom.window.location.search, /case=C2.*engagement=E2/, "the address does not name the request");
    const row = ui.container.querySelector('[data-hire-requests] [data-engagement="E2"]');
    assert.ok(row, "the hire request box did not open on the case");
    assert.ok(row.hasAttribute("data-focused"));
    await ui.unmount();
});

test("My matters: a draft shows as 'Not submitted yet' with Continue intake (as the preview)", async () => {
    api.__respond("listCases", { data: { items: [caseRow("C1", "Newest matter"), { ...caseRow("D1", "Share in father's house"), status: "draft", case_type: "property" }] } });
    const ui = await mountTracking({});
    assert.equal(ui.container.querySelector('[data-matter="D1"]'), null, "a draft was listed as a case");
    const draft = ui.container.querySelector('[data-draft-matter="D1"]');
    assert.ok(draft, "the draft is missing");
    assert.match(draft.textContent, /Share in father's house/);
    assert.match(draft.textContent, /Not submitted yet/);
    assert.equal(draft.querySelector("[data-continue-intake]").getAttribute("href"), "/intake?case=D1");   // THIS draft (2026-12-09)
    assert.match(ui.container.querySelector('[data-case-filter="drafts"]').textContent, /Drafts\s*1/);
    assert.match(ui.container.querySelector('[data-case-filter="closed"]').textContent, /Closed\s*0/);
    // The Drafts tab lists only drafts; In progress never lists one.
    await click(ui.container.querySelector('[data-case-filter="drafts"]'));
    assert.ok(ui.container.querySelector('[data-draft-matter="D1"]'));
    assert.equal(ui.container.querySelector('[data-matter="C1"]'), null, "a case is under Drafts");
    await click(ui.container.querySelector('[data-case-filter="progress"]'));
    assert.equal(ui.container.querySelector('[data-draft-matter="D1"]'), null, "a draft is under In progress");
    await ui.unmount();
});

test("My matters: the side panel adds the to-do's detail (amount, date) under its title", async () => {
    api.__respond("listPayments", { data: [{ id: "P1", case_id: "C1", status: "created", amount: 5000, purpose: "peshi_fee", expires_at: "2026-11-28T10:00:00Z", created_at: "2026-11-21T10:00:00Z" }] });
    const ui = await mountTracking({});
    const sub = ui.container.querySelector('[data-matter="C1"] [data-matter-next-sub]');
    assert.ok(sub, "no detail line under the waiting item");
    assert.match(sub.textContent, /PKR 5,000/);
    assert.match(sub.textContent, /Pay by 28 Nov/);
    await ui.unmount();
});

test("My Cases boxes: a card waiting on the client has the gold button, the rest the cyan one (2026-12-03)", async () => {
    api.__respond("listPayments", { data: [{ id: "P1", case_id: "C1", status: "created", amount: 5000, purpose: "peshi_fee" }] });
    const ui = await mountTracking({});
    const btns = [...ui.container.querySelectorAll("[data-open-matter]")];
    assert.ok(btns.length >= 2);
    for (const b of btns) {
        const waiting = Number(b.closest("[data-matter]").getAttribute("data-waiting")) > 0;
        const style = b.getAttribute("style");
        assert.doesNotMatch(style, /brand-solid/, "a card button competes with the page's one mint action");
        if (waiting) assert.doesNotMatch(style, /#8AE7F2|rgb\(138, 231, 242\)/i, "a waiting card's button is not gold");
        else assert.match(style, /#8AE7F2|rgb\(138, 231, 242\)/i, "an Open case button is not the chosen cyan gradient");
    }
    // What needs the client also leads the page, as a strip with its own gold button.
    assert.ok(ui.container.querySelector('[data-needs-strip="C1"] [data-needs-open="C1"]'), "no Needs you strip for the fee");
    await ui.unmount();
});

test("the case card's lawyer-panel buttons stand apart from the tinted panel", async () => {
    const ui = await mountTracking({ case: "C1" });
    const acts = [...ui.container.querySelectorAll("[data-person-action]")];
    assert.ok(acts.length > 0);
    for (const b of acts) assert.match(b.style.background, /--surface-2/);
    await ui.unmount();
});

test("My matters: closed matters sit under the Closed tab, and the Closed card opens them", async () => {
    api.__respond("listCases", { data: { items: [caseRow("C1", "Newest matter"), { ...caseRow("C9", "Old settled case"), status: "closed" }] } });
    const ui = await mountTracking({});
    assert.equal(ui.container.querySelector('[data-matter="C9"]'), null, "a closed matter is listed with the live ones");
    const tab = ui.container.querySelector('[data-case-filter="closed"]');
    assert.match(tab.textContent, /Closed\s*1/);
    await click(tab);
    assert.ok(ui.container.querySelector('[data-matter="C9"]'));
    assert.equal(ui.container.querySelector('[data-matter="C1"]'), null);
    await click(ui.container.querySelector('[data-case-filter="all"]'));
    await click(ui.container.querySelector('[data-pipe-stage="closed"]'));
    assert.ok(ui.container.querySelector('[data-matter="C9"]'), "the Closed card did not show closed cases");
    await ui.unmount();
});

/* ── board 1: "Agreements on this matter" (2026-11-25) ───────────────────── */

const hiredOnC1 = () => api.__respond("listEngagements", { data: [
    { id: "E1", case_id: "C1", status: "accepted", lawyer_name: "Adv Ayesha Khan" }] });
const agr = (id, title, over = {}) => ({ id, _id: id, title, case_id: "C1", status: "pending", signed_count: 1, total_parties: 2,
    parties: [{ user_id: "u1", full_name: "Me", signed: true }, { user_id: "L1", full_name: "Adv Ayesha Khan", signed: false }],
    updated_at: "2026-11-24T05:00:00Z", ...over });

test("matter agreements: this matter's agreements, in the app's words, each opening the one Agreements page", async () => {
    hiredOnC1();
    api.__respond("listAgreements", { data: { items: [
        agr("G1", "Rent agreement — 12 months"),
        agr("G2", "Settlement terms", { status: "cancelled",
            declined: { by_user_id: "L1", by_name: "Adv Ayesha Khan", at: "2026-11-24T05:00:00Z", reason: "The fee clause is wrong." } }),
        agr("G3", "Engagement letter", { status: "executed" }),
    ], pages: 1 } });
    const ui = await mountTracking({ case: "C1", tab: "documents" });
    const box = ui.container.querySelector("[data-matter-agreements]");
    assert.ok(box, "no Agreements on this matter section");
    assert.ok(api.__calls("listAgreements").some(c => c.args[0]?.case_id === "C1"), "not asked for this matter only");
    assert.match(box.textContent, /With Adv Ayesha Khan, your lawyer on this case/);
    const status = id => box.querySelector(`[data-matter-agreement="${id}"] [data-agreement-status]`).textContent;
    assert.equal(status("G1"), "Waiting for Adv Ayesha Khan");
    assert.equal(status("G2"), "Declined by Adv Ayesha Khan");
    assert.match(box.querySelector('[data-matter-agreement="G2"] [data-agreement-reason]').textContent, /The fee clause is wrong\./);
    assert.equal(status("G3"), "Signed by everyone");
    await click([...box.querySelector('[data-matter-agreement="G1"]').querySelectorAll("button")].find(b => b.textContent === "Open"));
    assert.equal(nav().pushed.at(-1), "/agreements?agreement=G1");
    // "New agreement" follows the SERVER's builder switch; unanswered here
    // (GET /agreements/capabilities), so it is off: no button (fail closed).
    assert.equal(box.querySelector("[data-new-matter-agreement]"), null);
    await ui.unmount();
});

test("matter agreements: with the server's builder on, New agreement opens the builder FOR this matter", async () => {
    const builder = await import("../src/components/client/useAgreementBuilder.js");
    builder.__resetAgreementBuilder();
    hiredOnC1();
    api.__respond("getAgreementCapabilities", { data: { diy_builder: true }, error: null });
    api.__respond("listAgreements", { data: { items: [], pages: 1 } });
    try {
        const ui = await mountTracking({ case: "C1", tab: "documents" });
        const btn = ui.container.querySelector("[data-new-matter-agreement]");
        assert.ok(btn, "no New agreement with the builder on");
        await click(btn);
        assert.equal(nav().pushed.at(-1), "/agreements?case=C1");
        await ui.unmount();
    } finally { builder.__resetAgreementBuilder(); }
});

test("matter agreements: none yet, no lawyer, and a failed read each say so", async () => {
    hiredOnC1();
    api.__respond("listAgreements", { data: { items: [], pages: 1 } });
    let ui = await mountTracking({ case: "C1", tab: "documents" });
    assert.match(ui.container.querySelector("[data-matter-agreements-empty]").textContent, /No agreements on this case yet/);
    await ui.unmount();

    api.__respond("listEngagements", { data: [] });
    ui = await mountTracking({ case: "C1", tab: "documents" });
    assert.match(ui.container.querySelector("[data-matter-agreements-empty]").textContent, /need a lawyer on it/);
    await ui.unmount();

    api.__respond("listAgreements", { data: null, error: { message: "boom" } });
    ui = await mountTracking({ case: "C1", tab: "documents" });
    assert.ok(ui.container.querySelector("[data-matter-agreements-error]"), "a failed read shown as 'none'");
    assert.equal(ui.container.querySelector("[data-matter-agreements-empty]"), null);
    await ui.unmount();
});

test("matter agreements: a lawyer's decline shows without a reload", async () => {
    hiredOnC1();
    api.__respond("listAgreements", { data: { items: [agr("G1", "Rent agreement")], pages: 1 } });
    const ui = await mountTracking({ case: "C1", tab: "documents" });
    const { broadcastNotification } = await import("../src/lib/notificationTarget.js");
    api.__respond("listAgreements", { data: { items: [agr("G1", "Rent agreement", { status: "cancelled",
        declined: { by_user_id: "L1", by_name: "Adv Ayesha Khan", at: null, reason: "Not now." } })], pages: 1 } });
    await act(async () => { broadcastNotification({ type: "agreement_declined", payload: { agreement_id: "G1", case_id: "C1" } }); });
    await act(async () => { await new Promise(r => realSetTimeout(r, 80)); });
    assert.match(ui.container.querySelector('[data-matter-agreement="G1"]').textContent, /Declined by Adv Ayesha Khan.*Not now\./s);
    await ui.unmount();
});

test("matter agreements: ?agreement= highlights that row and keeps it in the address", async () => {
    hiredOnC1();
    api.__respond("listAgreements", { data: { items: [agr("G1", "Rent agreement"), agr("G2", "Other one")], pages: 1 } });
    const ui = await mountTracking({ case: "C1", tab: "documents", agreement: "G1" });
    const g1 = ui.container.querySelector('[data-matter-agreement="G1"]');
    assert.ok(g1.hasAttribute("data-focused"), "the linked agreement is not highlighted");
    assert.equal(ui.container.querySelector('[data-matter-agreement="G2"]').hasAttribute("data-focused"), false);
    assert.equal(ui.container.querySelector("[data-matter-agreement-missing]"), null);
    assert.match(dom.window.location.search, /agreement=G1/, "the address dropped the agreement");
    await ui.unmount();
});

test("matter agreements: an ?agreement= that is not on this matter says so", async () => {
    hiredOnC1();
    api.__respond("listAgreements", { data: { items: [agr("G1", "Rent agreement")], pages: 1 } });
    const ui = await mountTracking({ case: "C1", tab: "documents", agreement: "NOPE" });
    assert.match(ui.container.querySelector("[data-matter-agreement-missing]").textContent, /not on this case/);
    assert.equal(ui.container.querySelector("[data-focused]"), null);
    await ui.unmount();
});

test("matter agreements: an agreement waiting for the client says so and offers Review & sign", async () => {
    const { matterAgreementView } = await import("../src/components/client/ModTracking.jsx");
    const v = matterAgreementView(agr("G9", "Letter", { parties: [{ user_id: "L1", full_name: "Adv A", signed: true }, { user_id: "u1", signed: false }] }), "u1");
    assert.equal(v.status, "Waiting for your signature");
    assert.equal(v.mine, true);
    assert.equal(matterAgreementView(agr("G8", "X", { status: "cancelled", declined: { by_user_id: "u1", by_name: "Me" } }), "u1").status, "You declined it");
    assert.equal(matterAgreementView(agr("G7", "X", { status: "cancelled" })).status, "Cancelled");
});

test("payments: one fee due is the big card with one Pay, and is not repeated in the history", async () => {
    api.__respond("listPayments", { data: [
        { id: "P1", case_id: "C1", amount: 5000, status: "created", purpose: "peshi_fee", expires_at: "2026-11-27T10:00:00Z", payee_snapshot: { name: "Adv. Ayesha" } },
        { id: "P2", case_id: "C1", amount: 3000, status: "paid", purpose: "professional_fee", paid_at: "2026-11-11T10:00:00Z" },
    ] });
    const ui = await mountTracking({ case: "C1", tab: "payments" });
    const card = ui.container.querySelector("[data-amount-due]");
    assert.ok(card, "no amount-due card");
    assert.match(card.textContent, /PKR 5,000/);
    assert.match(card.textContent, /Pay by 27 Nov/);
    assert.equal(ui.container.querySelectorAll('[data-payment="P1"]').length, 1, "the due fee is shown twice");
    const hist = ui.container.querySelector("[data-payment-history]");
    assert.ok(hist.querySelector('[data-payment="P2"]'));
    assert.match(hist.textContent, /Receipt ↓/);
    await ui.unmount();
});

test("payments: two fees due show their total and one Pay each; nothing due says so", async () => {
    api.__respond("listPayments", { data: [
        { id: "P1", case_id: "C1", amount: 5000, status: "created", purpose: "peshi_fee" },
        { id: "P3", case_id: "C1", amount: 2000, status: "failed", purpose: "professional_fee" },
    ] });
    let ui = await mountTracking({ case: "C1", tab: "payments" });
    const card = ui.container.querySelector("[data-amount-due]");
    assert.match(card.textContent, /2 fees due/);
    assert.match(card.textContent, /PKR 7,000/);
    const pays = [...card.querySelectorAll("button")].map(b => b.textContent);
    assert.equal(pays.length, 2);
    assert.ok(pays.some(l => /Try again · Pay PKR 2,000/.test(l)), "a failed fee is not payable again");
    await ui.unmount();
    api.__respond("listPayments", { data: [{ id: "P2", case_id: "C1", amount: 3000, status: "paid", purpose: "professional_fee" }] });
    ui = await mountTracking({ case: "C1", tab: "payments" });
    assert.ok(ui.container.querySelector("[data-nothing-due]"), "no 'nothing due' line");
    assert.equal(ui.container.querySelector("[data-amount-due]"), null);
    await ui.unmount();
});

test("payments: the agreed-fee line counts professional fees only, and only for a fixed fee", async () => {
    api.__respond("listEngagements", { data: [{ id: "E9", case_id: "C1", status: "accepted", fee_amount: 40000, fee_type: "fixed" }] });
    api.__respond("listPayments", { data: [
        { id: "P2", case_id: "C1", amount: 3000, status: "paid", purpose: "professional_fee" },
        { id: "P4", case_id: "C1", amount: 5000, status: "paid", purpose: "peshi_fee" },
    ] });
    let ui = await mountTracking({ case: "C1", tab: "payments" });
    const line = ui.container.querySelector("[data-agreed-fee]");
    // Agreed / Paid / Left cells (2026-12-04): a peshi fee does not count toward the agreed fee.
    assert.match(line.querySelector("[data-fee-agreed]").textContent, /PKR 40,000/);
    assert.match(line.querySelector("[data-fee-paid]").textContent, /PKR 3,000/, "a peshi fee was counted toward the agreed fee");
    assert.match(line.querySelector("[data-fee-left]").textContent, /PKR 37,000/);
    assert.match(line.textContent, /8%/);
    await ui.unmount();
    api.__respond("listEngagements", { data: [{ id: "E9", case_id: "C1", status: "accepted", fee_amount: 3000, fee_type: "per_hearing" }] });
    ui = await mountTracking({ case: "C1", tab: "payments" });
    const rate = ui.container.querySelector("[data-agreed-fee]");
    assert.match(rate.textContent, /Agreed rate: PKR 3,000\/hearing/);
    assert.doesNotMatch(rate.textContent, /left/, "a per-hearing rate showed an amount left");
    await ui.unmount();
});

/* ── review item 6: documents and agreements count; Vault hand-off ──────── */

test("My matters counts a document sent back on its case", async () => {
    api.__respond("myDocumentsV2", { data: { items: [
        { id: "D1", title: "Written statement", review_status: "returned", case_id: "C1" },
        { id: "D2", title: "Plaint", review_status: "approved", case_id: "C2" },
    ] } });
    const ui = await mountTracking({});
    const c1 = ui.container.querySelector('[data-matter="C1"]');
    assert.equal(c1.getAttribute("data-waiting"), "1", "the returned document did not count on its case");
    assert.match(c1.textContent, /Read \u201cWritten statement\u201d|Read "Written statement"/);
    await ui.unmount();
});

test("with the client signed in, an agreement waiting for their signature is on the to-do", async () => {
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "u1", role: "client", full_name: "Test Client" } });
    api.__respond("listAgreements", { data: { items: [
        { _id: "A1", case_id: "C1", status: "pending", title: "Engagement letter", signed_count: 1, total_parties: 2,
          parties: [{ user_id: "L1", signed: true }, { user_id: "u1", signed: false }] },
    ] } });
    nav().params.clear();
    nav().params.set("case", "C1");
    const Module7 = (await import("../src/components/client/ModTracking.jsx")).default;
    const { CaseCtx } = await import("../src/components/shared/CaseContext.jsx");
    const { AuthProvider } = await import("../src/context/AuthContext.jsx");
    const container = dom.window.document.createElement("div");
    dom.window.document.body.appendChild(container);
    const root = createRoot(container);
    const ctx = { notifications: [], markNotificationDone: () => {}, markAllNotificationsDone: () => {}, appointmentMilestones: [] };
    await act(async () => { root.render(h(AuthProvider, null, h(CaseCtx.Provider, { value: ctx }, h(Module7, { isDark: true })))); });
    await act(async () => { await new Promise(r => realSetTimeout(r, 120)); });
    const box = container.querySelector("[data-case-todos]");
    assert.ok(box, "no to-do");
    const card = box.querySelector('[data-todo="agreements"]');
    assert.ok(card, "the agreement waiting for the client's signature is missing");
    assert.match(card.textContent, /Sign .Engagement letter./);
    await click([...card.querySelectorAll("button")].find(b => /Review & sign/.test(b.textContent)));
    assert.equal(nav().pushed.at(-1), "/agreements?agreement=A1");
    await act(async () => root.unmount()); container.remove();
});

test("once the lawyer signs or declines, the 'Sign' to-do goes without a reload (live notice)", async () => {
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "u1", role: "client", full_name: "Test Client" } });
    api.__respond("listAgreements", { data: { items: [
        { _id: "A1", case_id: "C1", status: "pending", title: "Engagement letter", signed_count: 1, total_parties: 2,
          parties: [{ user_id: "L1", signed: true }, { user_id: "u1", signed: false }] },
    ] } });
    nav().params.clear();
    nav().params.set("case", "C1");
    const Module7 = (await import("../src/components/client/ModTracking.jsx")).default;
    const { CaseCtx } = await import("../src/components/shared/CaseContext.jsx");
    const { AuthProvider } = await import("../src/context/AuthContext.jsx");
    const { broadcastNotification } = await import("../src/lib/notificationTarget.js");
    const container = dom.window.document.createElement("div");
    dom.window.document.body.appendChild(container);
    const root = createRoot(container);
    const ctx = { notifications: [], markNotificationDone: () => {}, markAllNotificationsDone: () => {}, appointmentMilestones: [] };
    await act(async () => { root.render(h(AuthProvider, null, h(CaseCtx.Provider, { value: ctx }, h(Module7, { isDark: true })))); });
    await act(async () => { await new Promise(r => realSetTimeout(r, 120)); });
    assert.ok(container.querySelector('[data-todo="agreements"]'), "precondition: the Sign to-do is there");

    // The agreement is no longer pending (signed by everyone, or declined).
    api.__respond("listAgreements", { data: { items: [] } });
    await act(async () => { broadcastNotification({ type: "agreement_declined", payload: { agreement_id: "A1", case_id: "C1" } }); });
    await act(async () => { await new Promise(r => realSetTimeout(r, 120)); });
    assert.equal(container.querySelector('[data-todo="agreements"]'), null, "the stale Sign to-do is still shown");
    await act(async () => root.unmount()); container.remove();
});

test("the Documents tab hands off to the Vault", async () => {
    api.__respond("myDocumentsV2", { data: { items: [{ id: "D2", title: "Plaint", review_status: "approved", case_id: "C1", downloadable: true }] } });
    const ui = await mountTracking({ case: "C1", tab: "documents" });
    await click(ui.container.querySelector("[data-open-vault]"));
    assert.equal(nav().pushed.at(-1), "/documents");
    await ui.unmount();
});

/* ── review item 5: case pages ask the server for one case (2026-11-23) ──── */

const argsOf = name => api.__calls(name).map(c => c.args[0]);

test("a case page asks the server for that case's fees, hire requests, appointments and agreements only", async () => {
    api.__respond("bootstrapAuth", true);
    const ui = await mountTracking({ case: "C1" });
    assert.ok(argsOf("listPayments").some(a => a?.caseId === "C1"), "fees were not narrowed to the case");
    assert.ok(argsOf("listEngagements").some(a => a?.caseId === "C1"), "hire requests were not narrowed to the case");
    assert.ok(argsOf("listAppointments").some(a => a?.case_id === "C1" && a?.needs_action === true), "appointment actions were not narrowed to the case");
    assert.ok(argsOf("listPayments").every(a => a?.caseId === "C1"), "a case page read every fee");
    await ui.unmount();
});

test("My matters and All my payments still read everything", async () => {
    const ui = await mountTracking({});
    assert.ok(argsOf("listPayments").some(a => !a?.caseId), "My matters narrowed the fees to one case");
    assert.ok(argsOf("listEngagements").some(a => !a?.caseId), "My matters narrowed the hire requests to one case");
    assert.ok(argsOf("myDocumentsV2").some(a => a?.needsAction === true), "My matters downloaded the whole document vault instead of action items");
    assert.ok(argsOf("listAppointments").some(a => !a?.case_id && a?.needs_action === true), "My matters did not request all appointment actions");
    api.__reset();
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "u1", role: "client" } });
    api.__respond("listCases", { data: { items: [caseRow("C1", "Newest matter"), caseRow("C2", "Rent dispute")] } });
    api.__respond("listPayments", { data: [] });
    await click(ui.container.querySelector("[data-open-all-payments]"));
    await act(async () => { await new Promise(r => realSetTimeout(r, 40)); });
    assert.ok(argsOf("listPayments").some(a => !a?.caseId), "All my payments read one case only");
    await ui.unmount();
});

test("switching case on the Payments tab reads the new case, and a late answer for the old one is dropped", async () => {
    let releaseOld;
    api.__respond("listPayments", (arg) => {
        if (arg?.caseId === "C1") return new Promise(r => { releaseOld = () => r({ data: [{ id: "OLD", case_id: "C1", amount: 1111, status: "created" }] }); });
        return { data: [{ id: "NEW", case_id: "C2", amount: 2222, status: "created" }] };
    });
    const ui = await mountTracking({ case: "C1", tab: "payments" });
    await click(ui.container.querySelector("[data-case-switch]"));
    await click([...ui.container.querySelectorAll("[data-case-option]")].find(b => /Rent dispute/.test(b.textContent)));
    await act(async () => { await new Promise(r => realSetTimeout(r, 40)); });
    assert.ok(argsOf("listPayments").some(a => a?.caseId === "C2"), "the new case was not read");
    // the old case's answer arrives late
    await act(async () => { releaseOld?.(); await new Promise(r => realSetTimeout(r, 40)); });
    assert.match(ui.text(), /PKR 2,222/);
    assert.doesNotMatch(ui.text(), /PKR 1,111/, "the previous case's late answer replaced this case's fees");
    await ui.unmount();
});

test("switching case re-reads the hire requests for the new case", async () => {
    const ui = await mountTracking({ case: "C1" });
    const before = argsOf("listEngagements").filter(a => a?.caseId === "C2").length;
    await click(ui.container.querySelector("[data-case-switch]"));
    await click([...ui.container.querySelectorAll("[data-case-option]")].find(b => /Rent dispute/.test(b.textContent)));
    await act(async () => { await new Promise(r => realSetTimeout(r, 40)); });
    assert.ok(argsOf("listEngagements").filter(a => a?.caseId === "C2").length > before, "Case B's hire requests were not read");
    await ui.unmount();
});

/* ── terms to answer live in the hero's lawyer panel, not a second card (2026-11-25) ── */

test("terms to answer show once, in the lawyer panel, not again as a to-do card", async () => {
    api.__respond("listPayments", { data: [] });
    const ui = await mountTracking({ case: "C2" });
    const panel = ui.container.querySelector("[data-hero-person]");
    assert.ok(panel.querySelector("[data-person-waiting]"), "the panel does not say it is waiting on the client");
    assert.match(panel.textContent, /Adv Sana/);
    assert.ok(panel.querySelector('[data-person-action="engagement"]'), "no Review terms in the panel");
    const box = ui.container.querySelector("[data-case-todos]");
    assert.equal(box.querySelector('[data-todo="engagement"]'), null, "the terms were listed twice");
    assert.match(box.textContent, /Nothing else is waiting on you/);
    await ui.unmount();
});

/* ── Documents tab layout A (2026-11-25): one column, actions in the header ── */

test("Documents tab: one column, Draft/Vault in the Add a file box above the list, agreements after the files", async () => {
    api.__respond("myDocumentsV2", { data: { items: [{ id: "D2", title: "Plaint", review_status: "approved", case_id: "C1", downloadable: true }] } });
    const ui = await mountTracking({ case: "C1", tab: "documents" });
    assert.equal(ui.container.querySelector('aside[aria-label="Need a new document"]'), null, "the side rail is still there");
    const docs = ui.container.querySelector('section[aria-label="All documents"]');
    // 2026-12-04 (cases flow v2): the two ways in sit in "Add a file to this case", above the list.
    const add = ui.container.querySelector("[data-docs-add]");
    assert.ok(add.querySelector("[data-draft-document]") && add.querySelector("[data-open-vault]"), "Draft / Vault are not in the Add a file box");
    assert.ok(add.compareDocumentPosition(docs) & Node.DOCUMENT_POSITION_FOLLOWING, "the Add a file box is not above the list");
    assert.equal(docs.querySelector("[data-draft-document]"), null, "Draft shown twice");
    assert.equal(ui.container.querySelector('[data-doc="D2"] [data-doc-type]').textContent, "PDF");
    const agr = ui.container.querySelector("[data-matter-agreements]");
    assert.ok(docs.compareDocumentPosition(agr) & Node.DOCUMENT_POSITION_FOLLOWING, "agreements are not after the files");
    await ui.unmount();
});

/* ── My matters, 2026-11-25: one progress line, the lawyer's full name ─────── */

test("My matters reads every card as 'Stage N of 5', even with lawyer milestones, and names the lawyer in full", async () => {
    api.__respond("listEngagements", { data: [
        { id: "E9", case_id: "C1", status: "accepted", lawyer_name: "Test Lawyer", accepted_at: "2026-11-10T09:00:00Z" },
    ] });
    api.__respond("listCases", { data: { items: [{ ...caseRow("C1", "Newest matter"), lawyer_id: "L1",
        milestones: [{ title: "Notice sent", completed: true }] }] } });
    const ui = await mountTracking({});
    const card = ui.container.querySelector('[data-matter="C1"]');
    assert.ok(card, "no card for C1");
    assert.doesNotMatch(card.textContent, /steps done/, "a milestone count is back on My matters");
    assert.match(card.querySelector("[data-matter-stage]").textContent, /^Stage \d of 5 · /);
    assert.equal(card.querySelector("[data-matter-headline]").textContent, "Test Lawyer is working on your case");
    await ui.unmount();
});

test("colour roles: Open case and All my payments are the teal outline, the case number is teal (2026-11-25)", async () => {
    const ui = await mountTracking({});
    const open = ui.container.querySelector('[data-matter="C2"] [data-open-matter]');
    // Waiting on the client = gold; Open case = the cyan gradient.
    assert.doesNotMatch(ui.container.querySelector('[data-next-action="C2"]').getAttribute("style"), /#8AE7F2|rgb\(138, 231, 242\)|brand-solid/i);
    assert.match(ui.container.querySelector('[data-next-action="C1"]').getAttribute("style"), /#8AE7F2|rgb\(138, 231, 242\)/i);
    assert.match(ui.container.querySelector("[data-open-all-payments]").getAttribute("style"), /--teal-ink/);
    assert.match(ui.container.querySelector("[data-matter-number]").getAttribute("style"), /--teal-ink/);
    assert.ok(open);
    await ui.unmount();
});

test("documents: Open is the teal tonal button, Download a round icon button with its name (2026-11-25)", async () => {
    api.__respond("myDocumentsV2", { data: { items: [{ id: "D2", title: "Plaint", review_status: "approved", case_id: "C1", downloadable: true }] } });
    const ui = await mountTracking({ case: "C1", tab: "documents" });
    const row = ui.container.querySelector('[data-doc="D2"]');
    const [open, dl] = row.querySelectorAll("button");
    assert.match(open.getAttribute("style"), /color-mix\(in srgb, var\(--teal-ink/, "Open is not the tonal teal");
    assert.ok(dl.hasAttribute("data-doc-download"));
    assert.match(dl.getAttribute("style"), /border-radius: 50%/, "Download is not a round icon button");
    assert.equal(dl.getAttribute("title"), "Download");
    assert.equal(dl.textContent, "Download", "the icon button lost its accessible name");
    await ui.unmount();
});

test("matter flow: no transparent buttons on the Documents tab or the case bar (2026-11-25)", async () => {
    api.__respond("myDocumentsV2", { data: { items: [{ id: "D2", title: "Plaint", review_status: "approved", case_id: "C1", downloadable: true }] } });
    const ui = await mountTracking({ case: "C1", tab: "documents" });
    const picks = [ui.container.querySelector("[data-open-vault]"), ui.container.querySelector("[data-doc-download]"),
        ui.container.querySelector("[data-case-switch]"), ...ui.container.querySelectorAll('[data-doc="D2"] button')].filter(Boolean);
    assert.ok(picks.length >= 4, "buttons not found");
    for (const b of picks) {
        const bg = b.style.background || b.style.backgroundColor || "";
        assert.ok(bg && !/^(transparent|none)$/.test(bg), `a button has no fill: ${b.textContent || b.getAttribute("title")}`);
    }
    await ui.unmount();
});

test("Open Vault wears the same cyan gradient as Open case (2026-11-25)", async () => {
    api.__respond("myDocumentsV2", { data: { items: [{ id: "D2", title: "Plaint", review_status: "approved", case_id: "C1", downloadable: true }] } });
    const ui = await mountTracking({ case: "C1", tab: "documents" });
    assert.match(ui.container.querySelector("[data-open-vault]").getAttribute("style"), /#8AE7F2|rgb\(138, 231, 242\)/i);
    await ui.unmount();
});

/* ── My Cases board: filter tabs, search, Boxes/Table (2026-12-03) ───────── */
test("My Cases: the Needs you tab lists only cases waiting on the client, with the count", async () => {
    // Default fixtures: C2 has terms waiting, C1 does not.
    const ui = await mountTracking({});
    const tab = ui.container.querySelector('[data-case-filter="needs"]');
    assert.match(tab.textContent, /Needs you\s*1/);
    await click(tab);
    assert.ok(ui.container.querySelector('[data-matter="C2"]'), "the waiting case is missing");
    assert.equal(ui.container.querySelector('[data-matter="C1"]'), null, "a case with nothing waiting is under Needs you");
    await ui.unmount();
});

const typeInInput = async (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
    await act(async () => { setter.call(el, value); el.dispatchEvent(new dom.window.Event("input", { bubbles: true })); });
};
test("My Cases: search narrows the cases by title, and says so when nothing matches", async () => {
    const ui = await mountTracking({});
    const input = ui.container.querySelector("[data-case-search]");
    await typeInInput(input, "rent");
    assert.ok(ui.container.querySelector('[data-matter="C2"]'), "Rent dispute was filtered out");
    assert.equal(ui.container.querySelector('[data-matter="C1"]'), null, "a case that does not match stayed");
    await typeInInput(input, "zzzz");
    assert.match(ui.container.querySelector("[data-cases-none]").textContent, /No case matches "zzzz"/);
    await ui.unmount();
});

const heads = (ui) => [...ui.container.querySelectorAll("[data-cases-table] thead th")].map(th => th.textContent);
test("My Cases: filters are their own labelled card, apart from the table; the whole table scrolls sideways together", async () => {
    dom.window.localStorage.removeItem("aai-mycases-cols");
    const ui = await mountTracking({});
    const filters = ui.container.querySelector("[data-case-filters]");
    const panel = ui.container.querySelector("[data-cases-panel]");
    assert.ok(filters && panel);
    assert.equal(panel.contains(filters) || filters.contains(panel), false, "filters and table share one card");
    assert.ok(filters.querySelector("[data-case-search]") && filters.querySelector('[data-case-filter="drafts"]'));
    assert.deepEqual([...filters.querySelectorAll("label")].map(l => l.firstChild.textContent.trim()), ["Search", "Case type", "Lawyer", "Sort by"]);
    assert.ok(filters.contains(ui.container.querySelector("[data-cols-toggle]")), "Columns is not in the filter card, on the Show row");
    // Nothing is pinned: the whole table scrolls sideways together, so no cell hides behind another.
    assert.equal(ui.container.querySelector('[data-cases-scroll]').style.overflowX, "auto");
    assert.ok(ui.container.querySelector('[data-cases-scroll] > table[data-cases-table]'));
    assert.equal([...ui.container.querySelectorAll("[data-cases-table] th, [data-cases-table] td")].some(c => c.style.position === "sticky"), false, "a cell is pinned");
    await ui.unmount();
});

test("My Cases: the Columns menu hides a column, is remembered, and Case/Actions always stay (2026-12-04)", async () => {
    dom.window.localStorage.removeItem("aai-mycases-cols");
    let ui = await mountTracking({});
    assert.deepEqual(heads(ui), ["Case", "Lawyer", "Stage", "Next step", "Next action", "Actions"]);
    assert.ok(ui.container.querySelector('[data-cases-table] tr[data-matter="C1"] [data-open-matter="C1"]'));
    await click(ui.container.querySelector("[data-cols-toggle]"));
    await click(ui.container.querySelector('[data-cols-menu] input[data-col="lawyer"]'));
    assert.deepEqual(heads(ui), ["Case", "Stage", "Next step", "Next action", "Actions"]);
    assert.equal(ui.container.querySelector('tr[data-matter="C1"] [data-matter-lawyer]'), null, "the hidden column's cells stayed");
    await ui.unmount();
    ui = await mountTracking({});
    assert.deepEqual(heads(ui), ["Case", "Stage", "Next step", "Next action", "Actions"], "the column choice was not remembered");
    await click(ui.container.querySelector("[data-cols-toggle]"));
    await click(ui.container.querySelector('[data-cols="none"]'));
    assert.deepEqual(heads(ui), ["Case", "Actions"]);
    await click(ui.container.querySelector('[data-cols="all"]'));
    assert.deepEqual(heads(ui), ["Case", "Lawyer", "Stage", "Next step", "Next action", "Actions"]);
    dom.window.localStorage.removeItem("aai-mycases-cols");
    await ui.unmount();
});

test("My Cases: a stage card filters the list to that stage, and clicking it again clears it (2026-12-04)", async () => {
    api.__respond("listEngagements", { data: [{ id: "E9", case_id: "C2", status: "accepted", lawyer_name: "Test Lawyer", lawyer_id: "L1" }] });
    const ui = await mountTracking({});
    const card = ui.container.querySelector('[data-pipe-stage="2"]');
    assert.equal(card.querySelector("[data-pipe-count]").textContent, "1", "Choosing a lawyer should count only C1");
    await click(card);
    assert.ok(ui.container.querySelector('[data-matter="C1"]'));
    assert.equal(ui.container.querySelector('[data-matter="C2"]'), null, "a hired case is under Choosing a lawyer");
    await click(ui.container.querySelector('[data-pipe-stage="2"]'));
    assert.ok(ui.container.querySelector('[data-matter="C2"]'), "clicking the card again did not clear the filter");
    await ui.unmount();
});

test("My Cases: message and meeting icons are faded and explained until there is a lawyer (2026-12-04)", async () => {
    api.__respond("listEngagements", { data: [{ id: "E9", case_id: "C2", status: "accepted", lawyer_name: "Test Lawyer", lawyer_id: "L1" }] });
    const ui = await mountTracking({});
    const msg1 = ui.container.querySelector('[data-case-message="C1"]');
    assert.equal(msg1.getAttribute("aria-disabled"), "true");
    assert.equal(msg1.getAttribute("title"), "No lawyer yet to message");
    // No lawyer and no request: the next action is the mint Find a lawyer link.
    const find = ui.container.querySelector('[data-next-action="C1"]');
    assert.equal(find.textContent, "Find a lawyer");
    assert.equal(find.getAttribute("href"), "/lawyers");
    assert.match(find.getAttribute("style"), /brand-solid/);
    await click(msg1);
    assert.ok(ui.container.querySelector("[data-my-matters]"), "a faded icon still did something");
    const book2 = ui.container.querySelector('[data-case-book="C2"]');
    assert.equal(book2.tagName, "A");
    assert.match(book2.getAttribute("href"), /book/);
    assert.equal(ui.container.querySelector('[data-case-message="C2"]').getAttribute("aria-disabled"), null);
    await ui.unmount();
});

test("My Cases: 10 rows a page, with Next page, and the type filter narrows the list (2026-12-04)", async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...caseRow(`K${i}`, `Case number ${i}`), case_type: i === 11 ? "family" : "civil" }));
    api.__respond("listCases", { data: { items: many } });
    const ui = await mountTracking({});
    assert.equal(ui.container.querySelectorAll("[data-cases-table] tbody tr").length, 10);
    assert.match(ui.container.querySelector("[data-cases-footer]").textContent, /Showing 10 of 12.*Page 1 of 2/);
    await click(ui.container.querySelector('[aria-label="Next page"]'));
    assert.equal(ui.container.querySelectorAll("[data-cases-table] tbody tr").length, 2);
    const sel = ui.container.querySelector("[data-case-type]");
    await act(async () => { sel.value = "family"; sel.dispatchEvent(new dom.window.Event("change", { bubbles: true })); });
    const rows = [...ui.container.querySelectorAll("[data-cases-table] tbody tr")];
    assert.deepEqual(rows.map(r => r.getAttribute("data-matter")), ["K11"]);
    await ui.unmount();
});

test("My Cases: the Needs you strip's button opens what it names (a fee opens Payments)", async () => {
    api.__respond("listPayments", { data: [{ id: "P1", case_id: "C1", status: "created", amount: 5000, purpose: "peshi_fee" }] });
    const ui = await mountTracking({});
    const btn = ui.container.querySelector('[data-needs-open="C1"]');
    assert.match(btn.textContent, /Pay now/);
    await click(btn);
    assert.match(dom.window.location.search, /case=C1.*tab=payments/, "the fee strip did not open the case's payments");
    await ui.unmount();
});

/* ── My Cases: Edit and Delete in the Actions column (2026-12-04) ─────────── */
const noLawyerC1 = () => api.__respond("listEngagements", { data: [{ id: "E2", case_id: "C2", status: "accepted", lawyer_name: "Test Lawyer", lawyer_id: "L1" }] });
const setVal = async (el, v) => {
    const proto = el.tagName === "SELECT" ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype;
    await act(async () => { Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
        el.dispatchEvent(new dom.window.Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); });
};

test("My Cases: Delete asks first, then deletes the bare case and reads the list again", async () => {
    noLawyerC1();
    api.__respond("deleteCase", { data: { deleted: true, id: "C1" } });
    const ui = await mountTracking({});
    const reads = api.__calls("listCases").length;
    await click(ui.container.querySelector('[data-case-delete="C1"]'));
    const dlg = ui.container.querySelector("[data-case-dialog]");
    assert.ok(dlg, "no confirmation before deleting");
    assert.match(dlg.textContent, /can't be undone/);
    assert.equal(api.__calls("deleteCase").length, 0, "deleted before the client confirmed");
    await click(dlg.querySelector("[data-delete-confirm]"));
    assert.deepEqual(api.__calls("deleteCase").map(c => c.args[0]), ["C1"]);
    assert.ok(api.__calls("listCases").length > reads, "the list was not read again");
    assert.equal(ui.container.querySelector("[data-case-dialog]"), null);
    await ui.unmount();
});

test("My Cases: Delete is faded with the reason when a lawyer is on the case, and the server's refusal is shown", async () => {
    noLawyerC1();
    api.__respond("deleteCase", { data: null, error: { message: "This case has meetings linked to it, so it can't be deleted." }, status: 409 });
    const ui = await mountTracking({});
    const d2 = ui.container.querySelector('[data-case-delete="C2"]');
    assert.equal(d2.getAttribute("aria-disabled"), "true");
    assert.match(d2.getAttribute("title"), /lawyer is working/);
    await click(d2);
    assert.equal(ui.container.querySelector("[data-case-dialog]"), null, "a faded Delete opened the dialog");
    await click(ui.container.querySelector('[data-case-delete="C1"]'));
    await click(ui.container.querySelector("[data-delete-confirm]"));
    assert.match(ui.container.querySelector("[data-delete-error]").textContent, /meetings linked/);
    await ui.unmount();
});

test("My Cases: a draft can be deleted from its row too", async () => {
    api.__respond("listCases", { data: { items: [caseRow("C1", "Newest matter"), { ...caseRow("D1", "Share in father's house"), status: "draft" }] } });
    api.__respond("deleteCase", { data: { deleted: true, id: "D1" } });
    const ui = await mountTracking({});
    await click(ui.container.querySelector('[data-draft-matter="D1"] [data-case-delete="D1"]'));
    assert.match(ui.container.querySelector("[data-case-dialog]").textContent, /Delete this draft\?/);
    await click(ui.container.querySelector("[data-delete-confirm]"));
    assert.deepEqual(api.__calls("deleteCase").map(c => c.args[0]), ["D1"]);
    await ui.unmount();
});

test("My Cases: Edit renames the case and changes its type when no lawyer is on it", async () => {
    noLawyerC1();
    api.__respond("updateCase", { data: { _id: "C1" } });
    const ui = await mountTracking({});
    await click(ui.container.querySelector('[data-case-edit="C1"]'));
    const dlg = ui.container.querySelector("[data-case-dialog]");
    assert.equal(dlg.querySelector("[data-edit-title]").value, "Newest matter");
    await setVal(dlg.querySelector("[data-edit-title]"), "  Loan to my partner  ");
    await setVal(dlg.querySelector("[data-edit-type]"), "family");
    await click(dlg.querySelector("[data-edit-save]"));
    const calls = api.__calls("updateCase");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].args[0], "C1");
    assert.deepEqual(calls[0].args[1], { title: "Loan to my partner", case_type: "family" });
    assert.equal(ui.container.querySelector("[data-case-dialog]"), null);
    await ui.unmount();
});

test("My Cases: with a lawyer on the case, Edit keeps the type locked and sends only the name", async () => {
    noLawyerC1();
    api.__respond("updateCase", { data: { _id: "C2" } });
    const ui = await mountTracking({});
    await click(ui.container.querySelector('[data-case-edit="C2"]'));
    const dlg = ui.container.querySelector("[data-case-dialog]");
    assert.ok(dlg.querySelector("[data-edit-type]").disabled, "the type is editable with a lawyer on the case");
    await setVal(dlg.querySelector("[data-edit-title]"), "");
    await click(dlg.querySelector("[data-edit-save]"));
    assert.match(ui.container.querySelector("[data-edit-error]").textContent, /Give the case a name/);
    assert.equal(api.__calls("updateCase").length, 0, "an empty name was sent");
    await setVal(dlg.querySelector("[data-edit-title]"), "Rent arrears");
    await click(dlg.querySelector("[data-edit-save]"));
    assert.deepEqual(api.__calls("updateCase")[0].args[1], { title: "Rent arrears" });
    await ui.unmount();
});

/* ── Case pages, cases flow v2 (2026-12-04) ──────────────────────────────── */
const hired = () => api.__respond("listEngagements", { data: [
    { id: "E1", case_id: "C1", status: "accepted", lawyer_name: "Test Lawyer", lawyer_id: "L1", accepted_at: "2026-11-25T09:00:00Z", fee_amount: 40000, fee_type: "fixed" }] });

test("case header: on every tab it shows the stage track, the lawyer, and Message / Book a meeting", async () => {
    hired();
    for (const tab of ["summary", "timeline", "documents", "messages", "payments"]) {
        const ui = await mountTracking({ case: "C1", tab });
        const bar = ui.container.querySelector("[data-case-bar]");
        assert.equal(bar.querySelectorAll("[data-hero-stages] [data-stage]").length, 5, `no stage track on ${tab}`);
        assert.match(bar.textContent, /with Test Lawyer since/);
        assert.ok(bar.querySelector("[data-header-message]"), `no Message on ${tab}`);
        assert.match(bar.querySelector("[data-header-book]").getAttribute("href"), /book/);
        await ui.unmount();
    }
    const ui = await mountTracking({ case: "C1", tab: "summary" });
    await click(ui.container.querySelector("[data-header-message]"));
    assert.equal(ui.container.querySelector('[data-case-tab="communication"]').getAttribute("aria-current"), "page", "Message did not open Messages");
    await ui.unmount();
});

test("case header: with no lawyer and no request it offers Find a lawyer instead of Message", async () => {
    api.__respond("listEngagements", { data: [] });
    const ui = await mountTracking({ case: "C1" });
    const bar = ui.container.querySelector("[data-case-bar]");
    assert.equal(bar.querySelector("[data-header-message]"), null);
    assert.equal(bar.querySelector("[data-header-find]").getAttribute("href"), "/lawyers");
    await ui.unmount();
});

test("overview: the rail (Your lawyer, to-do, case facts) is only on Overview, and the four cards open their tabs", async () => {
    hired();
    let ui = await mountTracking({ case: "C1" });
    assert.ok(ui.container.querySelector("[data-hero-person]") && ui.container.querySelector("[data-case-todos]") && ui.container.querySelector("[data-case-details]"));
    const cards = [...ui.container.querySelectorAll("[data-case-quick] [data-quick]")].map(b => b.getAttribute("data-quick"));
    assert.deepEqual(cards, ["meeting", "documents", "messages", "fee"]);
    await click(ui.container.querySelector('[data-quick="documents"]'));
    assert.equal(ui.container.querySelector('[data-case-tab="documents"]').getAttribute("aria-current"), "page");
    assert.equal(ui.container.querySelector("[data-hero-person]"), null, "the lawyer rail followed to Documents");
    assert.equal(ui.container.querySelector("[data-case-todos]"), null, "the to-do followed to Documents");
    await ui.unmount();
    ui = await mountTracking({ case: "C1" });
    await click(ui.container.querySelector('[data-quick="fee"]'));
    assert.equal(ui.container.querySelector('[data-case-tab="payments"]').getAttribute("aria-current"), "page");
    await ui.unmount();
});

test("timeline: filter chips narrow by kind, and the Next hearing card names the real date and court", async () => {
    const { pktToday } = await import("../src/lib/bookingTime.js");
    const d = new Date(`${pktToday()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 5);
    api.__respond("getCaseTimeline", { data: { milestones: [{ title: "Notice sent", date: "2026-11-01T10:00:00Z", completed: true }],
        hearing_dates: [{ _id: "h1", date: d.toISOString(), time: "10:00", court: "Civil Court, Lahore", outcome: null }] } });
    const ui = await mountTracking({ case: "C1", tab: "timeline" });
    const kinds = () => [...ui.container.querySelectorAll("[data-tl-event]")].map(e => e.getAttribute("data-tl-event")).sort();
    assert.deepEqual(kinds(), ["hearing", "milestone"]);
    await click(ui.container.querySelector('[data-tl-filter="hearings"]'));
    assert.deepEqual(kinds(), ["hearing"]);
    await click(ui.container.querySelector('[data-tl-filter="milestones"]'));
    assert.deepEqual(kinds(), ["milestone"]);
    const next = ui.container.querySelector("[data-tl-next-hearing]");
    assert.match(next.textContent, /Civil Court, Lahore/);
    assert.match(next.textContent, /10:00/);
    assert.match(ui.container.querySelector("[data-tl-progress]").textContent, /Milestones done\s*1 of 1/);
    await ui.unmount();
});

test("messages: date separators, bubbles by sender, and a quick reply fills the box (not sent)", async () => {
    hired();
    api.__respond("getCase", { data: { ...caseRow("C1", "Newest matter"), lawyer_id: "L1" } });
    api.__respond("listCases", { data: { items: [{ ...caseRow("C1", "Newest matter"), lawyer_id: "L1" }, caseRow("C2", "Rent dispute")] } });
    api.__respond("listMessages", { data: [
        { _id: "m1", sender_role: "lawyer", sender_name: "Test Lawyer", text: "I filed the suit.", created_at: "2026-11-25T10:00:00Z" },
        { _id: "m2", sender_role: "client", text: "JazakAllah", created_at: "2026-11-25T11:00:00Z" },
        { _id: "m3", sender_role: "lawyer", sender_name: "Test Lawyer", text: "Upload the fard.", created_at: "2026-11-26T05:00:00Z" },
    ] });
    const ui = await mountTracking({ case: "C1", tab: "messages" });
    const chat = ui.container.querySelector("[data-case-chat]");
    assert.deepEqual([...chat.querySelectorAll("[data-chat-msg]")].map(m => m.getAttribute("data-chat-msg")), ["lawyer", "client", "lawyer"]);
    assert.match(chat.textContent, /25 Nov 2026[\s\S]*JazakAllah[\s\S]*26 Nov 2026/);
    const sends = api.__calls("sendMessage").length;
    await click(chat.querySelector("[data-quick-reply]"));
    assert.equal(chat.querySelector('textarea[placeholder^="Ask your lawyer"]').value, "Thank you");
    assert.equal(api.__calls("sendMessage").length, sends, "a quick reply sent without the client pressing Send");
    await ui.unmount();
});

test("payments tab of a case explains how paying works; All my payments does not", async () => {
    const ui = await mountTracking({ case: "C1", tab: "payments" });
    assert.match(ui.container.querySelector("[data-how-paying]").textContent, /Request[\s\S]*Pay[\s\S]*Receipt/);
    await ui.unmount();
});

/* ── Case summary PDF (Module 2, 2026-12-05) ─────────────────────────────── */
test("case header: Summary PDF downloads this case's summary, and a refusal is shown", async () => {
    hired();
    api.__respond("listCases", { data: { items: [{ ...caseRow("C1", "Newest matter"), case_number: "ATT-1" }, caseRow("C2", "Rent dispute")] } });
    api.__respond("downloadCaseSummaryPdf", { ok: true });
    const ui = await mountTracking({ case: "C1", tab: "summary" });
    const btn = ui.container.querySelector("[data-case-bar] [data-header-summary-pdf]");
    assert.ok(btn, "no Summary PDF button");
    assert.notEqual(getComputedStyle(btn).backgroundColor, "transparent");
    await click(btn);
    const call = api.__calls("downloadCaseSummaryPdf").at(-1);
    assert.equal(call.args[0], "C1", "the case id, not its number");
    assert.equal(call.args[1], "case-summary-ATT-1.pdf");
    assert.equal(ui.container.querySelector("[data-summary-pdf-error]"), null);

    api.__respond("downloadCaseSummaryPdf", { error: "This case has no summary yet." });
    await click(ui.container.querySelector("[data-header-summary-pdf]"));
    assert.match(ui.container.querySelector("[data-summary-pdf-error]").textContent, /no summary yet/);
    await ui.unmount();
});

test("case header: Summary PDF is offered even before a lawyer is hired", async () => {
    api.__respond("listEngagements", { data: [] });
    const ui = await mountTracking({ case: "C1" });
    assert.ok(ui.container.querySelector("[data-case-bar] [data-header-summary-pdf]"));
    await ui.unmount();
});
