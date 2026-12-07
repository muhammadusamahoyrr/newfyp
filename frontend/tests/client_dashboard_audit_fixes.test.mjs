/* Client dashboard end-to-end audit fixes (2026-12-05).
 *
 * Run as the demo client, the app showed:
 *  1. Overview: "Nothing needs you right now" while My Cases said "1 thing is
 *     waiting on you" (a document the lawyer had sent back). The Overview now
 *     builds "Needs you" from the same case to-dos and the same readers.
 *  2. Overview: "Civil · On Recovery Of Loan" (the case's own title was
 *     capitalised word by word) and "Book a meeting" opened the whole lawyer
 *     list instead of that lawyer's booking.
 *  3. A broken logo (relative "./logo.png" requested /documents/logo.png).
 *  4. Cut labels: "WAITING FOR LA…", "2. Choosing a lawy…", and a My Cases
 *     next step cut to "Rs. 850,0…" whose one long line pushed the table's
 *     action buttons off the screen.
 *  5. The sidebar's collapse button half hidden under the Tools top bar.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/dashboard" });
function define(name, value) { Object.defineProperty(globalThis, name, { value, writable: true, configurable: true }); }
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event", "CustomEvent",
                    "MouseEvent", "KeyboardEvent", "MutationObserver", "getComputedStyle", "localStorage",
                    "requestAnimationFrame", "cancelAnimationFrame"]) define(name, dom.window[name]);
define("IS_REACT_ACT_ENVIRONMENT", true);
if (!dom.window.matchMedia) {
    dom.window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
}

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const h = React.createElement;
const realSetTimeout = setTimeout;
const nav = () => (globalThis.__nav ||= { pushed: [], replaced: [], params: new Map() });
const settle = (ms = 60) => act(async () => { await new Promise(r => realSetTimeout(r, ms)); });
const src = (p) => readFileSync(new URL(`../src/components/client/${p}`, import.meta.url), "utf8");

const CASE = { _id: "c1", title: "Recovery of loan — Rs. 850,000", case_type: "civil", status: "in_progress", lawyer_id: "L1" };
const ENG = { id: "e1", case_id: "c1", status: "accepted", lawyer_id: "L1", lawyer_name: "Test Lawyer" };

async function mount() {
    const ModOverview = (await import("../src/components/client/ModOverview.jsx")).default;
    const { CaseProvider } = await import("../src/components/shared/CaseContext.jsx");
    const { AuthProvider } = await import("../src/context/AuthContext.jsx");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(AuthProvider, null, h(CaseProvider, null, h(ModOverview)))); });
    await settle(100);
    return {
        container,
        text: () => container.textContent,
        need: () => container.querySelector("[data-need]"),
        button: (label) => [...container.querySelectorAll("button")].find(b => b.textContent.trim().startsWith(label)),
        unmount: async () => { await act(async () => root.unmount()); container.remove(); },
    };
}
const click = (el) => act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });

test.beforeEach(() => {
    api.__reset();
    nav().pushed = [];
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "u1", role: "client", full_name: "Test Client" } });
    api.__respond("listAppointments", { data: { items: [], page: 1, pages: 1, total: 0 } });
    api.__respond("listCases", { data: { items: [CASE] } });
    api.__respond("getNotifications", { data: [] });
    api.__respond("listEngagements", { data: [ENG] });
    api.__respond("listMeetingProposals", { data: [] });
    api.__respond("listPayments", { data: [] });
    api.__respond("myDocumentsV2", { data: { items: [], has_more: false } });
    api.__respond("listAgreements", { data: { items: [], pages: 1 } });
});
test.after(() => dom.window.close());

/* 1. Needs you */

test("a document the lawyer sent back is under Needs you, as on My Cases", async () => {
    api.__respond("myDocumentsV2", { data: { items: [{ id: "d1", case_id: "c1", title: "Plaint — recovery of Rs. 850,000",
        review_status: "returned" }], has_more: false } });
    const ui = await mount();
    try {
        assert.doesNotMatch(ui.text(), /Nothing needs you|all caught up/);
        assert.match(ui.text(), /One thing needs you/);
        assert.match(ui.need().textContent, /Read "Plaint — recovery of Rs\. 850,000"/);
        assert.match(ui.need().querySelector("[data-need-sub]").textContent, /Recovery of loan — Rs\. 850,000 · Your lawyer sent it back to you/);
        await click(ui.button("Open in Documents"));
        assert.deepEqual(nav().pushed, ["/documents"]);
    } finally { await ui.unmount(); }
});

