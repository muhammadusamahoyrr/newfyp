/* Users table: the Sidebar column (2026-12-06).
 *
 * Each client or lawyer row has a Sidebar button ("All on" / "2 off") that
 * opens a panel right there with one switch per module for that person, saved
 * at once. Setting a module back to the role's default clears the override.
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
const mods = (over = {}) => {
    const base = [["appointments", "Appointments", true], ["cases", "Cases", true], ["vault", "Vault", true]];
    const list = base.map(([key, label, def]) => {
        const o = key in over ? over[key] : null;
        return { key, label, default: def, override: o, on: o === null ? def : o };
    });
    return { user_id: "l1", role: "lawyer", modules: list };
};

test("Users: the Sidebar column turns one person's modules on or off right in the row", async () => {
    api.__reset();
    const lawyers = [
        { _id: "l1", full_name: "Adv One", email: "l1@x.example", role: "lawyer", is_active: true, is_closed: false, created_at: new Date(Date.now() - 5 * DAY).toISOString(), modules_off: [], lawyer_profile: { bar_number: "B-1" } },
        { _id: "l2", full_name: "Adv Two", email: "l2@x.example", role: "lawyer", is_active: true, is_closed: false, created_at: new Date().toISOString(), modules_off: ["vault", "cases"] },
    ];
    api.__respond("adminListUsers", ({ role, pageSize } = {}) => ({ data: { items: pageSize === 1 ? [] : role === "lawyer" ? lawyers : [], total: role === "lawyer" ? 2 : 0 } }));
    api.__respond("adminListLawyers", { data: [] });
    let state = {};
    api.__respond("adminGetUserModules", () => ({ data: mods(state) }));
    api.__respond("adminSetUserModule", (id, key, value) => {
        if (value === null) delete state[key]; else state[key] = value;
        return { data: mods(state) };
    });
    const { UserManagement } = await import("../src/components/admin/AdminUserManagement.jsx");
    const ui = await mount(h("div", { "data-admin-app": "" }, h(UserManagement, { T: LIGHT })));
    const row = id => ui.container.querySelector(`[data-user-row="${id}"]`);
    // The column, and the date that moved under the name.
    assert.ok([...ui.container.querySelectorAll(".ak-th span")].some(s => s.textContent === "Sidebar"), "no Sidebar column");
    assert.match(row("l1").querySelector("[data-joined]").textContent, /^Joined /);
    assert.equal(row("l1").querySelector("[data-sidebar-btn]").textContent, "All on");
    assert.equal(row("l2").querySelector("[data-sidebar-btn]").textContent, "2 off");
    assert.equal(row("l2").querySelector("[data-sidebar-btn]").dataset.off, "some");

    await click(row("l1").querySelector("[data-sidebar-btn]"));
    const panel = () => document.querySelector('[data-sidebar-panel="l1"]');
    assert.ok(panel(), "the panel did not open");
    assert.ok(panel().closest("[data-admin-app]"), "the panel left the admin theme");
    const sw = key => panel().querySelector(`[data-sidebar-module="${key}"] input[role="switch"]`);
    assert.equal(sw("vault").checked, true);
    await act(async () => { sw("vault").click(); }); await settle();
    assert.deepEqual(api.__calls("adminSetUserModule").at(-1).args, ["l1", "vault", false]);
    assert.equal(sw("vault").checked, false);
    assert.equal(row("l1").querySelector("[data-sidebar-btn]").textContent, "1 off", "the row did not update");
    assert.ok(panel().querySelector("[data-sidebar-reset]"), "no way back to the role's settings");
    // Back on = the role default again, so the override is cleared, not set to true.
    await act(async () => { sw("vault").click(); }); await settle();
    assert.deepEqual(api.__calls("adminSetUserModule").at(-1).args, ["l1", "vault", null]);
    assert.equal(row("l1").querySelector("[data-sidebar-btn]").textContent, "All on");
    // Escape closes it.
    await act(async () => { document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape" })); }); await settle();
    assert.equal(panel(), null);
    await ui.unmount();
});

test("Users: admins have no Sidebar column; a closed account shows a dash", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/components/admin/AdminUserManagement.jsx", import.meta.url), "utf8");
    const admin = src.split("admin: [[")[1].split("\n")[0];
    assert.doesNotMatch(admin, /sidebar/);
    const { SidebarCell } = await import("../src/components/admin/AdminModules.jsx");
    const ui = await mount(h(SidebarCell, { user: { _id: "x", full_name: "Gone", is_closed: true, modules_off: [] } }));
    assert.equal(ui.container.querySelector(".ak-faint")?.textContent, "—");
    assert.equal(ui.container.querySelector("[data-sidebar-btn]"), null);
    await ui.unmount();
});

test("Users: the Sidebar panel closes when the page scrolls; closing Edit re-reads the rows", async () => {
    api.__reset();
    const lawyers = [{ _id: "l1", full_name: "Adv One", email: "l1@x.example", role: "lawyer", is_active: true, is_closed: false, created_at: new Date().toISOString(), modules_off: [] }];
    api.__respond("adminListUsers", ({ role, pageSize } = {}) => ({ data: { items: pageSize === 1 ? [] : role === "lawyer" ? lawyers : [], total: role === "lawyer" ? 1 : 0 } }));
    api.__respond("adminListLawyers", { data: [] });
    api.__respond("adminGetUserModules", { data: mods({}) });
    const { UserManagement } = await import("../src/components/admin/AdminUserManagement.jsx");
    const ui = await mount(h("div", { "data-admin-app": "" }, h(UserManagement, { T: LIGHT })));
    const btn = () => ui.container.querySelector('[data-user-row="l1"] [data-sidebar-btn]');
    await click(btn());
    assert.ok(document.querySelector('[data-sidebar-panel="l1"]'));
    // Scrolling inside the panel keeps it; scrolling the page closes it.
    await act(async () => { document.querySelector('[data-sidebar-panel="l1"]').dispatchEvent(new Event("scroll")); }); await settle();
    assert.ok(document.querySelector('[data-sidebar-panel="l1"]'), "scrolling the panel itself closed it");
    await act(async () => { document.dispatchEvent(new Event("scroll")); }); await settle();
    assert.equal(document.querySelector('[data-sidebar-panel="l1"]'), null, "the panel floats away when the page scrolls");
    // Edit dialog: closing it without touching modules reads nothing; after a
    // module change there, closing it re-reads the rows.
    api.__respond("adminSetUserModule", { data: mods({ vault: false }) });
    const reads = () => api.__calls("adminListUsers").filter(c => (c.args[0] || {}).pageSize === 10).length;
    const cancel = () => click([...document.querySelectorAll("[data-admin-modal] button")].find(b => b.textContent.trim() === "Cancel"));
    const edit = () => click(ui.container.querySelector('[data-user-row="l1"] [aria-label="Edit Adv One"]'));
    let before = reads();
    await edit(); await cancel();
    assert.equal(reads(), before, "closing Edit with no module change re-read the list");
    await edit();
    await click(document.querySelector('[data-user-module="vault"] [data-state="off"]'));
    before = reads();
    await cancel();
    assert.ok(reads() > before, "the rows were not re-read after a module change in Edit");
    await ui.unmount();
});

test("admin dashboard: KYC and 'active' lines take the theme's colours in dark themes", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/components/admin/AdminDashboard.jsx", import.meta.url), "utf8");
    // 2026-12-09: the dashboard is styled from the shared --ak-* theme vars only.
    assert.match(src, /color: pendingKYC \? "var\(--ak-gold\)" : "var\(--ak-brand\)"/);
    assert.match(src, /\.db-kpi \.s b\{color:var\(--ak-brand\)/);
    assert.doesNotMatch(src, /color: pendingKYC \? "#/, "the KYC line is hard-coded again");
});
