/* Client date/time boxes and drop-downs (2026-12-09). Nothing set their colour
 * scheme, so the calendar icon stayed black on the dark theme (Profile → Date
 * of birth, Settings → Reminders); the booking dialog forced a light icon that
 * vanished on the light theme; Tracking set the scheme app-wide while open.
 * Now one rule in the client tokens follows data-mode, and a click anywhere in
 * a date/time box opens its picker.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = f => readFileSync(new URL(`../src/components/client/${f}`, import.meta.url), "utf8");

test("the client tokens set the date/time/select scheme from the app theme", async () => {
    const { CLIENT_TOKENS_CSS } = await import("../src/components/client/clientTheme.js");
    assert.match(CLIENT_TOKENS_CSS, /\[data-client-theme\] input\[type="date"\][^{]*\[data-client-theme\] select\{color-scheme:dark\}/);
    assert.match(CLIENT_TOKENS_CSS, /\[data-client-theme\]\[data-mode="light"\] input\[type="date"\][^{]*\[data-client-theme\]\[data-mode="light"\] select\{color-scheme:light\}/);
});

test("the booking dialog no longer forces a light calendar icon", () => {
    assert.doesNotMatch(read("ModLawyers.jsx"), /calendar-picker-indicator\{[^}]*filter:invert/);
});

test("Tracking no longer sets the date scheme for the whole app", () => {
    assert.doesNotMatch(read("ModTracking.jsx"), /input\[type=date\],input\[type=time\]\{color-scheme/);
});

test("a click anywhere in a client date/time box opens its picker, and the listener is removed on unmount", () => {
    const src = read("Dashboard.jsx");
    const at = src.indexOf('["date", "time", "datetime-local"].includes(el.type)');
    assert.ok(at > 0, "no click-to-open listener");
    const block = src.slice(at - 400, at + 500);
    assert.match(block, /showPicker\?\.\(\)/);
    assert.match(block, /document\.removeEventListener\("click", open\)/);
});
