/* The admin is told when a lawyer waits for approval (2026-12-07).
 *
 * The server notifies every admin (kyc_submitted). The admin sidebar now has a
 * Notifications row with an unread count that updates live, and a notice opens
 * THAT lawyer's review on the KYC page, which shows everything the lawyer filled
 * in during onboarding.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event", "CustomEvent", "MouseEvent", "KeyboardEvent",
                    "MutationObserver", "getComputedStyle", "sessionStorage", "localStorage", "requestAnimationFrame", "cancelAnimationFrame"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
if (!globalThis.requestAnimationFrame) define("requestAnimationFrame", cb => setTimeout(cb, 0));
define("IS_REACT_ACT_ENVIRONMENT", true);
if (!dom.window.matchMedia) dom.window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
define("matchMedia", dom.window.matchMedia);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { LIGHT } = await import("../src/components/admin/themes.js");
const { adminVars, ADMIN_KIT_CSS } = await import("../src/components/admin/adminKit.jsx");
const { ago, adminNotificationTarget } = await import("../src/components/admin/AdminBell.jsx");
const h = React.createElement;

const settle = (ms = 40) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const click = async el => { assert.ok(el, "control missing"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };

const WAITING = {
    _id: "law-1", full_name: "Sana Advocate", email: "sana@example.com", phone: "+923001234567", province: "sindh",
    created_at: new Date().toISOString(),
    lawyer_profile: { bar_number: "SBC/77/2020", specializations: ["family"], experience_years: 8, hourly_rate: 7500,
                      address: "Clifton, Karachi", bio: "Family law since 2017.", kyc_documents: {} },
};

/** A socket the test can push messages through. */
function fakeSocket() {
    let onMessage = null;
    api.__respond("openNotificationSocket", async cb => { onMessage = cb; return { addEventListener() {}, close() {} }; });
    return msg => act(async () => { onMessage(msg); });
}

async function mountAdmin(section = "dashboard") {
    const { AuthProvider } = await import("../src/context/AuthContext.jsx");
    const { default: AdminApp } = await import("../src/components/admin/AdminApp.jsx");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(AuthProvider, null, h(AdminApp, { initialSection: section }))); });
    await settle(80);
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}

test("a kyc_submitted notice opens that lawyer's review; other notices go nowhere", () => {
    assert.deepEqual(adminNotificationTarget({ type: "kyc_submitted", payload: { lawyer_id: "law-1" } }), ["kyc", { lawyerId: "law-1" }]);
    assert.deepEqual(adminNotificationTarget({ type: "kyc_submitted", payload: {} }), ["kyc", null]);
    assert.equal(adminNotificationTarget({ type: "info" }), null);
});

test("ago() reads a time without inventing one", () => {
    const now = Date.parse("2026-12-07T12:00:00Z");
    assert.equal(ago("2026-12-07T11:59:30Z", now), "just now");
    assert.equal(ago("2026-12-07T11:45:00Z", now), "15 min ago");
    assert.equal(ago("2026-12-07T09:00:00Z", now), "3 h ago");
    assert.equal(ago(null, now), "");
    assert.equal(ago("not a date", now), "");
});

