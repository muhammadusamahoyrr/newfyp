/* Support decisions and their appointments, as the admin sees them
 * (2026-12-05 cross-actor review, items 3-5).
 *
 * The toast after a deactivation, a deletion or an ended case says how many
 * upcoming appointments were cancelled (and says nothing when there were
 * none); an admin-made lawyer who has not signed in yet is marked.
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

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { LIGHT } = await import("../src/components/admin/themes.js");
const h = React.createElement;

const settle = (ms = 40) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const click = async el => { assert.ok(el, "control missing"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };
async function setValue(el, value) {
    const proto = el.tagName === "TEXTAREA" ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    await act(async () => { el.dispatchEvent(new Event("input", { bubbles: true })); });
    await settle();
}
async function mount(el) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(el); });
    await settle(60);
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
const lawyer = (id, name, extra = {}) => ({ _id: id, full_name: name, email: `${id}@example.com`, role: "lawyer", is_active: true,
    created_at: "2026-10-05T00:00:00Z", lawyer_profile: { bar_number: "B-1", kyc_verified: true }, ...extra });

async function mountUsers(rows) {
    api.__reset();
    api.__respond("adminListUsers", ({ role, pageSize } = {}) => ({ data: { items: pageSize === 1 ? [] : role === "lawyer" ? rows : [], total: role === "lawyer" ? rows.length : 0 } }));
    api.__respond("adminListLawyers", { data: rows.map(r => ({ _id: r._id, kyc_state: "verified", specializations: [] })) });
    const { UserManagement } = await import("../src/components/admin/AdminUserManagement.jsx");
    return mount(h(UserManagement, { T: LIGHT }));
}

test("a deactivation that cancelled appointments says so; one that cancelled none does not", async () => {
    const ui = await mountUsers([lawyer("l1", "Adv One"), lawyer("l2", "Adv Two")]);
    const toggle = id => ui.container.querySelector(`[data-user-row="${id}"] .ak-tog, [data-user-row="${id}"] [role="switch"]`)
        || [...ui.container.querySelectorAll("[data-user-row]")].find(r => r.textContent.includes(id === "l1" ? "Adv One" : "Adv Two")).querySelector("button[role='switch'], .ak-tog");
    api.__respond("adminUpdateUser", { data: { cancelled_appointments: 2 } });
    await click(toggle("l1"));
    assert.match(document.body.textContent, /Adv One account deactivated · 2 upcoming appointments cancelled and the other side told/);
    api.__respond("adminUpdateUser", { data: { cancelled_appointments: 0 } });
    await click(toggle("l2"));
    assert.match(document.body.textContent, /Adv Two account deactivated/);
    assert.doesNotMatch(document.body.textContent, /Adv Two account deactivated ·/);
    await ui.unmount();
});

test("an admin-made lawyer who has not signed in is marked, others are not", async () => {
    const ui = await mountUsers([lawyer("l1", "Adv Invited", { activation_pending: true }), lawyer("l2", "Adv Active")]);
    const marks = [...ui.container.querySelectorAll("[data-not-activated]")];
    assert.equal(marks.length, 1);
    assert.match(marks[0].closest("[data-user-row]").textContent, /Adv Invited/);
    await ui.unmount();
});

test("ending a case reports the appointments it cancelled", async () => {
    api.__reset();
    const kase = { _id: "k1", case_number: "AAI-9", title: "Rent dispute", status: "pending_lawyer", case_type: "civil",
        client_name: "C", lawyer_name: null, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-02T00:00:00Z" };
    api.__respond("adminListCases", { data: { items: [kase], total: 1, page: 1, page_size: 10, pages: 1 } });
    api.__respond("adminEndCase", { data: { success: true, message: "Case dismissed · 1 upcoming appointment cancelled and the other side told" } });
    const { CaseTracking } = await import("../src/components/admin/AdminCaseTracking.jsx");
    const ui = await mount(h(CaseTracking, { T: LIGHT }));
    await click(ui.container.querySelector("[data-case-row] button") || ui.container.querySelector("[data-case-row]"));
    const dismiss = [...document.body.querySelectorAll("button")].find(b => /Dismiss case/.test(b.textContent));
    await click(dismiss);
    await setValue(document.body.querySelector("textarea"), "Duplicate of another case");
    const confirm = [...document.body.querySelectorAll("button")].filter(b => /dismiss/i.test(b.textContent) && !b.disabled).at(-1);
    await click(confirm);
    assert.equal(api.__calls("adminEndCase").length, 1);
    assert.match(document.body.textContent, /dismissed\. Both parties were notified\. · 1 upcoming appointment cancelled and the other side told/);
    await ui.unmount();
});
