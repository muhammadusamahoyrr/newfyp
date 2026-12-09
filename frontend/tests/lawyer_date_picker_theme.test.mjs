/* Lawyer date boxes (2026-12-09): the calendar icon followed Windows' theme
 * (`color-scheme: light dark`), so with Windows in dark mode it was white on the
 * light theme's white box and the case Tasks "Due date" had no visible picker.
 * Every lawyer date box now follows the app's theme through data-mode.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const dir = new URL("../src/components/lawyer/", import.meta.url);
const read = f => readFileSync(new URL(f, dir), "utf8");

test("the shared lawyer tokens set the date box scheme from the app theme", async () => {
    const { DRAFTING_TOKENS_CSS } = await import("../src/components/lawyer/draftingTheme.js");
    assert.match(DRAFTING_TOKENS_CSS, /\[data-drafting-theme\] input\[type="date"\][^{]*\{color-scheme:dark;cursor:pointer\}/);
    assert.match(DRAFTING_TOKENS_CSS, /\[data-drafting-theme\]\[data-mode="light"\] input\[type="date"\][^{]*\{color-scheme:light\}/);
    assert.match(DRAFTING_TOKENS_CSS, /::-webkit-calendar-picker-indicator\{opacity:\.9/);
});

test("no lawyer screen lets the OS pick the date box colours again", () => {
    for (const f of readdirSync(dir).filter(n => n.endsWith(".jsx") || n.endsWith(".js"))) {
        assert.doesNotMatch(read(f), /color-scheme:\s*light dark/, `${f} uses color-scheme: light dark`);
    }
});

test("the case Tasks due date opens its calendar on a click anywhere in the box", () => {
    const src = read("CasesPage.jsx");
    const at = src.indexOf('aria-label="Due date"');
    assert.ok(at > 0);
    assert.match(src.slice(at, at + 300), /showPicker\?\.\(\)/);
});
