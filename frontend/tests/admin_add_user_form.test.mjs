/* Admin "Add a user" form (2026-12-05, preview v14).
 *
 * Pins: the form is for the Users tab the admin is on (no role picker); a lawyer cannot be added without a
 * bar number and a practice area, an admin without a reason and the "I
 * understand" box; each role sends only its own fields; a server refusal is
 * shown in the form instead of closing it.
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
const { AddUserForm } = await import("../src/components/admin/AdminAddUser.jsx");
const h = React.createElement;

const settle = (ms = 30) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
async function mount(props) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(AddUserForm, { open: true, onClose() {}, ...props })); });
    await settle();
    return { q: s => container.querySelector(s), unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
const click = async el => { assert.ok(el, "control missing"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };
async function type(el, value) {
    assert.ok(el, "field missing");
    const proto = el.tagName === "TEXTAREA" ? dom.window.HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    await act(async () => { el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); });
    await settle();
}
const lastBody = () => api.__calls("adminCreateUser").at(-1)?.args[0];

test("a lawyer needs a bar number and a practice area, and the lawyer's fields are sent", async () => {
    api.__reset();
    api.__respond("adminCreateUser", { data: { _id: "n1", setup_link_sent: true } });
    let created = null;
    const ui = await mount({ initialRole: "lawyer", onCreated: (d, name) => { created = [d, name]; } });
    const submit = () => ui.q("[data-add-submit]");
    assert.equal(ui.q("[data-add-form]").dataset.addRole, "lawyer");
    assert.equal(ui.q("[data-role-card]"), null, "no role picker: the tab decides");
    assert.match(submit().textContent, /Add lawyer/);

    await type(ui.q('[data-f="name"]'), "Adv. Sara Malik");
    await type(ui.q('[data-f="email"]'), "sara@example.com");
    await click(ui.q('[data-area="family"]'));
    assert.equal(submit().disabled, true, "no bar number yet");
    await type(ui.q('[data-f="bar"]'), "PB");
    assert.equal(submit().disabled, true, "a bar number under 4 characters");
    await click(ui.q('[data-area="family"]'));
    await type(ui.q('[data-f="bar"]'), "PBC/12345/2019");
    assert.equal(submit().disabled, true, "no practice area yet");
    await click(ui.q('[data-area="family"]'));
    await click(ui.q('[data-area="civil"]'));
    assert.equal(submit().disabled, false);

    await type(ui.q('[data-f="phone"]'), "0300 1234567");
    await type(ui.q('[data-f="province"]'), "punjab");
    await type(ui.q('[data-f="exp"]'), "6");
    await type(ui.q('[data-f="city"]'), "Lahore");
    await type(ui.q('[data-f="fee"]'), "5,000");
    await click(submit());
    assert.deepEqual(lastBody(), {
        full_name: "Adv. Sara Malik", email: "sara@example.com", role: "lawyer",
        phone: "+923001234567", province: "punjab", bar_number: "PBC/12345/2019",
        specializations: ["family", "civil"], experience_years: 6, hourly_rate: 5000, city: "Lahore",
    });
    assert.equal(created?.[1], "Adv. Sara Malik");
    await ui.unmount();
});

test("an admin needs a reason and the acknowledgement, and gets no client or lawyer fields", async () => {
    api.__reset();
    api.__respond("adminCreateUser", { data: { _id: "n2", setup_link_sent: true } });
    const ui = await mount({ initialRole: "admin", adminCount: 2 });
    assert.match(ui.q("[data-add-submit]").textContent, /Add admin/);
    assert.equal(ui.q('[data-f="phone"]'), null, "an admin has no phone/province here");
    assert.match(ui.q("[data-admin-count]").textContent, /2 people have admin access now\. This makes 3/);

    await type(ui.q('[data-f="name"]'), "New Admin");
    await type(ui.q('[data-f="email"]'), "ops@example.com");
    await type(ui.q('[data-f="reason"]'), "short");
    await click(ui.q('[data-f="confirm"]'));
    assert.equal(ui.q("[data-add-submit]").disabled, true, "a reason under 10 letters is not enough");
    await type(ui.q('[data-f="reason"]'), "Will review KYC requests");
    assert.equal(ui.q("[data-add-submit]").disabled, false);
    await click(ui.q('[data-f="confirm"]'));
    assert.equal(ui.q("[data-add-submit]").disabled, true, "the box must stay ticked");
    await click(ui.q('[data-f="confirm"]'));
    await click(ui.q("[data-add-submit]"));
    assert.deepEqual(lastBody(), { full_name: "New Admin", email: "ops@example.com", role: "admin", reason: "Will review KYC requests", confirm_access: true });
    await ui.unmount();
});

test("a client sends how they reached us, and a refusal stays in the form", async () => {
    api.__reset();
    api.__respond("adminCreateUser", { error: { message: "Email already registered" } });
    let created = false;
    const ui = await mount({ initialRole: "client", onCreated: () => { created = true; } });
    assert.equal(ui.q('[data-f="bar"]'), null);
    await type(ui.q('[data-f="name"]'), "Bilal Ahmed");
    await type(ui.q('[data-f="email"]'), "bilal@example.com");
    await click(ui.q('[data-source="phone"]'));
    await type(ui.q('[data-f="note"]'), "Called the office");
    await click(ui.q("[data-add-submit]"));
    assert.deepEqual(lastBody(), { full_name: "Bilal Ahmed", email: "bilal@example.com", role: "client", source: "phone", note: "Called the office" });
    assert.equal(created, false);
    assert.match(ui.q("[data-add-msg]").textContent, /Email already registered/);
    assert.ok(ui.q("[data-add-form]"), "the form stays open");
    await ui.unmount();
});
