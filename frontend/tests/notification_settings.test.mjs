/* Notification preferences and personal reminders (Module 7, 2026-12-05). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) { Object.defineProperty(globalThis, name, { value, writable: true, configurable: true }); }
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "Element",
                    "Node", "Event", "CustomEvent", "MouseEvent", "KeyboardEvent", "MutationObserver", "getComputedStyle"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { default: NotificationSettings } = await import("../src/components/shared/NotificationSettings.jsx");
const { pktToday } = await import("../src/lib/bookingTime.js");
const h = React.createElement;
const settle = (ms = 40) => act(async () => { await new Promise(r => setTimeout(r, ms)); });

const CATS = [{ id: "appointment", label: "Appointments", on: true }, { id: "payment", label: "Payments and subscription", on: false }];
const FUTURE = new Date(Date.now() + 3 * 864e5).toISOString();

async function mount({ cases = [], prefs = { data: { categories: CATS }, error: null }, items = [] } = {}) {
    api.__reset();
    api.__respond("getNotificationPrefs", prefs);
    api.__respond("setNotificationPrefs", (muted) => ({ data: { categories: CATS.map(c => ({ ...c, on: !muted.includes(c.id) })) }, error: null }));
    api.__respond("listReminders", { data: { items }, error: null });
    api.__respond("createReminder", (b) => ({ data: { id: "r9", status: "pending", ...b }, error: null }));
    api.__respond("cancelReminder", { data: { success: true }, error: null });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(NotificationSettings, { cases, classes: { card: "x-card", btnGo: "x-go" } })); });
    await settle(80);
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
const click = async (el) => { assert.ok(el, "missing control"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };
const type = async (el, v) => {
    const proto = el.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, v);
    await act(async () => { el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); });
};

test("each category is a switch; turning one off saves the full muted list", async () => {
    const v = await mount();
    try {
        const sw = [...v.container.querySelectorAll('input[role="switch"]')];
        assert.deepEqual(sw.map(s => [s.getAttribute("aria-label"), s.checked]), [["Appointments", true], ["Payments and subscription", false]]);
        await click(v.container.querySelector('[data-pref="appointment"] input'));
        assert.deepEqual(api.__calls("setNotificationPrefs").at(-1).args[0], ["appointment", "payment"]);
        assert.equal(v.container.querySelector('[data-pref="appointment"] input').checked, false);
        assert.match(v.container.textContent, /Account and safety notices are always sent/);
    } finally { await v.unmount(); }
});

test("a failed preference read says so and can be retried", async () => {
    const v = await mount({ prefs: { data: null, error: { message: "down" } } });
    try {
        assert.ok(v.container.querySelector("[data-prefs-error]"));
        assert.equal(v.container.querySelectorAll('input[role="switch"]').length, 0, "no switches shown as if all were on");
    } finally { await v.unmount(); }
});

test("a reminder needs a title and a future time; a valid one is sent in UTC with its case", async () => {
    const v = await mount({ cases: [{ _id: "C1", title: "Rent arrears" }] });
    try {
        await click(v.container.querySelector("[data-rem-add]"));
        assert.match(v.container.querySelector("[data-rem-error]").textContent, /title/);
        await type(v.container.querySelector("[data-rem-title]"), "Call the lawyer");
        await type(v.container.querySelector("[data-rem-date]"), "2020-01-01");
        await click(v.container.querySelector("[data-rem-add]"));
        assert.match(v.container.querySelector("[data-rem-error]").textContent, /future/);
        assert.equal(api.__calls("createReminder").length, 0);
        assert.equal(v.container.querySelector("[data-rem-date]").min, pktToday());

        const day = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
        await type(v.container.querySelector("[data-rem-date]"), day);
        await type(v.container.querySelector("[data-rem-time]"), "10:30");
        await type(v.container.querySelector("[data-rem-case]"), "C1");
        await click(v.container.querySelector("[data-rem-add]"));
        const body = api.__calls("createReminder").at(-1).args[0];
        assert.equal(body.title, "Call the lawyer");
        assert.equal(body.case_id, "C1");
        assert.equal(body.remind_at, new Date(`${day}T10:30:00+05:00`).toISOString(), "10:30 PKT, sent as UTC");
        assert.equal(v.container.querySelector("[data-rem-title]").value, "", "the form clears after adding");
    } finally { await v.unmount(); }
});

test("upcoming reminders are listed with their case and can be cancelled", async () => {
    const v = await mount({ cases: [{ _id: "C1", title: "Rent arrears" }],
        items: [{ id: "r1", title: "Bring documents", note: "CNIC copy", remind_at: FUTURE, case_id: "C1", status: "pending" },
                { id: "r0", title: "Old one", remind_at: "2026-01-01T05:00:00Z", status: "sent" }] });
    try {
        const row = v.container.querySelector('[data-reminder="r1"]');
        assert.match(row.textContent, /Bring documents/);
        assert.match(row.textContent, /Rent arrears · CNIC copy/);
        assert.ok(v.container.querySelector('[data-reminder-sent="r0"]'), "a sent reminder is shown as recent");
        await click(v.container.querySelector('[data-rem-cancel="r1"]'));
        assert.deepEqual(api.__calls("cancelReminder").at(-1).args, ["r1"]);
    } finally { await v.unmount(); }
});

test("the client gets a Notifications tab and the lawyer a Notifications section", () => {
    const client = readFileSync(new URL("../src/components/client/ModProfile.jsx", import.meta.url), "utf8");
    assert.match(client, /\["notifications", "Notifications"\]/);
    assert.match(client, /<NotificationSettings cases=\{cases\}/);
    const lawyer = readFileSync(new URL("../src/components/lawyer/SettingsPage.jsx", import.meta.url), "utf8");
    assert.match(lawyer, /\{ id: "notifications", label: "Notifications"/);
    assert.match(lawyer, /devices, notifications, appearance/);
});
