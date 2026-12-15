/* The refined client theme and the Light / System / Dark choice (2026-10-16).
 *
 * The refinement is one switch in clientTheme.js (CLIENT_THEME_REFINED): when
 * on, Light and Dark carry [data-refined] and the refined tokens; "System" is
 * the app's own original theme, untouched; a saved choice from before keeps
 * working.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "http://localhost/dashboard" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Element",
                    "Node", "Event", "CustomEvent", "MouseEvent", "KeyboardEvent", "MutationObserver",
                    "getComputedStyle", "localStorage", "sessionStorage", "FileReader",
                    "requestAnimationFrame", "cancelAnimationFrame"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
dom.window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {},
                                   addListener() {}, removeListener() {} });
define("matchMedia", dom.window.matchMedia);
if (!globalThis.ResizeObserver) define("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
if (!globalThis.IntersectionObserver) define("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
if (!dom.window.HTMLElement.prototype.scrollIntoView) dom.window.HTMLElement.prototype.scrollIntoView = () => {};
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { AuthProvider } = await import("../src/context/AuthContext.jsx");
const { DARK, LIGHT } = await import("../src/components/admin/themes.js");
const theme = await import("../src/components/client/clientTheme.js");
const { default: ClientApp } = await import("../src/components/client/ClientApp.jsx");
const h = React.createElement;
const settle = (ms = 60) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const click = (el) => act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });

test("the refinement is on, scoped, and readable", () => {
    assert.equal(theme.CLIENT_THEME_REFINED, true);
    // Dark = the reference app's dark theme (2026-12-13); System is untouched.
    assert.match(theme.CLIENT_REFINED_CSS, /\[data-client-theme\]\[data-refined\]:not\(\[data-mode="light"\]\)\{--bg:#343237;--bg-a:#343237F5;--surface:#403E42;--hover:#4A484B;--surface-2:#38363A;--input:#222124/);
    // solid teal fill with white labels, no gradient or glow, no hover lift
    assert.match(theme.CLIENT_REFINED_CSS, /--brand-solid:#0F766E;--brand-solid-hover:#0D7D76;--on-brand:#FFFFFF/);
    assert.match(theme.CLIENT_REFINED_CSS, /:not\(\[data-mode="light"\]\) \.ch-tcard:hover[^}]*transform:none/);
    assert.match(theme.CLIENT_REFINED_CSS, /:not\(\[data-mode="light"\]\) \.ch-stat:hover\{transform:none/);
    assert.match(theme.CLIENT_REFINED_CSS, /\[data-client-theme\]\[data-refined\]\[data-mode="light"\]\{--bg:#EEF3F1/);
    // the old palette is still there, untouched, for the off-switch
    assert.match(theme.CLIENT_TOKENS_CSS, /--bg:#403E42/);
    assert.equal(theme.clientThemeOnTokens(LIGHT).primary, "#0E7A55");
    // refined Dark: the reference accent; System (refined off) keeps mint
    assert.equal(theme.clientThemeOnTokens(DARK).primary, "#8FD9C3");
    assert.equal(theme.clientThemeOnTokens(DARK, { refined: false }).primary, "#3EE0A1");
    // a label on a light accent fill is dark ink, never white on mint
    assert.equal(theme.onPrimaryInk(theme.clientThemeOnTokens(DARK)), "#0B2A2D");
    assert.equal(theme.onPrimaryInk(theme.clientThemeOnTokens(LIGHT)), "var(--on-brand)");
    assert.equal(theme.onPrimaryInk({}), "#fff");
});

test("Light, System (the app's original theme) and Dark: chosen in the account menu, each a different look", async () => {
    api.__reset();
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "c1", role: "client", full_name: "Ayesha Khan", email: "a@x.pk" }, error: null });
    localStorage.removeItem("aai-client-theme-pref-v2");

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(AuthProvider, null, h(ClientApp, { initialTab: "profile" }))); });
    await settle(250);

    const body = document.body;
    assert.equal(body.getAttribute("data-mode"), "light", "a first visit does not open in Light");
    assert.ok(body.hasAttribute("data-refined"), "Light is not the refined theme");

    const me = container.querySelector("[data-client-account] .cs-me");
    assert.ok(me, "the account button did not render");
    await click(me);
    const pick = (v) => container.querySelector(`[data-theme-pref="${v}"]`);
    const note = () => container.querySelector("[data-theme-note]").textContent;
    const pos = () => container.querySelector(".cs-theme-seg").getAttribute("data-pos");
    assert.ok(pick("light") && pick("system") && pick("dark"), "the three choices are not offered");
    assert.equal(pick("light").getAttribute("aria-checked"), "true");
    assert.equal(note(), "Light theme");

    // System = the app's own original theme: dark, WITHOUT the refinements
    await click(pick("system"));
    assert.equal(body.getAttribute("data-mode"), "dark");
    assert.ok(!body.hasAttribute("data-refined"), "System must be the original theme");
    assert.ok(!container.querySelector("[data-client-theme][data-refined]"));
    assert.equal(localStorage.getItem("aai-client-theme-pref-v2"), "system");
    assert.equal(note(), "The app’s original theme");
    assert.equal(pos(), "1");
    assert.ok(body.classList.contains("aai-theme-anim"), "the switch had no visible transition");

    // Dark = the refined dark: a different look from System
    await click(pick("dark"));
    assert.equal(body.getAttribute("data-mode"), "dark");
    assert.ok(body.hasAttribute("data-refined"), "Dark is not the refined theme");
    assert.equal(localStorage.getItem("aai-client-theme-pref-v2"), "dark");
    assert.equal(pick("dark").getAttribute("aria-checked"), "true");
    assert.equal(note(), "New dark theme, easier to read");
    assert.equal(pos(), "2");

    await act(async () => root.unmount());
    container.remove();
    assert.ok(!body.hasAttribute("data-refined"), "the attribute outlived the dashboard");
    localStorage.removeItem("aai-theme");
    localStorage.removeItem("aai-client-theme-pref-v2");
});

test("with nothing saved, the app opens in Light (2026-12-11)", async () => {
    api.__reset();
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "c1", role: "client", full_name: "Ayesha Khan", email: "a@x.pk" }, error: null });
    localStorage.removeItem("aai-client-theme-pref-v2");
    localStorage.removeItem("aai-theme");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(AuthProvider, null, h(ClientApp, { initialTab: "profile" }))); });
    await settle(250);
    assert.equal(document.body.getAttribute("data-mode"), "light");
    await act(async () => root.unmount());
    container.remove();
    localStorage.removeItem("aai-theme");
    localStorage.removeItem("aai-client-theme-pref-v2");
});
