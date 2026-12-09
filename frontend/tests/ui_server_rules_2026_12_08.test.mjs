/* UI follows the server rules fixed on 2026-12-08 (source checks).
 *
 * 1. The client's "Propose a new time" (confirmed appointment) offers the same
 *    09:00-20:00 starts as booking: the server now applies the booking rule
 *    to a proposed move, so 08:00 and 20:30+ were options it always refused.
 * 2. The lawyer Profile page says, next to the field, that province, practice
 *    areas and Bar number cannot be cleared once saved -- the server refuses
 *    those clears (it used to drop them silently while the page said
 *    "Profile updated").
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("the client's move grid reuses the booking grid", () => {
    const src = read("components/client/ModTracking.jsx");
    assert.match(src, /const slots = REQUEST_DAY_TIMES;/);
    assert.doesNotMatch(src, /length: 28 \}/, "the old 08:00-21:30 move grid is gone");
});

test("the lawyer profile refuses to clear what matching needs, next to the field", () => {
    const src = read("components/lawyer/ProfilePage.jsx");
    assert.match(src, /saved\.province && !form\.province\) e\["pf-prov"\]/);
    assert.match(src, /saved\.areas\.length && !form\.areas\.length\) e\["pf-areas"\]/);
    assert.match(src, /saved\.bar_number && !form\.bar_number\.trim\(\)\) e\["pf-bar"\]/);
    assert.match(src, /\{err\("pf-prov"\)\}/);
    assert.match(src, /\{err\("pf-areas"\)\}/);
    assert.match(src, /\}, \[form, saved\]\);/, "the checks re-run when the saved values load");
});

test("pktMaxDate gives the last date one day short of the horizon", async () => {
    const { pktMaxDate, BOOKING_HORIZON_DAYS } = await import("../src/lib/bookingTime.js");
    const now = new Date("2026-12-08T10:00:00Z");           // 15:00 PKT, 8 Dec
    assert.equal(BOOKING_HORIZON_DAYS, 180);
    assert.equal(pktMaxDate(180, now), "2027-06-05");      // 8 Dec + 179 days
    assert.equal(pktMaxDate(1, now), "2026-12-08");
    // 20:00 UTC on 8 Dec is already 9 Dec in Pakistan
    assert.equal(pktMaxDate(1, new Date("2026-12-08T20:00:00Z")), "2026-12-09");
});

test("every date picker that books or proposes carries the server's horizon", () => {
    const B = /max=\{pktMaxDate\(BOOKING_HORIZON_DAYS\)\}/g;
    assert.equal((read("components/client/ModLawyers.jsx").match(B) || []).length, 1);
    assert.equal((read("components/client/ModTracking.jsx").match(B) || []).length, 2);
    assert.equal((read("components/lawyer/AppointmentsPage.jsx").match(B) || []).length, 2);
    assert.match(read("components/lawyer/CasesPage.jsx"), /max=\{pktMaxDate\(MEETING_PROPOSAL_HORIZON_DAYS\)\}/);
    assert.match(read("components/shared/NotificationSettings.jsx"), /max=\{pktMaxDate\(REMINDER_HORIZON_DAYS\)\}/);
});

test("a lawyer without hours: the client uses the server's free request times", () => {
    const ml = read("components/client/ModLawyers.jsx");
    assert.match(ml, /setRequestTimes\(Array\.isArray\(rt\) \? rt : null\)/);
    assert.match(ml, /\(requestTimes \|\| REQUEST_TIMES\)\.filter/);
    assert.match(ml, /requestable \? \(requestTimes \|\| REQUEST_TIMES\)/, "submit checks the same list");
    assert.match(read("components/client/ModTracking.jsx"), /const base = Array\.isArray\(rt\) \? rt : REQUEST_DAY_TIMES;/);
});

test("text boxes carry the server's length limits", () => {
    const cases = [
        ["components/client/ModLawyers.jsx", /id="appt-notes" rows=\{2\} maxLength=\{1000\}/],
        ["components/client/ModLawyers.jsx", /type="search" maxLength=\{100\}/],
        ["components/client/ModTools.jsx", /maxLength=\{3000\}/],
        ["components/client/ModTracking.jsx", /value=\{input\} maxLength=\{4000\}/],
        ["components/client/ModAgreements.jsx", /value=\{sg\.name\} maxLength=\{200\}/],
        ["components/lawyer/CasesPage.jsx", /placeholder="Full name" maxLength=\{120\}/],
        ["components/lawyer/CasesPage.jsx", /placeholder="e\.g\. 1234\/2026" maxLength=\{60\}/],
        ["components/lawyer/CasesPage.jsx", /\(optional\)" maxLength=\{2000\}/],
        ["components/lawyer/DocumentsPage.jsx", /maxLength=\{other \? 2000 : 2000 - reason\.length - 2\}/],
        ["components/lawyer/ProfilePage.jsx", /id="pf-bar"[^>]*maxLength=\{64\}/],
        ["components/lawyer/SettingsPage.jsx", /, 1000000\)/],
        ["components/lawyer/PaymentsPage.jsx", /, 10000000\)/],
    ];
    for (const [file, re] of cases) assert.match(read(file), re, `${file}: ${re}`);
});

test("half-filled agreement change rows are reported, not dropped", () => {
    assert.match(read("components/client/ModAgreements.jsx"), /typed\.some\(r => r\.request\.length < 3\)/);
    assert.match(read("components/lawyer/AgreementsPage.jsx"), /rows\.some\(r => r\.request\.length < 3\)/);
});

test("the admin edit dialog never sticks on Saving", () => {
    const src = read("components/admin/AdminUserManagement.jsx");
    const body = src.slice(src.indexOf("const saveEdit"), src.indexOf("const savePw"));
    assert.ok(body.indexOf("if (!promotionReady) return;") < body.indexOf("setFormSaving(true)"));
    assert.match(body, /name\.length < 2 \|\| name\.length > 100/);
});

test("screen text matches what the server does (round 3)", () => {
    const ap = read("components/lawyer/AppointmentsPage.jsx");
    assert.match(ap, /setEnforced\(Boolean\(data\.enforced \?\? data\.configured\)\)/, "saving hours updates the enforced note");
    assert.match(ap, /can request any free time between 9:00 AM and 9:00 PM/);
    const mt = read("components/client/ModTracking.jsx");
    assert.match(mt, /It can be changed until the requested time\s+begins\./);
    assert.doesNotMatch(mt, /can only be changed up to\{" "\}/);
    const cp = read("components/lawyer/CasesPage.jsx");
    assert.match(cp, /c\.walkIn \? "Reschedule" : "Reschedule & notify client"/);
    assert.match(cp, /This client is not on Attorney\.AI, so no one is notified\./);
});
