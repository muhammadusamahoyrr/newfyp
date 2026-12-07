/* Lawyer dashboard end-to-end audit fixes (2026-12-05).
 *
 * Run as the demo lawyer, the app showed:
 *  1. the sidebar cutting "Documents" / "Document review" to "Docum…";
 *  2. the cases list cutting a status to "In Pro…";
 *  3. Settings telling a lawyer verified by Attorney.AI "0 of 4 documents
 *     uploaded" (and a "Verification 0/4" chip) beside a "Done";
 *  4. "100 devices" for anyone with more than 100 sessions (the list's cap);
 *  5. "Review requests 4" with no hint that only some wait on the lawyer;
 *  6. a case Overview reading "Nothing on this case yet" while its Documents
 *     tab listed a document the client had sent;
 *  7. a 404 review-requests probe repeated on every page load.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Element",
                    "Node", "Event", "CustomEvent", "MouseEvent", "KeyboardEvent", "MutationObserver",
                    "getComputedStyle", "localStorage", "sessionStorage", "BroadcastChannel"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
dom.window.matchMedia = dom.window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
define("matchMedia", dom.window.matchMedia);

const React = (await import("react")).default;
const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { AuthProvider } = await import("../src/context/AuthContext.jsx");
const { ToastCtx } = await import("../src/components/lawyer/Toast.jsx");
const { CaseCtx, NotifCtx } = await import("../src/components/lawyer/theme.js");
const { SettingsPage } = await import("../src/components/lawyer/SettingsPage.jsx");
const { DashboardPage } = await import("../src/components/lawyer/DashboardPage.jsx");
const { CasesPage } = await import("../src/components/lawyer/CasesPage.jsx");
const { default: App } = await import("../src/components/lawyer/App.jsx");
const { pktToday } = await import("../src/lib/bookingTime.js");
const h = React.createElement;

const settle = (ms = 60) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const src = (p) => readFileSync(new URL(`../src/components/lawyer/${p}`, import.meta.url), "utf8");

async function render(tree, wait = 100) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(tree); });
    await settle(wait);
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}

test.beforeEach(() => {
    api.__reset();
    try { sessionStorage.clear(); } catch { /* none */ }
    api.__respond("bootstrapAuth", true);
});
test.after(() => dom.window.close());

/* 1 + 2: layout */

test("the sidebar is wide enough for 'Documents' and 'Document review' with their badges", () => {
    const layout = src("layout.jsx");
    assert.match(layout, /width: collapsed \? 56 : 236,/);
    assert.match(layout, /minWidth: collapsed \? 56 : 236,/);
    assert.match(layout, /left: \(collapsed \? 56 : 236\) - 16/, "the collapse handle must follow the new width");
    assert.doesNotMatch(layout, /collapsed \? 56 : 216/);
});

test("a case's meta line wraps rather than cutting its status", () => {
    const css = src("CasesPage.jsx").match(/\[data-cases-home\] \.ch-list \.ch-meta\{[^}]*\}/)[0];
    assert.match(css, /flex-wrap:wrap/);
    assert.doesNotMatch(css, /nowrap|overflow:hidden/);
});

/* 3 + 4: Settings */

async function mountSettings({ kycStatus, docs = {}, sessions }) {
    api.__respond("getMe", { data: { _id: "l1", role: "lawyer", lawyer_profile: { kyc_status: kycStatus } }, error: null });
    api.__respond("listMyKycDocuments", { data: docs, error: null });
    api.__respond("listSessions", { data: sessions, error: null });
    return render(h(AuthProvider, null, h(ToastCtx.Provider, { value: { show: () => {} } }, h(SettingsPage))), 120);
}
const items = (n) => Array.from({ length: n }, (_, i) => ({ session_id: `s${i}`, current: i === 0, user_agent: "Chrome", last_used_at: new Date().toISOString() }));
const meta = (name) => ({ filename: name, size: 1000, uploaded_at: new Date().toISOString() });

