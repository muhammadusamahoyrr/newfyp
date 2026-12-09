/* Payment QA, second pass (2026-12-09), the screens' side.
 * #3 fees raised and withdrawn from the lawyer's case page; #5 no second plan
 * checkout while one waits; #7 a duplicate refund; #9 the return page keeps
 * trying and login honours ?next= (app paths only); #10 refunded in words.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("#3 the lawyer raises and withdraws fees on the case page", () => {
    const cases = read("components/lawyer/CasesPage.jsx");
    assert.match(cases, /function CaseFees\(\{ caseId, c, closed \}\)/);
    assert.match(cases, /<CaseFees caseId=\{realId\} c=\{c\} closed=\{closed\} \/>/);
    assert.match(cases, /data-raise-fee/);
    assert.match(cases, /cancelFeeRequest\(p\.id/);
    assert.match(read("components/lawyer/PaymentsPage.jsx"), /export \{ PaymentsPage, RaiseFeeModal, StatusChip, billableEngagementFor \};/);
    assert.match(read("components/lawyer/PaymentsPage.jsx"), /refunded: \{[^}]*label: "Refunded"/);
});

test("#5 #7 plan and admin", () => {
    assert.match(read("components/lawyer/SettingsPage.jsx"), /disabled=\{subBusy \|\| Boolean\(subCheckout\)\}/);
    const admin = read("components/admin/AdminPayments.jsx");
    assert.match(admin, /data-pay-duplicate-refund/);
    assert.match(admin, /adminRecordRefund\(p\.id, note\.trim\(\), "duplicate"\)/);
});

test("#9 #10 return page, login, client label", () => {
    assert.match(read("app/pay/return/[id]/page.jsx"), /if \(polls\.current < MAX_POLLS\) \{ timer = setTimeout\(read, POLL_MS\); return; \}/);
    const login = read("app/(auth)/login/page.jsx");
    assert.match(login, /router\.push\(nextPath\(\) \|\| homeFor\(data\.role\)\)/);
    const re = new RegExp(login.match(/return (\/\^.*\$\/)\.test\(n\)/)[1].slice(1, -1));
    assert.ok(re.test("/pay/return/abc"));
    assert.ok(!re.test("//evil.example"));
    assert.ok(!re.test("https://evil.example"));
    assert.match(read("components/client/ModTracking.jsx"), /p\.status === "refunded" \? \[T\("Refunded"/);
});
