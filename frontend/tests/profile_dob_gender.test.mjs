/* Profile date of birth and gender (Module 1, 2026-12-05).
 *
 * The client adds or edits them on Profile → Personal details; they are marked
 * private ("Only you can see this"). The lawyer edits the same two fields on
 * their own Profile form, where they are labelled as not public.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "Element",
                    "Node", "Event", "CustomEvent", "MouseEvent", "KeyboardEvent", "MutationObserver",
                    "getComputedStyle", "localStorage", "sessionStorage", "FileReader"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
if (!dom.window.matchMedia) {
    dom.window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
}
define("matchMedia", dom.window.matchMedia);
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { AuthProvider } = await import("../src/context/AuthContext.jsx");
const { ToastCtx } = await import("../src/components/shared/Toast.jsx");
const { default: ModProfile } = await import("../src/components/client/ModProfile.jsx");
const h = React.createElement;
const settle = (ms = 40) => act(async () => { await new Promise(r => setTimeout(r, ms)); });

async function mount(me) {
    api.__reset();
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "c1", role: "client", full_name: "Ayesha Khan", email: "a@x.pk", ...me }, error: null });
    api.__respond("myDocumentsV2", { data: { items: [] }, error: null });
    api.__respond("updateMe", (body) => ({ data: { _id: "c1", role: "client", ...body }, error: null }));
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(AuthProvider, null, h(ToastCtx.Provider, { value: { show: () => {} } }, h(ModProfile)))); });
    await settle(120);
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
const row = (c, label) => [...c.querySelectorAll(".pc-line")].find(l => l.querySelector(".pc-k")?.textContent === label);
const click = async (el) => { assert.ok(el, "missing control"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };
const setValue = async (el, v, proto) => {
    Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, v);
    await act(async () => { el.dispatchEvent(new Event(proto === HTMLSelectElement ? "change" : "input", { bubbles: true })); });
};

test("saved values are shown, readable, and marked private", async () => {
    const v = await mount({ date_of_birth: "1990-05-17", gender: "female" });
    try {
        const dob = row(v.container, "Date of birth");
        assert.match(dob.textContent, /17 May 1990/);
        assert.match(dob.textContent, /Only you can see this/);
        assert.match(row(v.container, "Gender").textContent, /Female/);
    } finally { await v.unmount(); }
});

test("adding a date of birth sends it as YYYY-MM-DD, and the picker allows no future date", async () => {
    const v = await mount({});
    try {
        const dob = row(v.container, "Date of birth");
        assert.match(dob.textContent, /Not added/);
        await click([...dob.querySelectorAll("button")].find(b => /Add/.test(b.textContent)));
        const input = v.container.querySelector("[data-dob-input]");
        assert.equal(input.type, "date");
        assert.equal(input.max, new Date().toISOString().slice(0, 10));
        const save = [...row(v.container, "Date of birth").querySelectorAll("button")].find(b => b.textContent === "Save");
        assert.equal(save.disabled, true, "Save must wait for a date");
        await setValue(input, "1990-05-17", HTMLInputElement);
        await click([...row(v.container, "Date of birth").querySelectorAll("button")].find(b => b.textContent === "Save"));
        assert.deepEqual(api.__calls("updateMe").at(-1).args[0], { date_of_birth: "1990-05-17" });
        assert.match(row(v.container, "Date of birth").textContent, /17 May 1990/);
    } finally { await v.unmount(); }
});

test("gender is chosen from a fixed list", async () => {
    const v = await mount({});
    try {
        await click([...row(v.container, "Gender").querySelectorAll("button")].find(b => /Add/.test(b.textContent)));
        const sel = v.container.querySelector("[data-gender-select]");
        assert.deepEqual([...sel.options].filter(o => o.value).map(o => o.value), ["female", "male", "other", "prefer_not_to_say"]);
        await setValue(sel, "prefer_not_to_say", HTMLSelectElement);
        await click([...row(v.container, "Gender").querySelectorAll("button")].find(b => b.textContent === "Save"));
        assert.deepEqual(api.__calls("updateMe").at(-1).args[0], { gender: "prefer_not_to_say" });
        assert.match(row(v.container, "Gender").textContent, /Prefer not to say/);
    } finally { await v.unmount(); }
});

test("the lawyer's own profile form edits them too, marked as not public", () => {
    const src = readFileSync(new URL("../src/components/lawyer/ProfilePage.jsx", import.meta.url), "utf8");
    assert.match(src, /id="pf-dob" type="date"/);
    assert.match(src, /id="pf-gender"/);
    assert.match(src, /date_of_birth: form\.date_of_birth \|\| undefined, gender: form\.gender \|\| undefined/);
    assert.equal((src.match(/Private\. Not shown on your public profile\./g) || []).length, 2);
});
