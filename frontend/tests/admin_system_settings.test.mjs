/* Admin System settings and the announcement banner (Module 9, 2026-12-05). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) { Object.defineProperty(globalThis, name, { value, writable: true, configurable: true }); }
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "Element",
                    "Node", "Event", "CustomEvent", "MouseEvent", "KeyboardEvent", "MutationObserver", "getComputedStyle", "sessionStorage", "localStorage"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { SystemSettings } = await import("../src/components/admin/AdminSystemSettings.jsx");
const { default: AnnouncementBanner } = await import("../src/components/shared/AnnouncementBanner.jsx");
const { LIGHT } = await import("../src/components/admin/themes.js");
const h = React.createElement;
const settle = (ms = 50) => act(async () => { await new Promise(r => setTimeout(r, ms)); });

const BASE = { client_signups_open: true, lawyer_signups_open: true, announcement: "", lawyer_auto_approve: null,
               lawyer_auto_approve_default: true, lawyer_auto_approve_effective: true, free_chat_daily_limit: null };

async function render(el) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(el); });
    await settle(80);
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
// One section at a time since 2026-12-08: a test opens the tab it needs.
const mountSettings = (state = BASE, initialTab = "signups") => {
    api.__reset();
    api.__respond("adminGetSettings", { data: state, error: null });
    api.__respond("adminUpdateSettings", (ch) => ({ data: { ...state, ...ch,
        lawyer_auto_approve_effective: ch.lawyer_auto_approve ?? state.lawyer_auto_approve_default }, error: null }));
    return render(h(SystemSettings, { T: LIGHT, initialTab }));
};
const click = async (el) => { assert.ok(el, "missing control"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };
const type = async (el, v) => {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, v);
    await act(async () => { el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const btn = (c, text) => [...c.querySelectorAll("button")].find(b => b.textContent.trim() === text);

test("each sign-up switch saves its own role", async () => {
    const v = await mountSettings();
    try {
        await click(v.container.querySelector('[data-setting="lawyer_signups_open"]'));
        assert.deepEqual(api.__calls("adminUpdateSettings").at(-1).args[0], { lawyer_signups_open: false });
        assert.match(v.container.querySelector("[data-settings-msg]").textContent, /Lawyer sign-ups are paused/);
        assert.equal(v.container.querySelector('[data-setting="lawyer_signups_open"]').checked, false);
        assert.equal(v.container.querySelector('[data-setting="client_signups_open"]').checked, true);
    } finally { await v.unmount(); }
});

test("auto-approve shows the server default, can be overridden and reset", async () => {
    const v = await mountSettings();
    try {
        assert.match(v.container.querySelector("[data-auto-approve-state]").textContent, /server default \(on\)/);
        assert.equal(v.container.querySelector("[data-auto-approve-reset]"), null);
        await click(v.container.querySelector('[data-setting="lawyer_auto_approve"]'));
        assert.deepEqual(api.__calls("adminUpdateSettings").at(-1).args[0], { lawyer_auto_approve: false });
        assert.match(v.container.querySelector("[data-auto-approve-state]").textContent, /Off: set here/);
        await click(v.container.querySelector("[data-auto-approve-reset]"));
        assert.deepEqual(api.__calls("adminUpdateSettings").at(-1).args[0], { lawyer_auto_approve: null });
    } finally { await v.unmount(); }
});

test("the announcement is published and cleared", async () => {
    const v = await mountSettings(BASE, "announcement");
    try {
        assert.equal(btn(v.container, "Clear announcement").disabled, true, "nothing to save yet");
        await type(v.container.querySelector("[data-announcement]"), "Maintenance at 10 pm");
        await click(btn(v.container, "Publish"));
        assert.deepEqual(api.__calls("adminUpdateSettings").at(-1).args[0], { announcement: "Maintenance at 10 pm" });
        await type(v.container.querySelector("[data-announcement]"), "");
        await click(btn(v.container, "Clear announcement"));
        assert.deepEqual(api.__calls("adminUpdateSettings").at(-1).args[0], { announcement: "" });
    } finally { await v.unmount(); }
});

test("the daily limit takes 1 to 500 or empty for no limit", async () => {
    const v = await mountSettings(BASE, "limit");
    try {
        const input = v.container.querySelector("[data-chat-limit]");
        await type(input, "0");
        assert.ok(v.container.querySelector("[data-limit-error]"));
        assert.equal(btn(v.container, "Save").disabled, true);
        await type(input, "2.5");
        assert.equal(btn(v.container, "Save").disabled, true);
        await type(input, "20");
        assert.equal(v.container.querySelector("[data-limit-error]"), null);
        await click(btn(v.container, "Save"));
        assert.deepEqual(api.__calls("adminUpdateSettings").at(-1).args[0], { free_chat_daily_limit: 20 });
        await type(v.container.querySelector("[data-chat-limit]"), "");
        await click(btn(v.container, "Save"));
        assert.deepEqual(api.__calls("adminUpdateSettings").at(-1).args[0], { free_chat_daily_limit: null });
    } finally { await v.unmount(); }
});

test("the settings are in tabs: one section at a time, switched from the top", async () => {
    const v = await mountSettings();
    try {
        const tabs = [...v.container.querySelectorAll("[data-settings-tab]")].map(b => b.textContent.trim());
        assert.deepEqual(tabs, ["Sign-ups", "Announcement", "AI chat limit", "Modules", "Templates"]);
        assert.ok(v.container.querySelector('[data-setting="client_signups_open"]'));
        assert.equal(v.container.querySelector("[data-announcement]"), null, "only the open tab is shown");
        await click(v.container.querySelector('[data-settings-tab="announcement"]'));
        assert.ok(v.container.querySelector("[data-announcement]"));
        assert.equal(v.container.querySelector('[data-setting="client_signups_open"]'), null);
        assert.equal(v.container.querySelector('[data-settings-tab="announcement"]').getAttribute("aria-selected"), "true");
    } finally { await v.unmount(); }
});

test("a failed load is said, not shown as default settings", async () => {
    api.__reset();
    api.__respond("adminGetSettings", { data: null, error: { message: "down" } });
    const v = await render(h(SystemSettings, { T: LIGHT }));
    try {
        assert.equal(v.container.querySelectorAll('[role="switch"]').length, 0);
        assert.match(v.container.textContent, /down/);
    } finally { await v.unmount(); }
});

test("the banner shows the announcement as text and can be hidden for the session", async () => {
    sessionStorage.clear();
    api.__reset();
    api.__respond("getPublicSettings", { data: { announcement: "<b>Down</b> at 10 pm", client_signups_open: true, lawyer_signups_open: true }, error: null });
    const v = await render(h(AnnouncementBanner));
    try {
        const b = v.container.querySelector("[data-announcement-banner]");
        assert.match(b.textContent, /<b>Down<\/b> at 10 pm/, "markup is shown as text, not parsed");
        assert.equal(b.querySelector("b"), null);
        await click(v.container.querySelector("[data-announcement-close]"));
        assert.equal(v.container.querySelector("[data-announcement-banner]"), null);
        assert.equal(sessionStorage.getItem("aai-announcement-dismissed"), "<b>Down</b> at 10 pm");
    } finally { await v.unmount(); }
});

test("no announcement, no banner", async () => {
    sessionStorage.clear();
    api.__reset();
    api.__respond("getPublicSettings", { data: { announcement: "" }, error: null });
    const v = await render(h(AnnouncementBanner));
    try { assert.equal(v.container.querySelector("[data-announcement-banner]"), null); } finally { await v.unmount(); }
});

test("the admin nav, the route and both apps carry it", () => {
    const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
    assert.match(read("components/admin/AdminApp.jsx"), /\{ id: 'system', label: 'System settings'/);
    assert.match(read("components/admin/AdminApp.jsx"), /system: {4}SystemSettings,/);
    assert.match(read("app/admin/system-settings/page.jsx"), /initialSection="system"/);
    assert.match(read("components/lawyer/App.jsx"), /<AnnouncementBanner \/>/);
    assert.match(read("components/client/Dashboard.jsx"), /<AnnouncementBanner \/>/);
});

test("a refused chat question (e.g. the daily limit) shows no 'could not be saved' warning", () => {
    const src = readFileSync(new URL("../src/components/client/ModChatbot.jsx", import.meta.url), "utf8");
    assert.match(src, /historySaved: msg\.history_saved !== false \|\| msg\.convergence_status === "rejected",/);
});