test("a lawyer verified by Attorney.AI with no uploads is not told '0 of 4'", async () => {
    const view = await mountSettings({ kycStatus: "approved", sessions: { items: items(1), total: 1 } });
    try {
        const t = view.container.textContent;
        assert.match(t, /Verified by Attorney\.AI/);
        assert.doesNotMatch(t, /0 of 4 documents/);
        assert.doesNotMatch(t, /Verification 0\/4/);
        assert.match(t, /Verified/);
    } finally { await view.unmount(); }
});

test("a lawyer still uploading sees the real count, approved or not", async () => {
    const view = await mountSettings({ kycStatus: "pending", docs: { education: meta("llb.pdf") }, sessions: { items: items(1), total: 1 } });
    try {
        const t = view.container.textContent;
        assert.match(t, /1 of 4 documents uploaded/);
        assert.match(t, /Verification 1\/4/);
        assert.doesNotMatch(t, /Verified by Attorney\.AI/);
    } finally { await view.unmount(); }
});

test("the device count is the server's total, not the 100 rows it sends", async () => {
    const view = await mountSettings({ kycStatus: "approved", sessions: { items: items(100), total: 137 } });
    try {
        const t = view.container.textContent;
        assert.match(t, /137 devices/);
        assert.match(t, /137 active sessions/);
        assert.doesNotMatch(t, /100 devices/);
    } finally { await view.unmount(); }
});

test("an older server without a total still shows the list's length", async () => {
    const view = await mountSettings({ kycStatus: "approved", sessions: { items: items(3) } });
    try { assert.match(view.container.textContent, /3 devices/); } finally { await view.unmount(); }
});

/* 5: Dashboard */

function serveDashboard(counts) {
    api.__respond("getMe", { data: { _id: "l1", role: "lawyer", full_name: "Asad Ali" }, error: null });
    api.__respond("listCases", (args = {}) => (args.status
        ? { data: { items: [], total: 0, page: 1, page_size: 1, pages: 1 }, error: null }
        : { data: { items: [], total: 0 }, error: null }));
    api.__respond("listAppointments", { data: { items: [], total: 0, pages: 1 }, error: null });
    api.__respond("reviewQueueV2", { data: { items: [], next_cursor: null, status: "all", counts }, error: null, status: 200 });
    api.__respond("listAgreements", { data: { items: [], total: 0 }, error: null });
    api.__respond("listTasks", { data: [], error: null });
}
const mountDashboard = () => render(h(AuthProvider, null,
    h(NotifCtx.Provider, { value: { addNotif: () => {} } },
        h(CaseCtx.Provider, { value: { setOpenCaseId: () => {}, setActiveCase: () => {}, setPage: () => {} } }, h(DashboardPage)))));

test("Review requests keeps its total and says how many wait for the lawyer", async () => {
    serveDashboard({ all: 5, submitted: 2, approved: 1, returned: 1, rejected: 1 });
    const view = await mountDashboard();
    try {
        const card = view.container.querySelector('section[aria-label="Key Metrics"] [data-metric="Review requests"]');
        assert.ok(card, "no Review requests counter");
        assert.equal(card.querySelector(".ds-mn").textContent.trim(), "5");
        assert.equal(card.querySelector("[data-metric-note]")?.textContent, "2 waiting for you");
    } finally { await view.unmount(); }
});

test("no requests at all: no note under the zero", async () => {
    serveDashboard({ all: 0, submitted: 0, approved: 0, returned: 0, rejected: 0 });
    const view = await mountDashboard();
    try {
        const card = view.container.querySelector('[data-metric="Review requests"]');
        assert.equal(card.querySelector("[data-metric-note]"), null);
    } finally { await view.unmount(); }
});

/* 6: Case Overview */