test("the bell counts unread notices, takes live ones, and a notice opens the lawyer's full review", async () => {
    api.__reset();
    api.__respond("adminGetAnalytics", { data: { pending_kyc: 0, total_users: 1, total_cases: 0, total_documents: 0, users_by_role: {}, cases_by_status: {} } });
    api.__respond("listOpenDisputes", { data: { items: [], total: 0, page: 1, page_size: 1, pages: 0 } });
    api.__respond("getNotifications", { data: [
        { id: "n-old", type: "info", title: "Old notice", body: "Read already", read: true, created_at: new Date().toISOString() },
    ] });
    api.__respond("adminListPendingKYC", { data: [WAITING] });
    api.__respond("adminListLawyers", { data: [] });
    const push = fakeSocket();
    const ui = await mountAdmin("dashboard");
    const c = ui.container;
    assert.ok(c.querySelector("[data-admin-bell]"), "the sidebar has no Notifications row");
    assert.equal(c.querySelector("[data-bell-count]"), null, "a read notice is counted as unread");

    // A lawyer finishes onboarding: the notice arrives live, and the sidebar's KYC count is re-read.
    const analyticsBefore = api.__calls("adminGetAnalytics").length;
    await push({ type: "notification", notification: { id: "n-1", type: "kyc_submitted", title: "Lawyer waiting for approval",
        body: "Sana Advocate (Bar SBC/77/2020) finished onboarding.", payload: { lawyer_id: "law-1" }, created_at: new Date().toISOString() } });
    await settle();
    assert.equal(c.querySelector("[data-bell-count]")?.textContent, "1");
    assert.ok(api.__calls("adminGetAnalytics").length > analyticsBefore, "the sidebar counts were not refreshed");

    await click(c.querySelector("[data-admin-bell]"));
    const panel = c.querySelector("[data-admin-bell-panel]");
    assert.ok(panel, "the panel did not open");
    assert.deepEqual([...panel.querySelectorAll("[data-bell-row]")].map(r => r.dataset.bellRow), ["n-1", "n-old"]);

    await click(panel.querySelector('[data-bell-row="n-1"]'));
    // The page change waits for the old page's exit animation.
    for (let i = 0; i < 30 && !c.querySelector("[data-admin-kyc]"); i++) await settle(100);
    await settle(150);
    assert.deepEqual(api.__calls("markNotificationRead").map(x => x.args[0]), ["n-1"]);
    assert.equal(c.querySelector("[data-admin-bell-panel]"), null, "the panel stays open");
    assert.equal(c.querySelector("[data-bell-count]"), null, "the opened notice is still unread");
    assert.ok(c.querySelector("[data-admin-kyc]"), "the KYC page did not open");

    // The drawer is THAT lawyer, with what they filled in.
    const drawer = document.querySelector('[aria-label="Review lawyer"]') || c.querySelector('[aria-label="Review lawyer"]');
    assert.ok(drawer, "the lawyer's review did not open");
    const text = drawer.textContent;
    for (const want of ["Sana Advocate", "SBC/77/2020", "family", "Sindh", "Clifton, Karachi", "+923001234567", "8 years", "PKR 7,500", "Family law since 2017."]) {
        assert.ok(text.includes(want), `the review does not show ${want}`);
    }
    assert.ok([...drawer.querySelectorAll("button")].some(b => b.textContent.includes("Approve")), "no Approve in the review");
    await ui.unmount();
});

test("a notice for a lawyer who is no longer waiting says so instead of opening nothing", async () => {
    api.__reset();
    api.__respond("adminListPendingKYC", { data: [] });
    api.__respond("adminListLawyers", { data: [] });
    const { KYCVerification } = await import("../src/components/admin/AdminKYCVerification.jsx");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h("div", { style: adminVars(LIGHT) }, h("style", null, ADMIN_KIT_CSS), h(KYCVerification, { T: LIGHT, args: { lawyerId: "gone" } }))); });
    await settle(80);
    assert.match(container.textContent, /no longer waiting for review/);
    await act(async () => root.unmount());
    container.remove();
});

test("a waiting lawyer without a province is flagged before the admin tries to approve", async () => {
    api.__reset();
    api.__respond("adminListPendingKYC", { data: [{ ...WAITING, _id: "law-2", province: null }] });
    api.__respond("adminListLawyers", { data: [] });
    const { KYCVerification } = await import("../src/components/admin/AdminKYCVerification.jsx");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h("div", { style: adminVars(LIGHT) }, h("style", null, ADMIN_KIT_CSS), h(KYCVerification, { T: LIGHT, args: { lawyerId: "law-2" } }))); });
    await settle(80);
    const drawer = document.querySelector('[aria-label="Review lawyer"]');
    assert.ok(drawer, "the review did not open");
    assert.match(drawer.textContent, /No province yet/);
    await act(async () => root.unmount());
    container.remove();
});

test("a decision refreshes the sidebar's KYC count at once, not on the next page change", async () => {
    api.__reset();
    api.__respond("adminListPendingKYC", { data: [WAITING] });
    api.__respond("adminListLawyers", { data: [] });
    api.__respond("adminProcessKYC", { data: { message: "ok" }, error: null });
    const { KYCVerification } = await import("../src/components/admin/AdminKYCVerification.jsx");
    let refreshed = 0;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h("div", { style: adminVars(LIGHT) }, h("style", null, ADMIN_KIT_CSS), h(KYCVerification, { T: LIGHT, onCounts: () => { refreshed += 1; } }))); });
    await settle(80);
    await click(container.querySelector('[aria-label="Approve Sana Advocate"]'));
    assert.equal(refreshed, 1);
    await act(async () => root.unmount());
    container.remove();
});
