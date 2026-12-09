/* ModuleLinkGuard (2026-12-08): a way INTO a module the admin turned off looks
 * and acts like the sidebar's disabled item -- faded, not-allowed cursor, the
 * "Turned off by the admin" tooltip, and a click that does nothing. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event", "MouseEvent", "KeyboardEvent", "getComputedStyle"]) {
    Object.defineProperty(globalThis, name, { value: dom.window[name], writable: true, configurable: true });
}
const React = (await import("react")).default;
const { createRoot } = await import("react-dom/client");
const { act } = await import("react");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { default: ModuleLinkGuard, moduleOfElement } = await import("../src/components/shared/ModuleLinkGuard.jsx");
const { OFF_TIP } = await import("../src/components/shared/useMyModules.js");

const PATHS = { lawyers: ["/lawyers"], tracking: ["/tracking", "/cases"], documents: ["/lawyer/documents"] };
const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

function mount(mods) {
    document.body.innerHTML = `
        <div id="root"></div>
        <a id="a1" href="/lawyers">Find a lawyer</a>
        <a id="a2" href="/tracking?case=1">Case</a>
        <a id="a3" href="/lawyer/documents/analyzer">Analyzer</a>
        <button id="b1" data-module-link="lawyers" title="Book">Book</button>
        <button id="b2" data-module-link="intake">Start</button>`;
    const root = createRoot(document.getElementById("root"));
    act(() => root.render(React.createElement(ModuleLinkGuard, { mods, paths: PATHS })));
    return root;
}
const click = (el) => { const e = new MouseEvent("click", { bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; };
const hover = (el) => el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));

test("an element is mapped to its module by tag or by link path", () => {
    mount(null);
    const $ = (id) => document.getElementById(id);
    assert.equal(moduleOfElement($("b1"), PATHS).key, "lawyers");
    assert.equal(moduleOfElement($("a1"), PATHS).key, "lawyers");
    assert.equal(moduleOfElement($("a2"), PATHS).key, "tracking", "a query string still counts");
    assert.equal(moduleOfElement($("a3"), PATHS), null, "a sub-path is a different page");
});

test("an off module: clicks are blocked, the tooltip and the faded look apply", () => {
    const root = mount({ lawyers: false, tracking: true, intake: true });
    const $ = (id) => document.getElementById(id);
    assert.equal(click($("a1")), true, "link to an off module does nothing");
    assert.equal(click($("b1")), true, "tagged button does nothing");
    assert.equal(click($("a2")), false, "a module that is on still works");
    assert.equal(click($("b2")), false);
    hover($("b1"));
    assert.equal($("b1").getAttribute("title"), OFF_TIP);
    assert.equal($("b1").getAttribute("aria-disabled"), "true");
    const css = document.querySelector("style[data-module-link-guard]").textContent;
    assert.match(css, /\[data-module-link="lawyers"\]/);
    assert.match(css, /a\[href="\/lawyers"\]/);
    assert.match(css, /opacity:\.45!important;cursor:not-allowed!important/, "the sidebar's own disabled look");
    assert.doesNotMatch(css, /tracking/, "only off modules are styled");
    // switched back on: the element gets its own title back
    act(() => root.render(React.createElement(ModuleLinkGuard, { mods: { lawyers: true }, paths: PATHS })));
    assert.equal($("b1").getAttribute("title"), "Book");
    assert.equal($("b1").hasAttribute("aria-disabled"), false);
    assert.equal(click($("b1")), false);
    assert.equal(document.querySelector("style[data-module-link-guard]"), null);
});

test("nothing changes while the module list is unread", () => {
    mount(null);
    assert.equal(click(document.getElementById("a1")), false);
    assert.equal(document.querySelector("style[data-module-link-guard]"), null);
});

test("both shells mount the guard; the main entry points are tagged", () => {
    assert.match(read("components/client/Dashboard.jsx"), /<ModuleLinkGuard mods=\{moduleOn\} paths=\{CLIENT_MODULE_PATHS\} \/>/);
    assert.match(read("components/lawyer/App.jsx"), /<ModuleLinkGuard mods=\{moduleOn\} paths=\{LAWYER_MODULE_PATHS\} \/>/);
    const ov = read("components/client/ModOverview.jsx");
    for (const k of ["intake", "chatbot", "lawyers", "tracking", "documents"]) assert.match(ov, new RegExp(`data-module-link="${k}"`));
    assert.match(read("components/lawyer/DashboardPage.jsx"), /data-module-link=\{r\.kind === "page" \? r\.pg/);
    assert.match(read("components/lawyer/DashboardPage.jsx"), /if \(moduleOn\?\.\[pg\] === false\) return;/, "palette Enter is guarded too");
    assert.match(read("components/lawyer/ClientsPage.jsx"), /data-module-link=\{o\.module\}/);
});

test("the directory disables Book for a lawyer whose Appointments are off", () => {
    const ml = read("components/client/ModLawyers.jsx");
    assert.match(ml, /apptOff: Array\.isArray\(raw\.modules_off\) && raw\.modules_off\.includes\("appointments"\)/);
    assert.equal((ml.match(/l\.apptOff/g) || []).length >= 4, true);
    assert.match(ml, /disabled=\{!picked\.avail \|\| picked\.apptOff\}/);
    assert.match(ml, /found\.avail && !found\.apptOff/);
});
