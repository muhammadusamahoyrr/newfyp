/* Admin redesign, phase 1 (2026-12-05, docs/ADMIN_REDESIGN_PLAN.md).
 *
 * Pins what the new screens promise: a grouped sidebar with gold counts for
 * work that waits, a light/dark choice that is remembered, Users split into
 * Lawyers / Clients / Admins with a status filter, CSV download and Columns,
 * Case tracking's "Not moving" and Board view, and a KYC page whose Approved
 * list comes from the same server state as the queue.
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
if (!dom.window.matchMedia) dom.window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
define("matchMedia", dom.window.matchMedia);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { LIGHT } = await import("../src/components/admin/themes.js");
const { adminVars, ADMIN_KIT_CSS } = await import("../src/components/admin/adminKit.jsx");
const h = React.createElement;

const settle = (ms = 40) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
async function mount(el) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h("div", { style: adminVars(LIGHT) }, h("style", null, ADMIN_KIT_CSS), el)); });
    await settle();
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
const click = async el => { assert.ok(el, "control missing"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };
const choose = async (select, value) => {
    assert.ok(select, "select missing");
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value").set.call(select, value);
    await act(async () => { select.dispatchEvent(new Event("change", { bubbles: true })); });
    await settle();
};
const DAY = 864e5;
const ago = d => new Date(Date.now() - d * DAY).toISOString();

test("the admin shell groups the sidebar, shows gold counts, and remembers light or dark", async () => {
    api.__reset();
    localStorage.removeItem("aai-admin-theme-v2");
    api.__respond("adminGetAnalytics", { data: { pending_kyc: 2, total_users: 3, total_cases: 0, total_documents: 0, users_by_role: {}, cases_by_status: {} } });
    api.__respond("listOpenDisputes", { data: { items: [], total: 3, page: 1, page_size: 1, pages: 3 } });
    const { AuthProvider } = await import("../src/context/AuthContext.jsx");
    const { default: AdminApp } = await import("../src/components/admin/AdminApp.jsx");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(AuthProvider, null, h(AdminApp, { initialSection: "account" }))); });
    await settle(80);
    const app = container.querySelector("[data-admin-app]");
    assert.deepEqual([...container.querySelectorAll("[data-nav-group]")].map(g => g.dataset.navGroup), ["Overview", "People", "Activity", "Settings"]);
    assert.equal(container.querySelector('[data-nav-badge="kyc"]')?.textContent, "2");
    assert.equal(container.querySelector('[data-nav-badge="reports"]')?.textContent, "3");
    // 2026-12-09: a first visit opens in the lawyer apps' look (System).
    assert.equal(app.dataset.look, "app");
    // Both scrolling areas opt out of the app-wide Lenis wheel capture, or the wheel does nothing.
    assert.ok(container.querySelector(".admin-navlist").hasAttribute("data-lenis-prevent"), "the menu cannot take the mouse wheel");
    assert.ok(container.querySelector("[data-admin-main]").hasAttribute("data-lenis-prevent"), "the page cannot take the mouse wheel");
    // Log out and the theme switch live in the account menu, not one stray click away.
    assert.equal(container.querySelector("[data-admin-logout]"), null, "Log out is shown before the menu is opened");
    await click(container.querySelector("[data-admin-me]"));
    assert.ok(container.querySelector("[data-admin-menu] [data-admin-logout]"), "the menu has no Log out");
    assert.deepEqual([...container.querySelectorAll("[data-admin-theme] [data-theme-pref]")].map(b => b.textContent.trim()), ["Light", "System", "Dark"]);
    assert.equal(container.querySelector('[data-theme-pref="system"]').getAttribute("aria-checked"), "true");
    await click(container.querySelector('[data-theme-pref="dark"]'));
    assert.equal(container.querySelector("[data-admin-app]").dataset.mode, "dark");
    assert.equal(container.querySelector('[data-theme-pref="dark"]').getAttribute("aria-checked"), "true");
    assert.equal(localStorage.getItem("aai-admin-theme-v2"), "dark");
    await act(async () => root.unmount());
    // A new visit starts in the remembered mode.
    const again = createRoot(container);
    await act(async () => { again.render(h(AuthProvider, null, h(AdminApp, { initialSection: "account" }))); });
    await settle(80);
    assert.equal(container.querySelector("[data-admin-app]").dataset.mode, "dark");
    await act(async () => again.unmount());
    container.remove();
    localStorage.removeItem("aai-admin-theme-v2");
});

test("admin theme: System is the client and lawyer apps' own theme (2026-12-06)", async () => {
    api.__reset();
    localStorage.removeItem("aai-admin-theme-v2");
    api.__respond("adminGetAnalytics", { data: { pending_kyc: 0, total_users: 0, total_cases: 0, total_documents: 0, users_by_role: {}, cases_by_status: {} } });
    api.__respond("listOpenDisputes", { data: { items: [], total: 0, page: 1, page_size: 1, pages: 0 } });
    const { APP } = await import("../src/components/admin/themes.js");
    // The same colours as the client/lawyer theme tokens.
    const { CLIENT_TOKENS_CSS } = await import("../src/components/client/clientTheme.js");
    const block = CLIENT_TOKENS_CSS.split("\n").find(l => l.startsWith("[data-client-theme]{"));
    const tok = n => block.split(`--${n}:`)[1].split(";")[0];
    assert.equal(APP.bg, tok("bg"));
    assert.equal(APP.surface, tok("surface"));
    assert.equal(APP.text, tok("ink"));
    const { AuthProvider } = await import("../src/context/AuthContext.jsx");
    const { default: AdminApp } = await import("../src/components/admin/AdminApp.jsx");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(AuthProvider, null, h(AdminApp, { initialSection: "account" }))); });
    await settle(80);
    const app = () => container.querySelector("[data-admin-app]");
    assert.equal(app().dataset.look, "app", "a first visit opens in the app theme (2026-12-09)");
    await click(container.querySelector("[data-admin-me]"));
    await click(container.querySelector('[data-theme-pref="light"]'));
    assert.equal(app().dataset.look, "light");
    await click(container.querySelector('[data-theme-pref="system"]'));
    assert.equal(app().dataset.look, "app", "System is not the app theme");
    assert.equal(app().dataset.mode, "dark");
    assert.equal(app().style.background.replace(/\s/g, "").toLowerCase(), "rgb(64,62,66)", "the page is not the app's grey");
    assert.equal(container.querySelector("[data-theme-note]").textContent, "The client and lawyer apps’ theme");
    assert.equal(localStorage.getItem("aai-admin-theme-v2"), "system");
    await click(container.querySelector('[data-theme-pref="dark"]'));
    assert.equal(app().dataset.look, "dark", "Dark still shows the app theme");
    await act(async () => root.unmount());
    container.remove();
    localStorage.removeItem("aai-admin-theme-v2");
});

const user = (id, name, role, extra = {}) => ({ _id: id, full_name: name, email: `${id}@x.example`, role, is_active: true, is_closed: false, created_at: ago(5), ...extra });

test("users: tabs by role, a status filter, Columns, and a CSV of the rows shown", async () => {
    api.__reset();
    const byRole = {
        lawyer: [user("l1", "Adv One", "lawyer", { lawyer_profile: { bar_number: "B-1" } }), user("l2", "Adv Blocked", "lawyer", { is_active: false })],
        client: [user("c1", "Client One", "client")],
        admin: [user("a1", "Admin One", "admin")],
    };
    api.__respond("adminListUsers", ({ role, pageSize } = {}) => ({ data: { items: pageSize === 1 ? [] : byRole[role] || [], total: (byRole[role] || []).length } }));
    api.__respond("adminListLawyers", { data: [{ _id: "l1", kyc_state: "verified", is_active: true, specializations: ["civil"] }, { _id: "l2", kyc_state: "not_submitted", is_active: false, specializations: [] }] });
    const { UserManagement } = await import("../src/components/admin/AdminUserManagement.jsx");
    const ui = await mount(h(UserManagement, { T: LIGHT }));
    const names = () => [...ui.container.querySelectorAll("[data-user-row]")].map(r => r.querySelector(".ak-nm b").textContent);
    const tabCount = k => ui.container.querySelector(`[data-user-tab="${k}"] .n`).textContent;
    assert.deepEqual([tabCount("lawyer"), tabCount("client"), tabCount("admin")], ["2", "1", "1"]);
    assert.deepEqual(names(), ["Adv One", "Adv Blocked"]);
    assert.match(ui.container.querySelector("[data-add-user]").textContent, /Add lawyer/);

    const statusSel = [...ui.container.querySelectorAll("[data-admin-filters] select")].find(s => s.getAttribute("aria-label") === "Status");
    await choose(statusSel, "blocked");
    assert.deepEqual(names(), ["Adv Blocked"]);
    await click(ui.container.querySelector("[data-admin-clear]"));
    assert.deepEqual(names(), ["Adv One", "Adv Blocked"]);

    // Columns: hiding Email takes it out of the header.
    await click(ui.container.querySelector("[data-cols-btn]"));
    await click(ui.container.querySelector('[data-cols-menu] input[data-col="email"]'));
    assert.doesNotMatch(ui.container.querySelector(".ak-th").textContent, /Email/);

    // Download: a CSV of the rows on screen.
    let blob = null;
    const realCreate = URL.createObjectURL;
    URL.createObjectURL = b => { blob = b; return "blob:x"; };
    URL.revokeObjectURL = () => {};
    dom.window.HTMLAnchorElement.prototype.click = () => {};
    await click(ui.container.querySelector("[data-download]"));
    URL.createObjectURL = realCreate;
    const text = await blob.text();
    assert.match(text.split("\r\n")[0], /"Name","Email","Role","Bar number","KYC","Status","Joined"/);
    assert.match(text, /"Adv Blocked",.*"Blocked"/);

    await click(ui.container.querySelector('[data-user-tab="client"]'));
    assert.deepEqual(names(), ["Client One"]);
    assert.match(ui.container.querySelector("[data-add-user]").textContent, /Add client/);
    assert.ok(api.__calls("adminListUsers").some(c => c.args[0]?.role === "client" && c.args[0]?.pageSize !== 1));
    await ui.unmount();
});

const kase = (id, status, days) => ({ _id: id, case_number: id, title: `Case ${id}`, status, case_type: "civil", client_name: "C", lawyer_name: null, created_at: ago(days + 1), updated_at: ago(days) });

test("case tracking: 'Not moving' is the server's count of live cases untouched for 30+ days (no drafts); Board groups by status", async () => {
    api.__reset();
    const items = [kase("A", "open", 45), kase("B", "in_progress", 3), kase("C", "closed", 90), kase("D", "draft", 31)];
    // As the server answers (2026-12-05): `stale` = open / in progress / waiting
    // for a lawyer AND no update for 30+ days. A draft (D) is the client's own.
    const LIVE = new Set(["open", "in_progress", "pending_lawyer"]);
    const pick = ({ status, stale } = {}) => items.filter(c => (!status || c.status === status)
        && (!stale || (LIVE.has(c.status) && (Date.now() - new Date(c.updated_at)) >= 30 * 864e5)));
    api.__respond("adminListCases", (args = {}) => ({ data: { items: args.pageSize === 1 ? [] : pick(args), total: pick(args).length } }));
    const { CaseTracking } = await import("../src/components/admin/AdminCaseTracking.jsx");
    const ui = await mount(h(CaseTracking, { T: LIGHT }));
    const ids = () => [...ui.container.querySelectorAll("[data-case-row]")].map(r => r.dataset.caseRow);
    assert.deepEqual(ids(), ["A", "B", "C", "D"]);
    const notMoving = [...ui.container.querySelectorAll(".ak-stat")].find(c => /Not moving/.test(c.textContent));
    assert.match(notMoving.textContent, /Not moving\s*1/);
    await click(notMoving);
    assert.deepEqual(ids(), ["A"], "a closed case, a draft or a recent one counted as not moving");
    assert.equal(api.__calls("adminListCases").at(-1).args[0].stale, true, "the filter is asked of the server, not applied to one page");
    await click(notMoving);
    assert.deepEqual(ids(), ["A", "B", "C", "D"]);

    await click(ui.container.querySelector('[data-view="board"]'));
    const col = s => [...ui.container.querySelectorAll(`[data-board-col="${s}"] button`)].map(b => b.textContent);
    assert.equal(col("open").length, 1);
    assert.match(col("open")[0], /Case A/);
    assert.equal(col("closed").length, 1);
    await ui.unmount();
});

test("kyc: Approved comes from the lawyers' server state; approving moves a row out of Waiting", async () => {
    api.__reset();
    api.__respond("adminListPendingKYC", { data: [{ _id: "w1", full_name: "Adv Waiting", email: "w1@x.example", lawyer_profile: { bar_number: "B-9", kyc_documents: {} } }] });
    api.__respond("adminListLawyers", { data: [{ _id: "v1", full_name: "Adv Verified", email: "v1@x.example", kyc_state: "verified", specializations: [] },
                                                 { _id: "n1", full_name: "Adv Nothing", email: "n1@x.example", kyc_state: "not_submitted", specializations: [] }] });
    api.__respond("adminProcessKYC", { error: null });
    const { KYCVerification } = await import("../src/components/admin/AdminKYCVerification.jsx");
    const ui = await mount(h(KYCVerification, { T: LIGHT }));
    const pill = k => ui.container.querySelector(`[data-pill="${k}"] .n`).textContent;
    const rows = () => [...ui.container.querySelectorAll("[data-kyc-row]")].map(r => r.dataset.kycRow);
    assert.deepEqual([pill("waiting"), pill("approved"), pill("rejected"), pill("all")], ["1", "1", "0", "2"], "a lawyer who sent nothing was counted");
    assert.deepEqual(rows(), ["w1"]);
    await click(ui.container.querySelector('[aria-label="Approve Adv Waiting"]'));
    assert.deepEqual(api.__calls("adminProcessKYC").map(c => c.args.slice(0, 2)), [["w1", true]]);
    assert.deepEqual([pill("waiting"), pill("approved")], ["0", "2"]);
    await click(ui.container.querySelector('[data-pill="approved"]'));
    assert.deepEqual(rows().sort(), ["v1", "w1"]);
    await ui.unmount();
});

test("case tracking opened from the dashboard starts on that filter (2026-12-05)", async () => {
    api.__reset();
    api.__respond("adminListCases", (args = {}) => ({ data: { items: [], total: args.stale ? 3 : 0 } }));
    const { CaseTracking } = await import("../src/components/admin/AdminCaseTracking.jsx");
    const stale = await mount(h(CaseTracking, { T: LIGHT, args: { stale: true } }));
    const listCall = api.__calls("adminListCases").find(c => c.args[0]?.pageSize !== 1);
    assert.equal(listCall.args[0].stale, true, "the list is asked for not-moving cases only");
    await stale.unmount();

    api.__reset();
    api.__respond("adminListCases", { data: { items: [], total: 0 } });
    const waiting = await mount(h(CaseTracking, { T: LIGHT, args: { status: "pending_lawyer" } }));
    const call = api.__calls("adminListCases").find(c => c.args[0]?.pageSize !== 1);
    assert.equal(call.args[0].status, "pending_lawyer");
    await waiting.unmount();
});

test("the admin tables fit a 1280px screen: Users' Reset and Delete, Case tracking's Details (2026-12-05)", async () => {
    const { readFileSync } = await import("node:fs");
    const src = p => readFileSync(new URL(`../src/components/admin/${p}`, import.meta.url), "utf8");
    // Content box at 1280: 1280 - 232 sidebar - 2x35 page padding = 978px.
    const minWidth = (cols) => cols.reduce((s, c) => s + Number((c.match(/(\d+)px/) || [0, 0])[1]), 0) + 12 * (cols.length - 1) + 36;
    const users = src("AdminUserManagement.jsx");
    const W = Object.fromEntries([...users.match(/const WIDTH = \{([^}]*)\}/)[1].matchAll(/(\w+): "([^"]+)"/g)].map(m => [m[1], m[2]]));
    const userCols = ["24px", "26px", users.match(/const grid = \["24px", "26px", "([^"]+)"/)[1], W.email, W.bar, W.kyc, W.status, W.sidebar, "112px"];
    assert.ok(minWidth(userCols) <= 978, `Users row needs ${minWidth(userCols)}px`);
    const cases = src("AdminCaseTracking.jsx").match(/const grid = "([^"]+)";/)[1].split(/ (?![^(]*\))/);
    assert.ok(minWidth(cases) <= 978, `Case row needs ${minWidth(cases)}px`);
});

test("/admin/payments opens the Payments page (2026-12-05)", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync(new URL("../src/app/admin/payments/page.jsx", import.meta.url), "utf8");
    assert.match(page, /initialSection="payments"/);
});

test("a person's name in an admin table wraps to two lines instead of 'Demo Ad…' (2026-12-05)", async () => {
    const { readFileSync } = await import("node:fs");
    const kit = readFileSync(new URL("../src/components/admin/adminKit.jsx", import.meta.url), "utf8");
    const rule = kit.match(/\.ak-nm b\{[^}]*\}/)[0];
    assert.doesNotMatch(rule, /nowrap/);
    assert.match(rule, /-webkit-line-clamp:2/);
});

test("an admin dialog closes on Escape and names itself and its close button (2026-12-05)", async () => {
    const { Modal } = await import("../src/components/admin/AdminComponent.jsx");
    let closed = 0;
    const ui = await mount(h(Modal, { open: true, onClose: () => { closed++; }, title: "Edit user", T: LIGHT }, "body"));
    const dlg = document.querySelector("[data-admin-modal]");
    assert.equal(dlg.getAttribute("role"), "dialog");
    assert.equal(dlg.getAttribute("aria-label"), "Edit user");
    assert.ok(dlg.querySelector('button[aria-label="Close"]'), "the × has a name");
    await act(async () => { document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    assert.equal(closed, 1, "Escape did not close the dialog");
    await ui.unmount();
});

test("a case title in Case tracking wraps to two lines instead of 'Rent arrears — Gulberg fl…' (2026-12-05)", async () => {
    api.__reset();
    api.__respond("adminListCases", { data: { items: [kase("A", "open", 2)], total: 1 } });
    const { CaseTracking } = await import("../src/components/admin/AdminCaseTracking.jsx");
    const ui = await mount(h(CaseTracking, { T: LIGHT }));
    const title = ui.container.querySelector("[data-case-title]");
    assert.ok(title, "no case title");
    assert.notEqual(title.style.whiteSpace, "nowrap");
    assert.equal(title.style.webkitLineClamp || title.style.WebkitLineClamp || title.getAttribute("style").match(/line-clamp:\s*(\d)/)?.[1], "2");
    await ui.unmount();
});

test("sidebar (2026-12-09): numbered like the lawyer's, plain items with no drop-downs", async () => {
    api.__reset();
    localStorage.removeItem("aai-admin-theme-v2");
    api.__respond("adminGetAnalytics", { data: { pending_kyc: 0, total_users: 0, total_cases: 0, total_documents: 0, users_by_role: {}, cases_by_status: {} } });
    api.__respond("listOpenDisputes", { data: { items: [], total: 0, page: 1, page_size: 1, pages: 0 } });
    api.__respond("adminListUsers", { data: { items: [], total: 0 } });
    const { AuthProvider } = await import("../src/context/AuthContext.jsx");
    const { default: AdminApp } = await import("../src/components/admin/AdminApp.jsx");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(AuthProvider, null, h(AdminApp, { initialSection: "account" }))); });
    await settle(80);
    const nums = [...container.querySelectorAll("[data-nav-num]")].map(n => n.textContent);
    assert.deepEqual(nums, ["1.", "2.", "3.", "4.", "5.", "6.", "7.", "8.", "9."]);
    assert.ok(container.querySelector("[data-admin-me] ~ [data-admin-bell]"), "the bell sits beside the profile");
    await click(container.querySelector('[data-nav="users"]'));
    await settle(700);
    // Users shows its Lawyers / Clients / Admins tabs on the page, so the sidebar has no drop-down.
    assert.equal(container.querySelector("[data-nav-sub]"), null);
    assert.equal(container.querySelector('[data-nav="users"]').hasAttribute("aria-expanded"), false);
    assert.equal(container.querySelector('[data-nav="users"]').getAttribute("aria-current"), "page");
    assert.ok(container.querySelector('[data-user-tab="client"]'), "the page lost its tabs");
    await act(async () => root.unmount());
    container.remove();
    localStorage.removeItem("aai-admin-theme-v2");
});
