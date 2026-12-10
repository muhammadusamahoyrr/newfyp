/* The lawyer's view for the client after a consultation (2026-12-10).
 * Optional in the Complete dialog; a choice needs a reason; the client sees it. */
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event",
                    "CustomEvent", "MouseEvent", "MutationObserver", "getComputedStyle", "localStorage",
                    "requestAnimationFrame", "cancelAnimationFrame", "sessionStorage"]) {
    define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);

const liveTimers = new Set();
const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
define("setInterval", (...a) => { const id = realSetInterval(...a); liveTimers.add(id); return id; });
define("clearInterval", id => { liveTimers.delete(id); return realClearInterval(id); });
define("setTimeout", (...a) => { const id = realSetTimeout(...a); liveTimers.add(id); return id; });
define("clearTimeout", id => { liveTimers.delete(id); return realClearTimeout(id); });

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { createElement: h } = React;

function appointment(over = {}) {
    const when = new Date(Date.now() + 48 * 36e5);
    return {
        id: "apt-1", scheduled_at: when.toISOString(), end_at: new Date(when.getTime() + 36e5).toISOString(),
        duration_minutes: 60, client_name: "Ayesha Bibi", mode: "video", notes: "Rent notice",
        status: "pending", case_id: null, schedule_version: 2, ...over,
    };
}

async function mount(items) {
    api.__respond("listAppointments", { data: { items } });
    const { AppointmentsPage } = await import("../src/components/lawyer/AppointmentsPage.jsx");
    const { NotifCtx } = await import("../src/components/lawyer/theme.js");
    const container = dom.window.document.createElement("div");
    dom.window.document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
        root.render(h(NotifCtx.Provider, { value: { addNotif: () => {} } }, h(AppointmentsPage)));
    });
    await act(async () => { await new Promise(r => realSetTimeout(r, 30)); });
    const button = (label, scope = container) => [...scope.querySelectorAll("button")]
        .find(b => b.textContent.trim() === label);
    return {
        container, button,
        dialog: () => container.querySelector('[role="dialog"]'),
        press: async (el) => {
            assert.ok(el, "control missing");
            await act(async () => { el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true })); });
            await act(async () => { await new Promise(r => realSetTimeout(r, 30)); });
        },
        type: async (el, value) => {
            const proto = el.tagName === "TEXTAREA" ? dom.window.HTMLTextAreaElement : dom.window.HTMLInputElement;
            const setter = Object.getOwnPropertyDescriptor(proto.prototype, "value").set;
            await act(async () => { setter.call(el, value); el.dispatchEvent(new dom.window.Event("input", { bubbles: true })); });
        },
        unmount: async () => { await act(async () => root.unmount()); },
    };
}

test.beforeEach(() => {
    api.__reset();
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "l1", role: "lawyer" } });
});

test.after(() => {
    for (const id of liveTimers) { realClearInterval(id); realClearTimeout(id); }
    dom.window.close();
});

import { readFileSync } from "node:fs";

function ended() {
    const past = new Date(Date.now() - 3 * 36e5);
    return appointment({ status: "confirmed", scheduled_at: past.toISOString(),
                         end_at: new Date(past.getTime() + 36e5).toISOString() });
}

test("Complete sends the view with its reason, beside the private notes", async () => {
    api.__respond("completeAppointment", { data: { success: true }, error: null, status: 200 });
    const ui = await mount([ended()]);
    await ui.press(ui.button("Record outcome"));
    assert.match(ui.dialog().textContent, /Your view for the client/);
    await ui.type(ui.dialog().querySelector("#ld-notes"), "Private note.");
    await ui.press(ui.dialog().querySelector('[data-view-choice="gather_papers"]'));
    await ui.type(ui.dialog().querySelector("#ld-view-reason"), "  Bring the bank slip first.  ");
    await ui.press(ui.container.querySelector("[data-close-confirm]"));
    assert.deepEqual(api.__calls("completeAppointment")[0].args, ["apt-1", {
        lawyer_notes: "Private note.", lawyer_view: { choice: "gather_papers", reason: "Bring the bank slip first." } }]);
    await ui.unmount();
});

test("a view without a reason is stopped in the dialog; no view sends nothing extra", async () => {
    api.__respond("completeAppointment", { data: { success: true }, error: null, status: 200 });
    const ui = await mount([ended()]);
    await ui.press(ui.button("Record outcome"));
    await ui.press(ui.dialog().querySelector('[data-view-choice="proceed"]'));
    await ui.press(ui.container.querySelector("[data-close-confirm]"));
    assert.equal(api.__calls("completeAppointment").length, 0, "sent without a reason");
    assert.match(ui.dialog().querySelector("[data-outcome-refused]").textContent, /short reason/);
    // Pressing the same choice again clears it; then Complete sends no view.
    await ui.press(ui.dialog().querySelector('[data-view-choice="proceed"]'));
    await ui.press(ui.container.querySelector("[data-close-confirm]"));
    assert.deepEqual(api.__calls("completeAppointment")[0].args, ["apt-1", undefined]);
    await ui.unmount();
});

test("the client's completed consultation shows the view before Hire", () => {
    const src = readFileSync(new URL("../src/components/client/ModTracking.jsx", import.meta.url), "utf8");
    assert.match(src, /function LawyerViewNote/);
    assert.ok((src.match(/<LawyerViewNote /g) || []).length >= 2, "shown in the hub and in the detail");
    assert.match(src, /You decide what to do next/);
});
