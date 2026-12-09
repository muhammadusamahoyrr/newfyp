/* The chat's daily-limit card (2026-12-06), like ChatGPT's limit notice. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event"]) {
    Object.defineProperty(globalThis, name, { value: dom.window[name], writable: true, configurable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ChatLimitCard, ChatLeftLine } = await import("../src/components/client/ModChatbot.jsx");
const T = { textMuted: "#888", text: "#fff", border: "#333" };

async function render(el) {
    const c = document.createElement("div"); document.body.appendChild(c);
    const root = createRoot(c);
    await act(async () => { root.render(el); });
    return { c, unmount: () => act(async () => root.unmount()).then(() => c.remove()) };
}

test("the card says the limit is reached, when it reopens (PKT), and what to do meanwhile", async () => {
    // 19:00 UTC = midnight in Pakistan.
    const v = await render(React.createElement(ChatLimitCard, { t: T, usage: { limit: 20, used: 20, remaining: 0, resets_at: "2026-12-06T19:00:00Z" } }));
    try {
        const card = v.c.querySelector("[data-chat-limit-card]");
        assert.match(card.textContent, /You've reached today's free limit/);
        assert.match(card.textContent, /asked 20 AI questions today/);
        assert.match(card.textContent, /ask again after 12:00 AM \(Pakistan time\)/);
        assert.equal(card.querySelector("[data-limit-find]").getAttribute("href"), "/lawyers");
        assert.equal(card.querySelector("[data-limit-cases]").getAttribute("href"), "/tracking");
    } finally { await v.unmount(); }
});

test("'N left today' shows only when 1 to 3 remain", async () => {
    for (const [remaining, shown] of [[3, "3 free questions left today"], [1, "1 free question left today"], [4, null], [0, null]]) {
        const v = await render(React.createElement(ChatLeftLine, { t: T, usage: { limit: 10, remaining } }));
        assert.equal(v.c.querySelector("[data-chat-left]")?.textContent ?? null, shown, `remaining ${remaining}`);
        await v.unmount();
    }
    const none = await render(React.createElement(ChatLeftLine, { t: T, usage: { limit: null, remaining: null } }));
    assert.equal(none.c.querySelector("[data-chat-left]"), null, "no limit, no line");
    await none.unmount();
});

test("the chat swaps its box for the card at 0, and a daily-limit refusal does it at once", () => {
    const src = readFileSync(new URL("../src/components/client/ModChatbot.jsx", import.meta.url), "utf8");
    assert.match(src, /const limitReached = Boolean\(usage\?\.limit\) && usage\.remaining === 0;/);
    assert.match(src, /const composer = limitReached \? limitCard : \(/);
    assert.match(src, /if \(msg\.arbitration_source === "limits:daily"\) setUsage\(u => \(\{ \.\.\.\(u \|\| \{\}\), limit: \(u && u\.limit\) \|\| null, remaining: 0 \}\)\);/);   // unknown, not "1" (2026-12-09)
    assert.match(src, /else loadUsage\(\);/);
});
