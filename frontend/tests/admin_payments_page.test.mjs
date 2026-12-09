/* Admin Payments page (2026-12-05, preview v18).
 *
 * Pins: the total and "Platform earned" count only payments paid inside the
 * period; "Not paid" adds up the rest; the status pills, search and Waiting
 * button narrow the list; a receipt is offered only for a paid payment; a
 * plan has no case to open; the drawer says "Asked from" until a payment is
 * paid; changing the period asks the server again.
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
const { Payments } = await import("../src/components/admin/AdminPayments.jsx");
const h = React.createElement;

const settle = (ms = 30) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const click = async el => { assert.ok(el, "control missing"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };
async function type(el, value) {
    const proto = el.tagName === "SELECT" ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    await act(async () => { el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); });
    await settle();
}

const NOW = "2026-12-05T09:40:00Z";
const ago = d => new Date(Date.parse(NOW) - d * 864e5).toISOString();
const pay = (id, status, extra = {}) => ({ id, status, kind: "fee", purpose: "professional_fee", amount: 10000, platform_fee: 500, net_to_payee: 9500,
    payer_name: "Client A", payee_name: "Adv. B", case_id: "K1", case_title: "Rent dispute", case_number: "AAI-1",
    created_at: ago(5), paid_at: status === "paid" ? ago(4) : null, expires_at: ago(-9), ...extra });
const ITEMS = [
    pay("p1", "paid"),
    pay("p2", "paid", { amount: 20000, platform_fee: 1000, net_to_payee: 19000, payer_name: "Client Z", case_title: "Bail application", case_number: "AAI-2" }),
    pay("p3", "waiting", { amount: 5000, purpose: "peshi_fee" }),
    pay("p4", "expired", { amount: 3000 }),
    pay("p5", "paid", { kind: "subscription", purpose: "subscription", amount: 2500, platform_fee: 2500, net_to_payee: 0,
        payer_name: "Adv. B", payee_name: "Attorney.AI", case_id: null, case_title: null, case_number: null }),
];

async function mount(props = {}) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(Payments, props)); });
    await settle(60);
    return { q: s => container.querySelector(s), qa: s => [...container.querySelectorAll(s)],
        unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}

test("totals count what was paid; Not paid adds up the rest", async () => {
    api.__reset();
    api.__respond("adminListPayments", { data: { items: ITEMS, truncated: false, as_of: NOW } });
    const ui = await mount();
    assert.match(ui.q("[data-pay-total]").textContent, /PKR 32,500/);     // 10,000 + 20,000 + 2,500 plan
    assert.equal(ui.q("[data-pay-earn]").textContent, "4,000");          // 500 + 1,000 + 2,500
    // Still payable only (2026-12-09): an expired request is not money owed.
    assert.match(ui.q("[data-pay-out]").textContent, /PKR 5,000/);       // 5,000 waiting (the 3,000 expired is not owed)
    assert.match(ui.q("[data-pay-waiting]").textContent, /Waiting \(1\)/);
    assert.equal(api.__calls("adminListPayments")[0].args[0].days, 365);
    await ui.unmount();
});

test("pills, search and the Waiting button narrow the list", async () => {
    api.__reset();
    api.__respond("adminListPayments", { data: { items: ITEMS, truncated: false, as_of: NOW } });
    const ui = await mount();
    const ids = () => ui.qa("[data-pay-row]").map(r => r.dataset.payRow);
    assert.deepEqual(ids(), ["p1", "p2", "p3", "p4", "p5"]);
    await click(ui.q('[data-pay-pill="paid"]'));
    assert.deepEqual(ids(), ["p1", "p2", "p5"]);
    await click(ui.q('[data-pay-pill="all"]'));
    await type(ui.q("[data-pay-search]"), "bail");
    assert.deepEqual(ids(), ["p2"]);
    await type(ui.q("[data-pay-search]"), "");
    await click(ui.q("[data-pay-waiting]"));
    assert.deepEqual(ids(), ["p3"]);
    await ui.unmount();
});

test("receipts only for paid payments, no case for a plan, and the drawer wording follows the status", async () => {
    api.__reset();
    api.__respond("adminListPayments", { data: { items: ITEMS, truncated: false, as_of: NOW } });
    api.__respond("adminDownloadPaymentReceipt", { ok: true });
    const went = [];
    const ui = await mount({ go: (id, args) => went.push([id, args]) });
    assert.equal(ui.q('[data-pay-receipt="p1"]').disabled, false);
    assert.equal(ui.q('[data-pay-receipt="p3"]').disabled, true);
    assert.equal(ui.q('[data-pay-receipt="p4"]').disabled, true);
    assert.equal(ui.q('[data-pay-case="p5"]').disabled, true, "a lawyer plan has no case");
    await click(ui.q('[data-pay-receipt="p1"]'));
    assert.equal(api.__calls("adminDownloadPaymentReceipt")[0].args[0], "p1");

    await click(ui.q('[data-pay-case="p2"]'));
    assert.deepEqual(went, [["cases", { search: "AAI-2" }]]);

    await click(ui.q('[data-pay-view="p3"]'));
    assert.match(ui.q("[data-pay-drawer]").textContent, /Asked from/);
    assert.doesNotMatch(ui.q("[data-pay-drawer]").textContent, /Paid by/);
    await click(ui.q('[data-pay-view="p1"]'));
    assert.match(ui.q("[data-pay-drawer]").textContent, /Paid by.*Lawyer gets.*PKR 9,500/);
    await ui.unmount();
});

test("changing the period asks the server again", async () => {
    api.__reset();
    api.__respond("adminListPayments", { data: { items: ITEMS, truncated: false, as_of: NOW } });
    const ui = await mount();
    await type(ui.q("[data-period]"), "30");
    await settle(60);
    assert.deepEqual(api.__calls("adminListPayments").map(c => c.args[0].days), [365, 30]);
    await ui.unmount();
});
