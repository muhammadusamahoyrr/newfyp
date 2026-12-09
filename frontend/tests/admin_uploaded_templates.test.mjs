/* Admin-uploaded templates and template visibility (2026-12-08). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) { Object.defineProperty(globalThis, name, { value, writable: true, configurable: true }); }
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement", "Element",
                    "Node", "Event", "CustomEvent", "MouseEvent", "KeyboardEvent", "MutationObserver", "getComputedStyle", "sessionStorage", "localStorage", "File"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { SystemSettings, fieldsOf } = await import("../src/components/admin/AdminSystemSettings.jsx");
const { LIGHT } = await import("../src/components/admin/themes.js");
const { buildContent, uploadedCard, TEMPLATES, libraryFromServer, BLANK_TEMPLATE } = await import("../src/lib/lawyerDraftTemplates.js");
const { LIBRARY } = await import("../src/lib/lawyerTemplateLibrary.js");
const h = React.createElement;
const settle = (ms = 50) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

const SETTINGS = { client_signups_open: true, lawyer_signups_open: true, announcement: "", lawyer_auto_approve: null,
                   lawyer_auto_approve_default: true, lawyer_auto_approve_effective: true, free_chat_daily_limit: null };
const ROWS = [
    { template_type: "up_abc", label: "Shop lease agreement", category: "Property", source: "uploaded", audience: "hidden", plan: "free",
      fields: [{ key: "tenant_name", label: "Tenant name" }], created_by_name: "Demo Admin" },
    { template_type: "legal_notice", label: "Legal Notice", category: "Civil", source: "built-in", audience: "clients", plan: "free", paid: false },
    { template_type: "lib_1", label: "Dissolution of Marriage Application", category: "Application / Petition", source: "library", audience: "lawyers", plan: "free", paid: false },
];

async function render(el) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(el); });
    await settle(80);
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
const mount = (rows = ROWS) => {
    api.__reset();
    api.__respond("adminGetSettings", { data: SETTINGS, error: null });
    api.__respond("adminListTemplates", { data: { items: rows }, error: null });
    api.__respond("adminSetTemplateAudience", { data: { ok: true }, error: null });
    return render(h(SystemSettings, { T: LIGHT, initialTab: "templates" }));
};
const click = async (el) => { assert.ok(el, "missing control"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };
// The Switch icon opens the "Show it to" menu (2026-12-09).
const menuOptions = async (c, id) => {
    await click(c.querySelector(`[data-template-switch="${id}"]`));
    const opts = [...c.querySelectorAll(`[data-switch-menu="${id}"] [data-aud]`)].map(b => b.querySelector("b").textContent);
    await click(c.querySelector(`[data-template-switch="${id}"]`));      // close
    return opts;
};
const switchTo = async (c, id, aud) => {
    await click(c.querySelector(`[data-template-switch="${id}"]`));
    await click(c.querySelector(`[data-switch-menu="${id}"] [data-aud="${aud}"]`));
};

test("fields are the bracketed phrases with a letter, each once", () => {
    assert.deepEqual(fieldsOf("On [Date] [Tenant name] pays [Tenant  name], see [2019] SCMR 1 and [ ]."), ["Date", "Tenant name"]);
});

test("Actions: Switch opens 'Show it to' with what that template allows; Edit/Delete only for uploaded", async () => {
    const v = await mount();
    try {
        assert.deepEqual(await menuOptions(v.container, "up_abc"), ["Clients", "Lawyers", "Both", "Hidden"]);
        assert.deepEqual(await menuOptions(v.container, "legal_notice"), ["Clients", "Hidden"], "the server's `allowed` (here the fallback)");
        assert.equal(v.container.querySelector('[data-template-shown="up_abc"]').textContent, "Hidden");
        assert.equal(v.container.querySelector('[data-template-edit="up_abc"]').disabled, false);
        assert.equal(v.container.querySelector('[data-template-delete="up_abc"]').disabled, false);
        assert.equal(v.container.querySelector('[data-template-edit="legal_notice"]').disabled, true, "built-ins: Copy, then edit");
        assert.equal(v.container.querySelector('[data-template-delete="legal_notice"]').disabled, true, "built-ins: Switch to Hidden");
        await switchTo(v.container, "up_abc", "both");
        assert.deepEqual(api.__calls("adminSetTemplateAudience").at(-1).args, ["up_abc", "both"]);
        assert.equal(v.container.querySelector('[data-template-shown="up_abc"]').textContent, "Both");
        assert.equal(v.container.querySelector("[data-switch-menu]"), null, "the menu closes after a choice");
        await switchTo(v.container, "legal_notice", "hidden");
        assert.deepEqual(api.__calls("adminSetTemplateAudience").at(-1).args, ["legal_notice", "hidden"]);
    } finally { await v.unmount(); }
});

test("Copy makes a hidden uploaded copy; a PDF-only template cannot be copied", async () => {
    const rows = [...ROWS, { template_type: "wasiyyat_nama", label: "Wasiyyat Nama", category: "Family", source: "built-in", audience: "clients",
        plan: "free", allowed: ["clients", "hidden"], copyable: false, pdf_only: true }];
    const v = await mount(rows);
    api.__respond("adminCopyTemplate", { data: { template_type: "up_copy", label: "Copy of Legal Notice", audience: "hidden" }, error: null });
    try {
        assert.equal(v.container.querySelector('[data-template-copy="wasiyyat_nama"]').disabled, true);
        assert.deepEqual(await menuOptions(v.container, "wasiyyat_nama"), ["Clients", "Hidden"]);
        await click(v.container.querySelector('[data-template-copy="legal_notice"]'));
        assert.deepEqual(api.__calls("adminCopyTemplate").at(-1).args, ["legal_notice"]);
        assert.match(v.container.querySelector("[data-template-prices] [role=status]").textContent, /Copy of Legal Notice" was added to Uploaded as hidden/);
    } finally { await v.unmount(); }
});

test("filters: Uploaded and Hidden", async () => {
    const v = await mount();
    try {
        const ids = () => [...v.container.querySelectorAll("[data-template-row]")].map(r => r.getAttribute("data-template-row"));
        assert.deepEqual(ids(), ["up_abc", "legal_notice", "lib_1"]);
        await click(v.container.querySelector('[data-template-filter="uploaded"]'));
        assert.deepEqual(ids(), ["up_abc"]);
        await click(v.container.querySelector('[data-template-filter="builtin"]'));
        assert.deepEqual(ids(), ["legal_notice"]);
        await click(v.container.querySelector('[data-template-filter="hidden"]'));
        assert.deepEqual(ids(), ["up_abc"]);
    } finally { await v.unmount(); }
});

test("upload: the file is read, starts Hidden, and is saved with its text", async () => {
    const v = await mount();
    api.__respond("adminParseTemplate", { data: { filename: "shop-lease.docx", body_html: "<p>Rent by [Tenant name] on [Date].</p>",
        fields: [{ key: "tenant_name", label: "Tenant name" }, { key: "date", label: "Date" }] }, error: null });
    api.__respond("adminCreateUploadedTemplate", (p) => ({ data: { ...p, template_type: "up_new", fields: [] }, error: null }));
    try {
        await click(v.container.querySelector("[data-template-upload]"));
        const dlg = document.querySelector("[data-template-dialog]");
        assert.ok(dlg, "the dialog opens");
        const input = dlg.querySelector("[data-template-file]");
        const file = new File(["x"], "shop-lease.docx");
        Object.defineProperty(input, "files", { value: [file] });
        await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
        await settle();
        assert.equal(api.__calls("adminParseTemplate").length, 1);
        const box = document.querySelector("[data-template-text]");
        assert.match(box.innerHTML, /\[Tenant name\]/);
        assert.match(document.querySelector("[data-template-fields]").textContent, /2 fields: Tenant name, Date/);
        assert.equal(document.querySelector("[data-template-name]").value, "shop lease");
        assert.equal(document.querySelector('[data-template-dialog] [data-aud="hidden"]').getAttribute("aria-checked"), "true");
        assert.equal(document.querySelector("[data-template-save]").textContent, "Save as hidden");
        await click(document.querySelector("[data-template-save]"));
        const sent = api.__calls("adminCreateUploadedTemplate").at(-1).args[0];
        assert.equal(sent.audience, "hidden");
        assert.equal(sent.filename, "shop-lease.docx");
        assert.match(sent.body_html, /\[Tenant name\]/);
        assert.equal(document.querySelector("[data-template-dialog]"), null, "closed after saving");
    } finally { await v.unmount(); }
});

test("a non-Word file is refused before it is sent", async () => {
    const v = await mount();
    try {
        await click(v.container.querySelector("[data-template-upload]"));
        const input = document.querySelector("[data-template-file]");
        Object.defineProperty(input, "files", { value: [new File(["x"], "notes.pdf")] });
        await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
        await settle();
        assert.equal(api.__calls("adminParseTemplate").length, 0);
        assert.match(document.querySelector("[data-template-dialog] [role=alert]").textContent, /\.docx/);
    } finally { await v.unmount(); }
});

test("lawyers: an uploaded template is a card whose body is its own text", () => {
    const card = uploadedCard({ id: "up_x", label: "Shop lease", category: "Property", body_html: "<p>[Tenant name]</p>", plan: "free", locked: false });
    assert.equal(card.uploaded, true);
    assert.equal(buildContent(card), "<p>[Tenant name]</p>");
    assert.ok(!TEMPLATES.some(t => t.id === "up_x"), "the static library is unchanged");
    const locked = uploadedCard({ id: "up_y", label: "Firm deed", category: "Property", body_html: null, plan: "firm", locked: true });
    assert.equal(locked.locked, true);
    const home = read("components/lawyer/DraftingHome.jsx");
    assert.match(home, /listUploadedTemplates\(\)/);
    assert.match(home, /\[\.\.\.uploaded, \.\.\.library\]/);
    assert.match(home, /disabled=\{x\.locked\}/);
});

test("clients: an uploaded template is drafted through its own route and labelled", () => {
    const md = read("components/client/ModDocuments.jsx");
    assert.match(md, /if \(spec\.uploaded\) \{/);
    assert.match(md, /draftFromUploadedTemplate\(spec\.template_type,/);
    const dh = read("components/client/DocumentsHome.jsx");
    assert.match(dh, /data-template-uploaded/);
    assert.match(dh, /added by the admin/);
    assert.match(read("components/client/documents/DocsDrafts.jsx"), /data-uploaded-draft-note/);
});

test("the lawyer library rows: switched by their lib_ id", async () => {
    const v = await mount();
    try {
        assert.match(v.container.querySelector('[data-template-row="lib_1"]').textContent, /Lawyer library/);
        await switchTo(v.container, "lib_1", "hidden");
        assert.deepEqual(api.__calls("adminSetTemplateAudience").at(-1).args, ["lib_1", "hidden"]);
        await click(v.container.querySelector('[data-template-filter="library"]'));
        assert.deepEqual([...v.container.querySelectorAll("[data-template-row]")].map(r => r.getAttribute("data-template-row")), ["lib_1"]);
    } finally { await v.unmount(); }
});

test("the drafting page: the server's library when it answers, the bundled one when it does not", () => {
    assert.equal(libraryFromServer(null), TEMPLATES, "server not reached: the whole bundled library");
    const got = libraryFromServer([{ id: 2, plan: "free", locked: false, html: "<p>server text</p>" },
                                   { id: 3, plan: "firm", locked: true, html: null }]);
    assert.deepEqual(got.map(t => t.id), [2, 3, BLANK_TEMPLATE.id], "hidden ones left out; the blank card stays");
    assert.equal(buildContent(got[0]), "<p>server text</p>", "the server's text is used");
    assert.equal(got[0].template_type, "plaint_civil", "the card keeps its own fields");
    assert.equal(got[1].locked, true);
    assert.equal(buildContent(got[1]), "", "a locked card never falls back to the bundled text");
    const home = read("components/lawyer/DraftingHome.jsx");
    assert.match(home, /useState\(LIBRARY_TEMPLATES\)/, "shows the bundled library until the server answers");
    assert.match(home, /setLibrary\(libraryFromServer\(r\.data\.items\)\)/);
});

test("the server's copy of the library is the same as the bundled one", () => {
    const json = JSON.parse(readFileSync(new URL("../../backend/app/assets/lawyer_template_library.json", import.meta.url), "utf8"));
    assert.deepEqual(json, LIBRARY, "regenerate both with frontend/scripts/build_lawyer_template_library.py");
});

test("a plan is for lawyers: client templates show 'Free · clients', not a plan menu", async () => {
    const v = await mount();
    try {
        assert.equal(v.container.querySelector('[data-template-plan="legal_notice"]'), null, "built-in client template");
        assert.match(v.container.querySelector('[data-template-plan-free="legal_notice"]').textContent, /Free · clients/);
        assert.ok(v.container.querySelector('[data-template-plan="lib_1"]'), "the lawyer library keeps its plan");
        assert.ok(v.container.querySelector('[data-template-plan="up_abc"]'), "an uploaded one shown to nobody yet keeps it");
        await switchTo(v.container, "up_abc", "clients");
        assert.equal(v.container.querySelector('[data-template-plan="up_abc"]'), null, "shown to clients only: no plan");
        assert.ok(v.container.querySelector('[data-template-plan-free="up_abc"]'));
    } finally { await v.unmount(); }
});
