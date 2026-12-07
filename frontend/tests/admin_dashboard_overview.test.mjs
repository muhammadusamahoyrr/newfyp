/* Admin dashboard (2026-12-05, preview v19).
 *
 * Pins what the numbers mean: "this month" counts only this month, money
 * counts only payments paid in the last 12 months, "verified" leaves closed
 * accounts out, "not moving" means an active case with no update for 30+
 * days; "Needs your decision" lists only real work; the calendar asks the
 * server for the month it shows and explains a day when clicked; cards open
 * their page.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event", "CustomEvent", "MouseEvent",
                    "MutationObserver", "getComputedStyle", "sessionStorage", "localStorage", "requestAnimationFrame", "cancelAnimationFrame"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
if (!globalThis.requestAnimationFrame) define("requestAnimationFrame", cb => setTimeout(cb, 0));
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { Dashboard } = await import("../src/components/admin/AdminDashboard.jsx");
const h = React.createElement;

const settle = (ms = 40) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const click = async el => { assert.ok(el, "control missing"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };

const NOW = new Date();
const daysAgo = d => new Date(+NOW - d * 864e5).toISOString();
const lastMonth = new Date(NOW.getFullYear(), NOW.getMonth() - 1, 15).toISOString();
const ymd = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const thisMonthKey = `${NOW.getFullYear()}-${String(NOW.getMonth() + 1).padStart(2, "0")}`;
// A date inside this month and not in the future, for "new this month".
const inMonth = new Date(NOW.getFullYear(), NOW.getMonth(), 1, 12).toISOString();

function stubAll() {
    api.__reset();
    api.__respond("adminGetAnalytics", { data: { total_users: 4, total_cases: 3, total_documents: 0, pending_kyc: 0,
        users_by_role: { lawyer: 3, client: 1 }, cases_by_status: { draft: 1, open: 1, in_progress: 1 } } });
    api.__respond("listOpenDisputes", { data: { items: [], total: 0 } });
    api.__respond("adminListUsers", { data: { items: [
        { _id: "u1", role: "client", full_name: "New Client", created_at: inMonth, is_active: true },
        { _id: "u2", role: "lawyer", full_name: "Old Lawyer", created_at: lastMonth, is_active: true },
    ], total: 2 } });
    // `stale` is the server count of live cases untouched for 30+ days (2026-12-05): c1 only.
    api.__respond("adminListCases", (args = {}) => args.stale ? { data: { items: [], total: 1 } } : { data: { items: [
        { _id: "c1", case_type: "civil", status: "open", client_name: "A", created_at: daysAgo(60), updated_at: daysAgo(45) },       // not moving
        { _id: "c2", case_type: "family", status: "in_progress", client_name: "B", created_at: daysAgo(10), updated_at: daysAgo(2) },
        { _id: "c3", case_type: "civil", status: "draft", client_name: "C", created_at: inMonth, updated_at: daysAgo(400) },        // a draft is not "not moving"
    ], total: 3 } });
    api.__respond("adminListLawyers", { data: [
        { _id: "l1", kyc_state: "verified" }, { _id: "l2", kyc_state: "verified" },
        { _id: "l3", kyc_state: "not_submitted" }, { _id: "l4", kyc_state: "closed" },
    ] });
    api.__respond("adminListPayments", { data: { items: [
        { id: "p1", status: "paid", amount: 3000, paid_at: daysAgo(20), created_at: daysAgo(21), payer_name: "A", payee_name: "Adv" },
        { id: "p2", status: "paid", amount: 9000, paid_at: daysAgo(500), created_at: daysAgo(501), payer_name: "A", payee_name: "Adv" },   // older than 12 months
        { id: "p3", status: "expired", amount: 5000, paid_at: null, created_at: daysAgo(30), payer_name: "A", payee_name: "Adv" },
    ] } });
    api.__respond("adminAppointmentsPerDay", m => ({ data: { month: m, days: { [`${m}-03`]: 2 } } }));
}
async function mount(props = {}) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(Dashboard, { nav: () => {}, user: { full_name: "Demo Admin" }, ...props })); });
    await settle(80);
    return { q: s => container.querySelector(s), qa: s => [...container.querySelectorAll(s)], text: () => container.textContent,
        unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}

test("the four numbers count what they say", async () => {
    stubAll();
    const ui = await mount();
    assert.match(ui.q('[data-kpi="users"]').textContent, /\+1 this month · 3 lawyers, 1 clients/);
    assert.match(ui.q('[data-kpi="cases"]').textContent, /2 active · 1 new this month/);
    assert.equal(ui.q("[data-kpi-collected]").textContent, "PKR3,000", "only payments paid in the last 12 months");
    assert.match(ui.q("[data-kpi-verified]").textContent, /^2\s*\/ 3$/, "a closed account is not counted as a lawyer");
    assert.match(ui.q('[data-kpi="lawyers"]').textContent, /67%/);
    assert.match(ui.text(), /Welcome, Demo Admin/);
    await ui.unmount();
});

test("Needs your decision lists only real work, and each item opens its page", async () => {
    stubAll();
    const went = [];
    const ui = await mount({ nav: id => went.push(id) });
    const items = ui.qa("[data-attention-go]");
    assert.deepEqual(items.map(b => b.querySelector("[data-attention-label]").textContent), ["1 case not moving", "1 lawyer has not sent KYC"]);
    assert.deepEqual(items.map(b => b.dataset.attentionGo), ["cases", "lawyers"]);
    await click(items[1]);
    await click(ui.q('[data-kpi="payments"]'));
    assert.deepEqual(went, ["lawyers", "payments"]);
    await ui.unmount();
});

test("recent activity is newest first, and the growth chart switches series", async () => {
    stubAll();
    const ui = await mount();
    const first = ui.q("[data-activity] .db-ai b").textContent;
    assert.match(first, /New (client account|civil case started)/, "the newest events are this month's");
    assert.match(ui.q("[data-growth-sub]").textContent, /case/);
    await click(ui.q('[data-growth-mode="users"]'));
    assert.match(ui.q("[data-growth-sub]").textContent, /account/);
    await ui.unmount();
});

test("the calendar asks for the month it shows and explains a day", async () => {
    stubAll();
    const ui = await mount();
    assert.equal(api.__calls("adminAppointmentsPerDay")[0].args[0], thisMonthKey);
    const day3 = ui.q(`[data-day="${thisMonthKey}-03"]`);
    assert.equal(day3.disabled, false, "a day with appointments has a dot");
    await click(day3);
    assert.match(ui.q("[data-cal-info]").textContent, /2 appointments/);
    const caseDay = ui.q(`[data-day="${ymd(inMonth)}"]`);
    await click(caseDay);
    assert.match(ui.q("[data-cal-info]").textContent, /1 new case/);
    await click(ui.q("[data-cal-prev]"));
    const prevKey = (() => { const d = new Date(NOW.getFullYear(), NOW.getMonth() - 1, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; })();
    assert.equal(api.__calls("adminAppointmentsPerDay").at(-1).args[0], prevKey);
    await ui.unmount();
});

test("'not moving' is the server's count and opens Case tracking already filtered (2026-12-05)", async () => {
    stubAll();
    // The server says 7 though the first page of cases holds one such case:
    // the dashboard said 9 while Case tracking said 10.
    api.__respond("adminListCases", (args = {}) => args.stale ? { data: { items: [], total: 7 } }
        : { data: { items: [{ _id: "c1", case_type: "civil", status: "open", client_name: "A", created_at: daysAgo(60), updated_at: daysAgo(45) }], total: 1 } });
    const went = [];
    const ui = await mount({ nav: (id, args) => went.push([id, args]) });
    try {
        const items = ui.qa("[data-attention-go]");
        assert.equal(items[0].querySelector("[data-attention-label]").textContent, "7 cases not moving");
        assert.ok(api.__calls("adminListCases").some(c => c.args[0]?.stale === true), "the count is asked of the server");
        await click(items[0]);
        assert.deepEqual(went, [["cases", { stale: true }]]);
    } finally { await ui.unmount(); }
});
