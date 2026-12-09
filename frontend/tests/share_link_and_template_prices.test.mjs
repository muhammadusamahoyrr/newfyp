/* Document share links and the admin's Free/Paid templates (Module 6, 2026-12-05). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3001/documents" });
function define(name, value) { Object.defineProperty(globalThis, name, { value, writable: true, configurable: true }); }
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Element", "Node", "Event",
                    "CustomEvent", "MouseEvent", "KeyboardEvent", "MutationObserver", "getComputedStyle", "localStorage"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);
if (!dom.window.matchMedia) dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
define("matchMedia", dom.window.matchMedia);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { default: ShareLinkDialog, shareUrl } = await import("../src/components/client/documents/ShareLinkDialog.jsx");
const { SystemSettings } = await import("../src/components/admin/AdminSystemSettings.jsx");
const { LIGHT } = await import("../src/components/admin/themes.js");
const h = React.createElement;
const settle = (ms = 50) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const click = async (el) => { assert.ok(el, "missing control"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };

async function render(el) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(el); });
    await settle(80);
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
const LINK = { id: "L1", version: 3, created_at: "2026-12-06T05:00:00Z", expires_at: "2026-12-13T05:00:00Z", views: 2 };

test("the share url points at the public route with the token encoded", () => {
    assert.equal(shareUrl("a/b c", "http://localhost:3001"), "http://localhost:3001/api/v1/share/a%2Fb%20c");
});

test("making a link shows it once with Copy, and lists active links that can be turned off", async () => {
    api.__reset();
    let active = [LINK];
    api.__respond("listShareLinks", () => ({ data: { items: active }, error: null }));
    api.__respond("createShareLink", () => ({ data: { ...LINK, id: "L2", token: "tok-123", expires_at: "2026-12-13T06:00:00Z" }, error: null }));
    api.__respond("revokeShareLink", (doc, id) => { active = active.filter(l => l.id !== id); return { data: { success: true }, error: null }; });
    const v = await render(h(ShareLinkDialog, { row: { id: "D1", title: "Rent notice" }, onClose: () => {} }));
    try {
        assert.match(v.container.ownerDocument.body.textContent, /read-only PDF of this version, without signing in, for 7 days/);
        const body = v.container.ownerDocument.body;
        assert.match(body.querySelector('[data-share-link="L1"]').textContent, /Version 3 .* opened 2×/);
        await click(body.querySelector("[data-share-make]"));
        assert.deepEqual(api.__calls("createShareLink").at(-1).args, ["D1"]);
        assert.equal(body.querySelector("[data-share-url]").value, "http://localhost:3001/api/v1/share/tok-123");
        assert.match(body.querySelector("[data-share-made]").textContent, /only time the link is shown/);
        await click(body.querySelector('[data-share-revoke="L1"]'));
        assert.deepEqual(api.__calls("revokeShareLink").at(-1).args, ["D1", "L1"]);
        assert.equal(body.querySelector('[data-share-link="L1"]'), null);
    } finally { await v.unmount(); }
});

test("a refused link is explained, not shown as a link", async () => {
    api.__reset();
    api.__respond("listShareLinks", { data: { items: [] }, error: null });
    api.__respond("createShareLink", { data: null, error: { message: "Generate the document before sharing it." } });
    const v = await render(h(ShareLinkDialog, { row: { id: "D1" }, onClose: () => {} }));
    try {
        const body = v.container.ownerDocument.body;
        await click(body.querySelector("[data-share-make]"));
        assert.equal(body.querySelector("[data-share-url]"), null);
        assert.match(body.querySelector("[data-share-error]").textContent, /Generate the document/);
    } finally { await v.unmount(); }
});

test("the admin puts a template on a plan (Free / Professional / Firm) from System settings", async () => {
    api.__reset();
    api.__respond("adminGetSettings", { data: { client_signups_open: true, lawyer_signups_open: true, announcement: "", lawyer_auto_approve: null,
        lawyer_auto_approve_default: true, lawyer_auto_approve_effective: true, free_chat_daily_limit: null }, error: null });
    api.__respond("adminListTemplates", { data: { items: [
        { template_type: "legal_notice", label: "Legal Notice", category: "Civil", plan: "free", paid: false, source: "library" },
        { template_type: "bail_application", label: "Bail Application", category: "Criminal", plan: "professional", paid: true, source: "library" }] }, error: null });
    api.__respond("adminSetTemplatePlan", { data: { ok: true }, error: null });
    const v = await render(h(SystemSettings, { T: LIGHT, initialTab: "templates" }));
    try {
        const card = v.container.querySelector("[data-template-prices]");
        assert.ok(card, "the Templates tab shows the templates");
        const sel = card.querySelector('[data-template-plan="legal_notice"]');
        assert.deepEqual([...sel.options].map(o => o.textContent), ["Free", "Professional", "Firm"]);
        Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value").set.call(sel, "firm");
        await act(async () => { sel.dispatchEvent(new Event("change", { bubbles: true })); });
        await settle();
        assert.deepEqual(api.__calls("adminSetTemplatePlan").at(-1).args, ["legal_notice", "firm"]);
        assert.equal(card.querySelector('[data-template-plan="legal_notice"]').value, "firm");
    } finally { await v.unmount(); }
});

test("Share link is in the document row menu, only when the PDF can be downloaded", () => {
    const src = readFileSync(new URL("../src/components/client/documents/DocsDrafts.jsx", import.meta.url), "utf8");
    assert.match(src, /\{ label: "Share link", icon: "link", disabled: !can\.canDownload/);
    assert.match(src, /\{sharing && <ShareLinkDialog row=\{sharing\}/);
});
