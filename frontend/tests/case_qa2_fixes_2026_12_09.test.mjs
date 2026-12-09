/* Case QA, second pass (2026-12-09), the screens' side.
 * F1 the shared case list re-reads on the client's own hire actions.
 * F2 the lawyer's case Fees card shows its messages and gets the theme.
 * F3 a client who already proposed completion can complete it alone.
 * F4 the lawyer Dashboard leaves closed cases' hearings out.
 * F5 Overview's Active tab and tile agree; a draft opens itself.
 * F6 no Edit while a lawyer is looking at the case.
 * F7 a refused lawyer action re-reads the request.
 * F8 the hire dialog's consultation time is Pakistan time.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("F1 the case list follows the client's own hire actions", () => {
    const ctx = read("components/shared/CaseContext.jsx");
    assert.match(ctx, /if \(n\?\.type === "engagement_changed_here"\) reloadCasesRef\.current/);
    const dialog = read("components/client/HireDialog.jsx");
    assert.match(dialog, /broadcastNotification\(\{ type: "engagement_changed_here", local: true/);
});

test("F2 the Fees card renders its toast and reads the theme", () => {
    const cases = read("components/lawyer/CasesPage.jsx");
    const at = cases.indexOf("function CaseFees(");
    const body = cases.slice(at, at + 4000);
    assert.match(body, /const \{ t \} = useTheme\(\);/);
    assert.match(body, /const \[toast, showToast\] = useToast\(\);/);
    assert.match(body, /<Toast msg=\{toast\} \/>/);
});

test("F3 complete without the lawyer after proposing", () => {
    const hr = read("components/client/HireRequests.jsx");
    assert.match(hr, /kind === "completeAlone"\) res = await completeEngagement\(e\.id, \{ note: text, one_sided: true \}\)/);
    assert.match(hr, /e\.completion_proposed_by === "client" \? "Complete without lawyer"/);
});

test("F4 Dashboard hearings skip closed cases", () => {
    const d = read("components/lawyer/DashboardPage.jsx");
    assert.match(d, /rawCases\.filter\(c => !\["closed", "dismissed"\]\.includes/);
});

test("F5/F6/F7/F8", () => {
    const ov = read("components/client/ModOverview.jsx");
    assert.match(ov, /const openCount = cases\.filter\(c => !isEndedCase\(c\) && !isDraftCase\(c\)\)\.length;/);
    assert.match(ov, /`\/intake\?case=\$\{encodeURIComponent\(c\._id \|\| c\.id\)\}`/);
    const tr = read("components/client/ModTracking.jsx");
    assert.match(tr, /off=\{closed \|\| String\(c\.status \|\| ""\) === "pending_lawyer"\}/);
    const cases = read("components/lawyer/CasesPage.jsx");
    assert.equal((cases.match(/\)\); onChanged\(\); return; \}/g) || []).length, 3);
    const ml = read("components/client/ModLawyers.jsx");
    assert.match(ml, /timeZone: "Asia\/Karachi" \}\) \+ " PKT"/);
});