test("a document the client sent shows in the case's Recent activity", async () => {
    const CASE = { _id: "665f00000000000000000001", case_number: "CIV-2026-001", title: "Rent arrears",
        client_id: "cl1", client_name: "Bilal", province: "punjab", case_type: "civil", status: "in_progress", hearing_dates: [] };
    api.__respond("listCases", { data: { items: [CASE] }, error: null });
    api.__respond("listEngagements", { data: [], error: null });
    api.__respond("listTasks", { data: [], error: null });
    api.__respond("listMessages", { data: [], error: null });
    api.__respond("listDocuments", { data: [], error: null });
    api.__respond("myDocumentsV2", { data: { items: [] }, error: null });
    // Only submitted_at — no updated_at, as the review queue sends it.
    api.__respond("reviewQueueV2", { data: { items: [{ id: "rr1", case_id: CASE._id, title: "Tenancy agreement",
        review_status: "submitted", submitted_at: `${pktToday()}T05:00:00Z` }], next_cursor: null }, error: null });
    function Host() {
        const [openCaseId, setOpenCaseId] = useState(CASE.case_number);
        return h(CaseCtx.Provider, { value: { openCaseId, setOpenCaseId, activeCase: null, setActiveCase: () => {},
            docs: {}, setDocs: () => {}, setPage: () => {} } }, h(CasesPage));
    }
    const view = await render(h(Host), 200);
    try {
        const t = view.container.textContent;
        assert.match(t, /Tenancy agreement/);
        assert.match(t, /Sent by the client/);
        assert.doesNotMatch(t, /Nothing on this case yet/);
    } finally { await view.unmount(); }
});

/* 7: the review-requests probe */

function serveApp() {
    api.__respond("getMe", { data: { _id: "l1", role: "lawyer", full_name: "Asad Ali",
        lawyer_profile: { bar_number: "LHR-1234", specializations: ["civil"] } }, error: null });
    api.__respond("getNotifications", { data: [], error: null });
    api.__respond("openNotificationSocket", () => { const s = new dom.window.EventTarget(); s.close = () => {}; return s; });
    api.__respond("listCases", { data: { items: [], total: 0, pages: 1 }, error: null });
    api.__respond("listEngagements", { data: [], error: null });
    api.__respond("listAppointments", { data: { items: [], total: 0, pages: 0 }, error: null });
    api.__respond("listMessages", { data: [], error: null });
    api.__respond("listTasks", { data: [], error: null });
    api.__respond("listReviewInbox", { data: null, error: { message: "feature_disabled" }, status: 404 });
}
const mountApp = () => {
    try { localStorage.setItem("lawyer_onboarded", "1"); } catch { /* none */ }
    return render(h(AuthProvider, null, h(App, { initialPage: "dashboard" })), 150);
};

test("the review-requests probe is asked once per browser session", async () => {
    serveApp();
    const first = await mountApp();
    await first.unmount();
    assert.equal(api.__calls("listReviewInbox").length, 1, "the first load asks");
    assert.equal(sessionStorage.getItem("aai-review-queue-on"), "0");

    const second = await mountApp();
    await second.unmount();
    assert.equal(api.__calls("listReviewInbox").length, 1, "a later load in the same session must not ask again");
});

test("an on answer is remembered as on", async () => {
    serveApp();
    api.__respond("listReviewInbox", { data: { items: [] }, error: null });
    const view = await mountApp();
    await view.unmount();
    assert.equal(sessionStorage.getItem("aai-review-queue-on"), "1");
});

test("dashboard counter labels wrap and fit six to a row instead of 'CONFIRM…'", () => {
    const dash = src("DashboardPage.jsx");
    const ml = dash.match(/\[data-dash-ws\] \.ds-ml\{[^}]*\}/)[0];
    assert.doesNotMatch(ml, /white-space:nowrap/, "a two-word label ('Waiting on others') must be able to wrap");
    assert.match(ml, /-webkit-line-clamp:2/);
    assert.match(dash, /\.ds-row\.c6 \.ds-m\{padding:14px 12px\}/);
    assert.match(dash, /\.ds-row\.c6 \.ds-mi\{width:28px;height:28px/);
    assert.match(dash, /<span className="ds-ml" title=\{label\}>/, "the full label on hover");
});
