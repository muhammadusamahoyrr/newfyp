/* The lawyer dashboard's numbers are real (v4, 2026-12-04).
 *
 * The dashboard is now the supervisor's reference pattern: Key Metrics, then
 * one section per sidebar menu (Appointments, Cases, Clients, Cause Lists,
 * Documents), each a row of counters and charts. These tests hold what the
 * older Phase 2.2 tests held — counts come from the server where it can
 * count, a real zero is 0 (not "—"), and counts drawn from a partial list are
 * shown as a floor — plus the new parts: per-status totals, agreements that
 * wait on THIS lawyer, the "over time" buckets, and Ctrl K.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event",
                    "CustomEvent", "MouseEvent", "KeyboardEvent", "MutationObserver",
                    "getComputedStyle", "localStorage", "sessionStorage"]) {
    define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { AuthProvider } = await import("../src/context/AuthContext.jsx");
const { CaseCtx, NotifCtx } = await import("../src/components/lawyer/theme.js");
const { DashboardPage, timeBuckets, countByBucket } = await import("../src/components/lawyer/DashboardPage.jsx");
const { pktToday } = await import("../src/lib/bookingTime.js");
const h = React.createElement;

const settle = (ms = 60) => act(async () => { await new Promise(r => setTimeout(r, ms)); });

const kase = (n, status, extra = {}) => ({ _id: `665f0000000000000000000${n}`, case_number: `CIV-2026-00${n}`,
    title: `Matter ${n}`, client_id: `cl${n}`, client_name: `Client ${n}`, province: "punjab",
    case_type: "civil", status, hearing_dates: [], ...extra });

// `byStatus` is what the server would count per status (its `total` for `?status=`).
function serve({ cases = [], total = cases.length, byStatus = {}, appts = {}, review = null, agreements = [] } = {}) {
    api.__reset();
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "l1", role: "lawyer", full_name: "Asad Ali" }, error: null });
    api.__respond("listCases", (args = {}) => (args.status
        ? { data: { items: [], total: byStatus[args.status] ?? 0, page: 1, page_size: 1, pages: 1 }, error: null }
        : { data: { items: cases, total }, error: null }));
    api.__respond("listAppointments", (args = {}) => (args.page_size === 1
        ? { data: { items: [], total: args.status ? (appts[args.status] ?? 0) : (appts.all ?? 0), pages: 1 }, error: null }
        : { data: { items: appts.rows || [], total: (appts.rows || []).length, pages: 1 }, error: null }));
    api.__respond("reviewQueueV2", { data: { items: review?.items || [], next_cursor: null, status: "all",
        counts: review?.counts || { all: 0, submitted: 0, approved: 0, returned: 0, rejected: 0 } }, error: null, status: 200 });
    api.__respond("listAgreements", { data: { items: agreements, total: agreements.length }, error: null });
    api.__respond("listTasks", { data: [], error: null });
}

async function mount(ctx = {}) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
        root.render(h(AuthProvider, null,
            h(NotifCtx.Provider, { value: { addNotif: () => {} } },
                h(CaseCtx.Provider, { value: { setOpenCaseId: () => {}, setActiveCase: () => {}, setPage: () => {}, ...ctx } },
                    h(DashboardPage)))));
    });
    await settle();
    return { container, root, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}

// A counter's value, by its section and label.
function metric(container, section, label) {
    const sec = container.querySelector(`section[aria-label="${section}"]`);
    assert.ok(sec, `no "${section}" section`);
    const card = sec.querySelector(`[data-metric="${label}"]`);
    assert.ok(card, `no "${label}" counter in ${section}`);
    return card.querySelector(".ds-mn").textContent.trim();
}

test("the page is Key Metrics, then the sidebar's sections in order — no brief, no lists", async () => {
    serve({ cases: [kase(1, "in_progress")] });
    const view = await mount();
    try {
        const order = [...view.container.querySelectorAll("section.ds-sec")].map(s => s.getAttribute("aria-label"));
        assert.deepEqual(order, ["Key Metrics", "Appointments", "Cases", "Clients", "Cause Lists", "Documents"]);
        assert.doesNotMatch(view.container.querySelector(".ds-wrap").textContent, /Daily brief|Recent cases|Recent activity|Critical dates/);
        assert.match(view.container.textContent, /Dashboard/);
    } finally { await view.unmount(); }
});

test("case counters are the server's totals, asked one status at a time", async () => {
    serve({ cases: [kase(1, "in_progress"), kase(2, "open")], total: 120,
            byStatus: { open: 30, pending_lawyer: 4, in_progress: 61, closed: 20, dismissed: 5 } });
    const view = await mount();
    try {
        assert.equal(metric(view.container, "Key Metrics", "Total cases"), "120");
        assert.equal(metric(view.container, "Cases", "Open"), "34", "open + waiting for a lawyer");
        assert.equal(metric(view.container, "Cases", "In progress"), "61");
        assert.equal(metric(view.container, "Cases", "Closed"), "20");
        assert.equal(metric(view.container, "Cases", "Dismissed"), "5");
        const asked = api.__calls("listCases").map(c => c.args[0]?.status).filter(Boolean).sort();
        assert.deepEqual(asked, ["closed", "dismissed", "in_progress", "open", "pending_lawyer"]);
        // Counted from a partial list (2 of 120 rows), so a floor.
        assert.equal(metric(view.container, "Clients", "Total clients"), "2+");
    } finally { await view.unmount(); }
});

test("a real zero is shown as 0, not as unknown", async () => {
    serve({});
    const view = await mount();
    try {
        for (const [sec, label] of [["Key Metrics", "Total cases"], ["Appointments", "Pending"], ["Documents", "Waiting"],
                                    ["Documents", "Waiting on you"], ["Cause Lists", "Upcoming hearings"]]) {
            assert.equal(metric(view.container, sec, label), "0", `${sec} › ${label}`);
        }
    } finally { await view.unmount(); }
});

test("appointment counters are the server's per-status totals; the type chart counts the year's rows", async () => {
    const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
    serve({ appts: { all: 11, pending: 1, confirmed: 2, completed: 2, cancelled: 3, no_show: 3,
        rows: [{ mode: "video", scheduled_at: day(3) }, { mode: "video", scheduled_at: day(40) }, { mode: "in_person", scheduled_at: day(2) }] } });
    const view = await mount();
    try {
        assert.equal(metric(view.container, "Appointments", "Total"), "11");
        assert.equal(metric(view.container, "Appointments", "No-show"), "3");
        const asked = api.__calls("listAppointments").map(c => c.args[0]).filter(a => a?.status).map(a => a.status).sort();
        assert.deepEqual(asked, ["cancelled", "completed", "confirmed", "expired", "no_show", "pending"]);
        const year = api.__calls("listAppointments").map(c => c.args[0] || {}).find(a => a.starts_from);
        assert.match(year.starts_from, /T00:00:00\+05:00$/, "the year's rows are asked for by date");
        const legend = view.container.querySelector('section[aria-label="Appointments"] .ds-legend').textContent;
        assert.match(legend, /Video · 2/);
        assert.match(legend, /In person · 1/);
    } finally { await view.unmount(); }
});

test("review counters come from the queue's own counts", async () => {
    serve({ review: { counts: { all: 4, submitted: 1, approved: 1, returned: 1, rejected: 1 } } });
    const view = await mount();
    try {
        assert.equal(metric(view.container, "Key Metrics", "Review requests"), "4");
        for (const label of ["Waiting", "Approved", "Returned", "Rejected"]) assert.equal(metric(view.container, "Documents", label), "1");
        assert.equal(api.__calls("reviewQueueV2")[0].args[0].status, "all");
    } finally { await view.unmount(); }
});

test("an agreement waits on this lawyer only while it is pending and their own signature is missing", async () => {
    serve({ agreements: [
        { id: "a1", status: "pending", parties: [{ user_id: "l1", signed: false }, { user_id: "c1", signed: true }] },
        { id: "a2", status: "pending", parties: [{ user_id: "l1", signed: true }, { user_id: "c1", signed: false }] },
        { id: "a3", status: "executed", parties: [{ user_id: "l1", signed: true }] },
        // cancelled while still unsigned by this lawyer: counted as cancelled, never as waiting
        { id: "a4", status: "cancelled", parties: [{ user_id: "l1", signed: false }] },
    ] });
    const view = await mount();
    try {
        assert.equal(metric(view.container, "Documents", "Agreements"), "4");
        assert.equal(metric(view.container, "Documents", "Waiting on you"), "1");
        assert.equal(metric(view.container, "Documents", "Waiting on others"), "1");
        assert.equal(metric(view.container, "Documents", "Fully signed"), "1");
        assert.equal(metric(view.container, "Documents", "Cancelled"), "1");
    } finally { await view.unmount(); }
});

test("hearings ahead are counted from the cases; a hearing with an outcome is not ahead", async () => {
    const plus = (n) => { const d = new Date(`${pktToday()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString(); };
    serve({ cases: [kase(1, "in_progress", { hearing_dates: [
        { date: plus(2), outcome: null }, { date: plus(20), outcome: null }, { date: plus(3), outcome: "adjourned" }, { date: plus(-4), outcome: null },
    ] })] });
    const view = await mount();
    try {
        assert.equal(metric(view.container, "Cause Lists", "Upcoming hearings"), "2");
        assert.equal(metric(view.container, "Cause Lists", "This week"), "1");
    } finally { await view.unmount(); }
});

test("over-time buckets: 7 days, 4 weeks or 12 months, ending today", () => {
    const today = "2026-12-04";
    assert.equal(timeBuckets("week", today).length, 7);
    assert.equal(timeBuckets("month", today).length, 4);
    const year = timeBuckets("year", today);
    assert.equal(year.length, 12);
    assert.equal(year[11].label, "Dec");
    assert.equal(year[0].label, "Jan");
    const rows = countByBucket(["2026-10-11T10:00:00Z", "2026-10-30T10:00:00Z", "2026-12-03T10:00:00Z", "2025-10-01T10:00:00Z"], "year", today);
    assert.equal(rows.find(r => r.label === "Oct").value, 2, "last year's October is outside the range");
    assert.equal(rows.find(r => r.label === "Dec").value, 1);
    assert.equal(countByBucket(["2026-12-03T10:00:00Z", "2026-11-20T10:00:00Z"], "week", today).reduce((s, r) => s + r.value, 0), 1);
});

test("the over-time range buttons change what the chart counts", async () => {
    serve({ review: { counts: { all: 2, submitted: 2, approved: 0, returned: 0, rejected: 0 },
        items: [{ submitted_at: new Date(Date.now() - 2 * 864e5).toISOString() }, { submitted_at: new Date(Date.now() - 90 * 864e5).toISOString() }] } });
    const view = await mount();
    try {
        const card = view.container.querySelector('[data-over-time="requests"]');
        assert.match(card.textContent, /2 requests · last 12 months/);
        const week = [...card.querySelectorAll("button")].find(b => b.textContent === "Last week");
        await act(async () => { week.click(); });
        assert.match(card.textContent, /1 requests · last 7 days/);
        assert.equal(week.getAttribute("aria-pressed"), "true");
    } finally { await view.unmount(); }
});

// 2026-12-03: Ctrl K found pages only; a client's name or a case number
// offered nothing but "Ask AI". Kept with the v4 page (the user's choice).
test("Ctrl K finds a case by its client, number or title, and opens it", async () => {
    serve({ cases: [
        kase(1, "in_progress", { title: "Cheque dishonour", client_name: "Imran Ali" }),
        kase(2, "open", { title: "Rent dispute", client_name: "Ayesha Khan" }),
    ] });
    const opened = [];
    if (!dom.window.HTMLElement.prototype.scrollIntoView) dom.window.HTMLElement.prototype.scrollIntoView = () => {};
    const view = await mount({ setOpenCaseId: (id) => opened.push(id) });
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true })); });
    const input = document.querySelector('input[aria-label="Search or jump to"]');
    assert.ok(input, "the palette did not open");
    const typeIn = async (v) => act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(input, v);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const rows = () => [...document.querySelectorAll(".db-pal-row")].map(b => b.textContent);
    await typeIn("imran");
    assert.ok(rows().some(r => /CIV-2026-001 · Cheque dishonour — Imran Ali/.test(r)), rows().join(" | "));
    assert.ok(!rows().some(r => /Rent dispute/.test(r)));
    await typeIn("cheque");
    const row = [...document.querySelectorAll(".db-pal-row")].find(b => /Cheque dishonour/.test(b.textContent));
    await act(async () => { row.click(); });
    assert.deepEqual(opened, ["CIV-2026-001"]);
    assert.equal(document.querySelector('input[aria-label="Search or jump to"]'), null, "the palette stayed open");
    await view.unmount();
});