test("a fee to pay is under Needs you and opens that payment on its case", async () => {
    api.__respond("listPayments", { data: [{ id: "p1", case_id: "c1", status: "pending", amount: 25000, purpose: "professional_fee" }] });
    const ui = await mount();
    try {
        assert.match(ui.need().textContent, /Pay the professional fee/);
        await click(ui.button("Pay now"));
        assert.equal(nav().pushed.length, 1);
        assert.match(nav().pushed[0], /^\/tracking\?case=c1&tab=payments&payment=p1$/);
    } finally { await ui.unmount(); }
});

test("terms a lawyer proposed are listed once, not twice", async () => {
    api.__respond("listEngagements", { data: [{ ...ENG, status: "terms_proposed" }] });
    const ui = await mount();
    try {
        assert.match(ui.need().textContent, /Answer Test Lawyer's terms/);
        assert.match(ui.text(), /One thing needs you/);
    } finally { await ui.unmount(); }
});

test("a failed fee/document read is not 'all caught up', and Retry reads again", async () => {
    let n = 0;
    api.__respond("listPayments", () => (++n === 1 ? { data: null, error: { message: "down" } } : { data: [], error: null }));
    const ui = await mount();
    try {
        assert.equal(ui.need().getAttribute("data-need"), "unknown");
        assert.doesNotMatch(ui.text(), /all caught up|Nothing needs you/);
        await click(ui.button("Retry"));
        await settle(100);
        assert.equal(ui.need().getAttribute("data-need"), "none");
        assert.match(ui.text(), /all caught up/);
    } finally { await ui.unmount(); }
});

test("nothing waiting: all caught up", async () => {
    const ui = await mount();
    try { assert.equal(ui.need().getAttribute("data-need"), "none"); } finally { await ui.unmount(); }
});

/* 2. Your lawyer card */

test("the lawyer card keeps the case title as written and books that lawyer", async () => {
    const ui = await mount();
    try {
        const line = ui.container.querySelector("[data-lawyer-case]");
        assert.equal(line.textContent.trim(), "Civil · on Recovery of loan — Rs. 850,000");
        assert.notEqual(getComputedStyle(line).textTransform, "capitalize");
        await click(ui.container.querySelector("[data-book-lawyer]"));
        assert.deepEqual(nav().pushed, ["/lawyers?lawyer=L1&lawyer_name=Test%20Lawyer&action=book"]);
    } finally { await ui.unmount(); }
});

/* 3-5. source checks */

test("the client logo is served from the site root", () => {
    assert.doesNotMatch(src("Dashboard.jsx"), /src="\.\/logo\.png"/);
});

test("labels wrap instead of 'WAITING FOR LA…' / 'Choosing a lawy…' / 'Rs. 850,0…'", () => {
    const t = src("ModTracking.jsx");
    const stat = t.match(/<span style=\{\{[^}]*\}\} data-hub-stat-label>\{label\}<\/span>/);
    assert.ok(stat, "no hub stat label");
    assert.doesNotMatch(stat[0], /nowrap|ellipsis/);
    const stage = t.match(/<span className="mb-pp-name" style=\{\{[^}]*\}\}>/)[0];
    assert.doesNotMatch(stage, /nowrap|ellipsis/);
    const next = t.match(/<b data-matter-next-title style=\{\{[^}]*\}\}>\{first\.title\}<\/b>/);
    assert.ok(next, "no next-step title");
    assert.doesNotMatch(next[0], /nowrap|ellipsis/);
});

test("the sidebar (and its collapse button) sits above the sticky top bar", () => {
    const d = src("Dashboard.jsx");
    const side = Number(d.match(/zIndex: isMobile \? 41 : (\d+),/)[1]);
    const bar = Number(d.match(/position: "sticky", top: 0, zIndex: (\d+),/)[1]);
    assert.ok(side > bar, `sidebar ${side} must be above the top bar ${bar}`);
});

test("My Cases and the Overview read what waits on the client from one module", () => {
    assert.match(src("ModTracking.jsx"), /from "\.\/todoSources\.js"/);
    assert.match(src("ModOverview.jsx"), /from "\.\/todoSources\.js"/);
    assert.doesNotMatch(src("ModTracking.jsx"), /const readAllV2Documents = /, "the reader must not be copied back");
});

test("a case title may take two lines so the row's buttons stay on screen", () => {
    const title = src("ModTracking.jsx").match(/<b data-matter-title [^\n]*style=\{\{[^}]*\}\}>/)[0];
    assert.doesNotMatch(title, /nowrap/);
    assert.match(title, /WebkitLineClamp: 2/);
});

test("a case tile's line wraps instead of 'Book one with Test …'", () => {
    const sub = src("ModTracking.jsx").match(/<span data-tile-sub style=\{\{[^}]*\}\}>\{c\.sub\}<\/span>/);
    assert.ok(sub, "no tile sub line");
    assert.doesNotMatch(sub[0], /nowrap|ellipsis/);
});
