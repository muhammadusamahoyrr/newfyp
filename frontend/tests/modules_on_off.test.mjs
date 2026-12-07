/* Sidebar modules the admin turns off (2026-12-06): they stay in the menu,
 * greyed and locked, cannot be opened, and a direct visit shows "turned off". */
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://localhost/dashboard" });
function define(name, value) { Object.defineProperty(globalThis, name, { value, writable: true, configurable: true }); }
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Element", "Node", "Event",
                    "CustomEvent", "MouseEvent", "KeyboardEvent", "MutationObserver", "getComputedStyle", "localStorage",
                    "sessionStorage", "FileReader", "requestAnimationFrame", "cancelAnimationFrame"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
dom.window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
define("matchMedia", dom.window.matchMedia);
if (!globalThis.ResizeObserver) define("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
if (!globalThis.IntersectionObserver) define("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { AuthProvider } = await import("../src/context/AuthContext.jsx");
const { default: ClientApp } = await import("../src/components/client/ClientApp.jsx");
const { default: LawyerApp } = await import("../src/components/lawyer/App.jsx");
const { ModuleDefaults, UserModules } = await import("../src/components/admin/AdminModules.jsx");
const { LIGHT } = await import("../src/components/admin/themes.js");
const h = React.createElement;
const settle = (ms = 60) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const click = async (el) => { assert.ok(el, "missing control"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };

async function render(el, wait = 250) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(el); });
    await settle(wait);
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
function base(role) {
    api.__reset();
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "u1", role, full_name: "Test User", email: "u@x.pk",
        lawyer_profile: role === "lawyer" ? { bar_number: "LHR-1", specializations: ["civil"] } : undefined }, error: null });
    api.__respond("getNotifications", { data: [], error: null });
    api.__respond("listCases", { data: { items: [], total: 0, pages: 1 }, error: null });
    api.__respond("listEngagements", { data: [], error: null });
    api.__respond("listAppointments", { data: { items: [], total: 0, pages: 1 }, error: null });
}

test("client: a turned-off module stays in the menu, locked and not clickable", async () => {
    base("client");
    api.__respond("getMyModules", { data: { role: "client", modules: { chatbot: false, agreements: true, intake: true } }, error: null });
    const v = await render(h(AuthProvider, null, h(ClientApp, { initialTab: "overview" })));
    try {
        const chat = document.body.querySelector('[data-client-side] [data-module-off="chatbot"]');
        assert.ok(chat, "AI Chat is not shown as turned off");
        assert.equal(chat.getAttribute("aria-disabled"), "true");
        assert.match(chat.getAttribute("title"), /Turned off by the admin/);
        assert.ok(chat.querySelector(".cs-lock"), "no lock mark");
        await click(chat);
        assert.notEqual(document.body.querySelector('[data-client-side] .cs-item.on')?.textContent.includes("AI Chat"), true, "it opened");
        assert.equal(document.body.querySelector('[data-module-off="agreements"]'), null, "an ON module was disabled");
    } finally { await v.unmount(); }
});

test("client: opening a turned-off module directly shows the notice instead", async () => {
    base("client");
    api.__respond("getMyModules", { data: { role: "client", modules: { chatbot: false } }, error: null });
    const v = await render(h(AuthProvider, null, h(ClientApp, { initialTab: "chatbot" })), 400);
    try {
        const off = document.body.querySelector("main [data-module-off], [data-module-off]:not(button)");
        assert.ok(off, "no 'turned off' notice");
        assert.match(off.textContent, /AI Chat is turned off/);
        assert.match(off.textContent, /Contact the admin/);
    } finally { await v.unmount(); }
});

test("lawyer: the same in the lawyer menu, and a direct visit shows the notice", async () => {
    base("lawyer");
    try { localStorage.setItem("lawyer_onboarded", "1"); } catch {}
    api.__respond("getMyModules", { data: { role: "lawyer", modules: { causelist: false, cases: true } }, error: null });
    const v = await render(h(AuthProvider, null, h(LawyerApp, { initialPage: "causelist" })), 300);
    try {
        const item = document.body.querySelector('[data-sidebar] [data-module-off="causelist"]');
        assert.ok(item, "Cause Lists is not shown as turned off");
        assert.equal(item.getAttribute("aria-disabled"), "true");
        assert.ok(item.querySelector(".ln-lock"));
        assert.match(document.body.querySelector("main").textContent, /Cause Lists is turned off/);
        assert.equal(document.body.querySelector('[data-sidebar] [data-module-off="cases"]'), null);
    } finally { await v.unmount(); }
});

test("admin: defaults are two columns of switches, saved per role", async () => {
    api.__reset();
    const view = { client: [{ key: "chatbot", label: "AI Chat", on: true }, { key: "intake", label: "Legal Intake", on: true }],
                   lawyer: [{ key: "causelist", label: "Cause Lists", on: true }] };
    api.__respond("adminGetModuleDefaults", { data: view, error: null });
    api.__respond("adminSetModuleDefault", (role, key, on) => ({ data: { ...view, [role]: view[role].map(m => (m.key === key ? { ...m, on } : m)) }, error: null }));
    const v = await render(h(ModuleDefaults, { T: LIGHT }), 80);
    try {
        assert.ok(v.container.querySelector('[data-module-col="client"]') && v.container.querySelector('[data-module-col="lawyer"]'));
        await click(v.container.querySelector('[data-module-row="lawyer:causelist"] input[role="switch"]'));
        assert.deepEqual(api.__calls("adminSetModuleDefault").at(-1).args, ["lawyer", "causelist", false]);
        assert.match(v.container.querySelector('[data-module-row="lawyer:causelist"]').textContent, /Off/);
    } finally { await v.unmount(); }
});

test("admin: one user's module is Default, On or Off", async () => {
    api.__reset();
    const user = { user_id: "c1", role: "client", modules: [{ key: "chatbot", label: "AI Chat", default: false, override: null, on: false }] };
    api.__respond("adminGetUserModules", { data: user, error: null });
    api.__respond("adminSetUserModule", (id, key, value) => ({ data: { ...user, modules: [{ ...user.modules[0], override: value, on: value ?? false }] }, error: null }));
    const v = await render(h(UserModules, { userId: "c1", T: LIGHT }), 80);
    try {
        const row = v.container.querySelector('[data-user-module="chatbot"]');
        assert.match(row.textContent, /Default \(off\)/);
        assert.equal(row.querySelector('[data-state="default"]').getAttribute("aria-pressed"), "true");
        await click(row.querySelector('[data-state="on"]'));
        assert.deepEqual(api.__calls("adminSetUserModule").at(-1).args, ["c1", "chatbot", true]);
        await click(v.container.querySelector('[data-user-module="chatbot"] [data-state="default"]'));
        assert.deepEqual(api.__calls("adminSetUserModule").at(-1).args, ["c1", "chatbot", null]);
    } finally { await v.unmount(); }
});

test("Agreements turned off is 'nothing waiting', not a failed read (Overview / My Cases)", async () => {
    const { readPendingAgreements } = await import("../src/components/client/todoSources.js");
    api.__reset();
    api.__respond("listAgreements", { data: null, status: 403, error: { code: "module_off", message: "This feature is turned off by the admin." } });
    assert.deepEqual(await readPendingAgreements(), []);
    api.__respond("listAgreements", { data: null, status: 500, error: { code: "server_error", message: "down" } });
    await assert.rejects(readPendingAgreements(), "a real failure must still be a failure");
});
