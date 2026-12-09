/* A document attached in the lawyer's AI chat (2026-12-07).
 *
 * The paperclip used to open the Document review page (a fictional sample).
 * Now it attaches the file to the chat, as in any chat assistant: the file is
 * read, shown as a chip, and the next question is answered from it. The
 * confidence band under answers is no longer shown.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Element",
                    "Node", "Event", "CustomEvent", "MouseEvent", "KeyboardEvent", "MutationObserver",
                    "getComputedStyle", "localStorage", "sessionStorage", "requestAnimationFrame",
                    "cancelAnimationFrame"]) {
    define(name, dom.window[name]);
}
if (!dom.window.HTMLElement.prototype.scrollIntoView) dom.window.HTMLElement.prototype.scrollIntoView = () => {};
dom.window.confirm = () => true;
define("confirm", dom.window.confirm);
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { AuthProvider } = await import("../src/context/AuthContext.jsx");
const { CaseCtx } = await import("../src/components/lawyer/theme.js");
const { AILegalPage } = await import("../src/components/lawyer/AILegalPage.jsx");
const h = React.createElement;

const settle = (ms = 40) => act(async () => { await new Promise(r => setTimeout(r, ms)); });

function serve({ turn, rows = [] } = {}) {
    api.__reset();
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "l1", role: "lawyer", full_name: "Lawyer" }, error: null });
    api.__respond("listCases", { data: { items: [] }, error: null });
    api.__respond("listResearchConversations", { data: { conversations: rows, next_cursor: null }, error: null });
    api.__respond("createResearchConversation", { data: { session_id: "s1" }, error: null });
    api.__respond("getResearchConversation", (sid) => ({ data: { session_id: sid, case_id: null, messages: [] }, error: null }));
    if (turn) api.__respond("aiResearch", turn);
}

async function mount() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
        root.render(h(AuthProvider, null,
            h(CaseCtx.Provider, { value: { activeCase: null, setActiveCase: () => {} } }, h(AILegalPage, { setPage: () => { throw new Error("navigated away"); } }))));
    });
    await settle(150);
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}

async function ask(container, question) {
    const box = container.querySelector('textarea[placeholder="Ask Attorney AI..."]');
    await act(async () => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value").set.call(box, question);
        box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    await settle(150);
}

async function choose(container, file) {
    const input = container.querySelector("[data-attach-input]");
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    await settle(80);
}

const FILE = new dom.window.File(["RENT AGREEMENT. Rent PKR 50,000."], "rent.pdf", { type: "application/pdf" });

test("the paperclip attaches a file to the chat and the question is answered from it", async () => {
    serve();
    api.__respond("attachResearchDocument", { data: { id: "att_1", filename: "rent.pdf", chars: 40, truncated: false }, error: null });
    api.__respond("aiResearch", { data: {
        type: "final", answer: "Clause 1: the rent is PKR 50,000 a month.", citations: [], claims: [],
        confidence: 0.2, confidence_band: "low", arbitration_source: "document", request_id: "doc.x",
        document: { id: "att_1", filename: "rent.pdf" }, history_saved: true, audit_saved: false }, error: null });
    const ui = await mount();
    const c = ui.container;
    const opener = c.querySelector("[data-attach-open]");
    assert.ok(opener, "no paperclip");
    await choose(c, FILE);
    assert.equal(api.__calls("attachResearchDocument").length, 1);
    const chip = c.querySelector("[data-attach-chip]");
    assert.equal(chip?.dataset.attachChip, "ready");
    assert.match(chip.textContent, /rent\.pdf/);

    await ask(c, "What is the monthly rent?");
    const call = api.__calls("aiResearch").at(-1);
    assert.equal(call.args[0], "What is the monthly rent?");
    assert.equal(call.args[2].attachment_id, "att_1");
    assert.match(c.querySelector("[data-msg-attachment]")?.textContent || "", /rent\.pdf/);
    assert.match(c.querySelector("[data-from-document]")?.textContent || "", /From your document · rent\.pdf/);
    assert.match(c.textContent, /PKR 50,000 a month/);
    // The band is gone, and a document answer has no audit warning.
    assert.doesNotMatch(c.textContent, /confidence ·|Low confidence|evidence: /);
    assert.doesNotMatch(c.textContent, /not saved to the audit|audit trail/i);
    // Still attached for a follow-up.
    assert.ok(c.querySelector("[data-attach-chip]"), "the file was dropped after one question");

    await act(async () => { c.querySelector("[data-attach-remove]").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await settle();
    assert.equal(c.querySelector("[data-attach-chip]"), null);
    await ui.unmount();
});

test("a file that cannot be read says why and is not sent with the question", async () => {
    serve();
    api.__respond("attachResearchDocument", { data: null, error: { message: "This file has no readable text (it looks like a scan or a photo)." } });
    api.__respond("aiResearch", { data: { type: "final", answer: "From the library.", citations: [], claims: [], request_id: "r1" }, error: null });
    const ui = await mount();
    const c = ui.container;
    await choose(c, FILE);
    assert.equal(c.querySelector("[data-attach-chip]")?.dataset.attachChip, "error");
    assert.match(c.textContent, /looks like a scan/);
    await ask(c, "General question");
    assert.equal(api.__calls("aiResearch").at(-1).args[2].attachment_id ?? null, null);
    await ui.unmount();
});

test("an ordinary answer no longer shows the confidence band", async () => {
    serve();
    api.__respond("aiResearch", { data: { type: "final", answer: "Section 5 applies.", citations: [], claims: [],
        confidence: 0.2, confidence_band: "low", arbitration_source: "llm", request_id: "r2" }, error: null });
    const ui = await mount();
    await ask(ui.container, "What applies?");
    assert.match(ui.container.textContent, /Section 5 applies/);
    assert.doesNotMatch(ui.container.textContent, /confidence ·|Low confidence|evidence: llm/);
    await ui.unmount();
});
