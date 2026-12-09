/* The invited signer sees the agreement as the client does (2026-12-07):
 * the same paper, Literata for the wording, Hanken Grotesk for the page, the
 * title centred and a "Between ..." line. The wording itself stays read-only. */
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/sign#token=t0k3n-value-1234567890" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event", "MouseEvent",
                    "MutationObserver", "getComputedStyle", "sessionStorage", "localStorage", "requestAnimationFrame", "cancelAnimationFrame"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
if (!globalThis.requestAnimationFrame) define("requestAnimationFrame", cb => setTimeout(cb, 0));
define("IS_REACT_ACT_ENVIRONMENT", true);
if (!dom.window.matchMedia) dom.window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
define("matchMedia", dom.window.matchMedia);
dom.window.HTMLCanvasElement.prototype.getContext = () => null;

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const h = React.createElement;

test("the signer's page shows the agreement on the client's paper, in the client's fonts, read-only", async () => {
    // src/app pages get the REAL api client (the loader stubs components only),
    // so the network is faked one level down.
    const DOC = {
        title: "Employment Contract", body_format: "html", body_html: "<p>The employee shall work forty hours a week.</p>",
        you: { email: "signer@example.com", signed: false }, expires_at: "2026-12-14T00:00:00Z",
        parties: [{ full_name: "UI Check Client", signed: true }, { full_name: "Test Signer", signed: false }],
    };
    const seen = [];
    globalThis.fetch = async (url, init) => {
        seen.push(String(url));
        return new Response(JSON.stringify(DOC), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const { default: SignPage } = await import("../src/app/sign/page.jsx");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(SignPage)); });
    await act(async () => { await new Promise(r => setTimeout(r, 60)); });

    const page = container.querySelector("[data-sign-page]");
    assert.match(page.style.fontFamily, /Hanken Grotesk/);
    const paper = container.querySelector("[data-agreement-paper]");
    assert.ok(paper, "no paper");
    assert.match(paper.style.fontFamily, /Literata/);
    assert.equal(paper.querySelector("h2").textContent, "Employment Contract");
    assert.match(paper.textContent, /Between UI Check Client and Test Signer\./);
    assert.match(paper.textContent, /forty hours a week/);
    // Nothing in the wording can be edited by the signer.
    assert.equal(paper.querySelector("[contenteditable='true'], textarea, input"), null);
    assert.ok(seen.some(u => u.includes("agreements")), "the agreement was not requested");
    await act(async () => root.unmount());
    container.remove();
});

async function mountWith(handler) {
    const calls = [];
    globalThis.fetch = async (url, init) => {
        const body = init?.body ? JSON.parse(init.body) : null;
        calls.push({ url: String(url), body });
        const out = handler(String(url), body);
        return new Response(JSON.stringify(out.json), { status: out.status || 200, headers: { "Content-Type": "application/json" } });
    };
    window.history.replaceState(null, "", "/sign#token=t0k3n-value-1234567890");
    const { default: SignPage } = await import("../src/app/sign/page.jsx");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(SignPage)); });
    await act(async () => { await new Promise(r => setTimeout(r, 60)); });
    return { container, calls, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
const click = async el => { assert.ok(el, "control missing"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await act(async () => { await new Promise(r => setTimeout(r, 40)); }); };
const type = async (el, value) => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value").set.call(el, value);
    await act(async () => { el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const BASE = { title: "Retainer", body_format: "html", body_html: "<p>Fees are 40% of recovery.</p>", status: "pending",
               you: { email: "g@example.com", signed: false }, parties: [{ full_name: "The Client", signed: true }, { full_name: "A Guest", signed: false }] };

test("decline needs a reason, sends it with the token in the body, and then the page says it was declined", async () => {
    const ui = await mountWith((url) => url.includes("/invitation/decline")
        ? { json: { ...BASE, status: "cancelled", declined: { by_name: "A Guest", reason: "Clause 2 is wrong." } } }
        : { json: BASE });
    const c = ui.container;
    assert.ok(c.querySelector("[data-decline-card]"), "no way to decline");
    await click(c.querySelector("[data-decline-open]"));
    await click(c.querySelector("[data-decline-submit]"));
    assert.match(c.textContent, /at least 5 characters/);
    assert.equal(ui.calls.filter(x => x.url.includes("/invitation/decline")).length, 0, "an empty reason was sent");

    await type(c.querySelector("[data-decline-reason]"), "Clause 2 is wrong.");
    await click(c.querySelector("[data-decline-submit]"));
    const sent = ui.calls.find(x => x.url.includes("/invitation/decline"));
    assert.deepEqual(sent.body, { token: "t0k3n-value-1234567890", reason: "Clause 2 is wrong." });
    assert.ok(!sent.url.includes("t0k3n"), "the token leaked into the URL");
    assert.ok(c.querySelector("[data-declined]"), "the page does not say it was declined");
    assert.match(c.querySelector("[data-declined]").textContent, /A Guest.*Clause 2 is wrong/);
    assert.equal(c.querySelector("[data-decline-card]"), null, "Decline is still offered");
    assert.ok(![...c.querySelectorAll("button")].some(b => /Sign this agreement/.test(b.textContent)), "Sign is still offered");
    await ui.unmount();
});

test("wording that cannot be signed says so up front and offers only Decline", async () => {
    const ui = await mountWith(() => ({ json: { ...BASE, cannot_sign_reason: "This agreement still contains a sample notice instead of real wording, so it cannot be signed." } }));
    const c = ui.container;
    assert.match(c.querySelector("[data-cannot-sign]").textContent, /cannot be signed/);
    assert.ok(![...c.querySelectorAll("button")].some(b => /Sign this agreement/.test(b.textContent)), "Sign is offered for unsignable wording");
    assert.ok(c.querySelector("[data-decline-card]"), "no way out");
    await ui.unmount();
});

test("the page follows the system theme, the paper stays white, and there are no clock emojis", async () => {
    const setScheme = light => {
        dom.window.matchMedia = q => ({ matches: light && /light/.test(q), addEventListener() {}, removeEventListener() {} });
    };
    const DOC = { ...BASE, expires_at: "2026-12-14T00:00:00Z" };
    for (const [light, bg] of [[true, "rgb(220, 235, 233)"], [false, "rgb(4, 19, 20)"]]) {
        setScheme(light);
        const ui = await mountWith(() => ({ json: DOC }));
        const c = ui.container;
        assert.equal(c.querySelector("[data-sign-page]").style.background, bg, light ? "light system, dark page" : "dark system, light page");
        assert.equal(c.querySelector("[data-agreement-paper]").style.background, "rgb(251, 250, 246)", "the paper is not white");
        assert.ok(!c.textContent.includes("⏰"), "a clock emoji is still shown");
        assert.match(c.textContent, /This link stops working for signing on/);
        assert.deepEqual([...c.querySelectorAll("[data-party-mark]")].map(x => x.dataset.partyMark), ["signed", "pending"]);
        await ui.unmount();
    }
});
