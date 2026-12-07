/* Edit user (2026-12-05 cross-actor review, items 1 and 2).
 *
 * Making someone an admin from "Edit user" asks for the same reason and
 * acknowledgement as creating one, and sends them; a plain rename does not.
 * A refused role change shows the server's reason (what is still open).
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
const { UserManagement } = await import("../src/components/admin/AdminUserManagement.jsx");
const h = React.createElement;

const settle = (ms = 40) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const click = async el => { assert.ok(el, "control missing"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };
async function setValue(el, value) {
    const proto = el.tagName === "SELECT" ? dom.window.HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    await act(async () => { el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); });
    await settle();
}
const user = (id, name, role) => ({ _id: id, full_name: name, email: `${id}@example.com`, role, is_active: true, created_at: "2026-10-05T00:00:00Z" });

async function mountOnClients() {
    api.__reset();
    const byRole = { lawyer: [], client: [user("c1", "Client One", "client")], admin: [user("a1", "Admin One", "admin")] };
    api.__respond("adminListUsers", ({ role, pageSize } = {}) => ({ data: { items: pageSize === 1 ? [] : byRole[role] || [], total: (byRole[role] || []).length } }));
    api.__respond("adminListLawyers", { data: [] });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(UserManagement, { T: LIGHT })); });
    await settle(60);
    await click(container.querySelector('[data-user-tab="client"]'));
    await settle(60);
    const q = s => document.body.querySelector(s);
    const save = () => [...document.body.querySelectorAll("button")].find(b => /Save changes/.test(b.textContent));
    return { container, q, save, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}

test("promoting a client to admin needs a reason and the box ticked, and sends both", async () => {
    const ui = await mountOnClients();
    api.__respond("adminUpdateUser", { data: {} });
    await click(ui.q('[aria-label="Edit Client One"]'));
    assert.equal(ui.q("[data-promote-admin]"), null, "no promotion fields before choosing Admin");
    const roleSel = [...document.body.querySelectorAll("select.ak-sel")].find(s => [...s.options].some(o => o.value === "admin") && s.value === "client");
    await setValue(roleSel, "admin");
    assert.ok(ui.q("[data-promote-admin]"), "promotion fields appear");
    assert.equal(ui.save().disabled, true, "cannot save without a reason");
    await setValue(ui.q("[data-promote-reason]"), "Runs the KYC desk now");
    assert.equal(ui.save().disabled, true, "cannot save without the acknowledgement");
    await click(ui.q("[data-promote-confirm]"));
    assert.equal(ui.save().disabled, false);
    await click(ui.save());
    assert.deepEqual(api.__calls("adminUpdateUser").at(-1).args, ["c1", { full_name: "Client One", role: "admin", reason: "Runs the KYC desk now", confirm_access: true }]);
    await ui.unmount();
});

test("a rename sends no promotion fields, and a refused role change shows why", async () => {
    const ui = await mountOnClients();
    api.__respond("adminUpdateUser", { data: {} });
    await click(ui.q('[aria-label="Edit Client One"]'));
    const nameInput = [...document.body.querySelectorAll("input")].find(i => i.value === "Client One");
    await setValue(nameInput, "Client Renamed");
    await click(ui.save());
    assert.deepEqual(api.__calls("adminUpdateUser").at(-1).args, ["c1", { full_name: "Client Renamed", role: "client" }]);

    api.__respond("adminUpdateUser", { error: { message: "This client's role cannot change while they still have 1 case that has not ended." } });
    await click(ui.q('[aria-label="Edit Client Renamed"]'));
    const roleSel = [...document.body.querySelectorAll("select.ak-sel")].find(s => [...s.options].some(o => o.value === "admin") && s.value === "client");
    await setValue(roleSel, "lawyer");
    assert.ok(ui.q("[data-role-open-work-note]"), "the modal says open work blocks a role change");
    await click(ui.save());
    assert.match(document.body.textContent, /1 case that has not ended/);
    await ui.unmount();
});
