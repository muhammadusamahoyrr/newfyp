/* Payment QA fixes (2026-12-09), the screens' side.
 * #1 a page at /pay/return/[id] where the gateway sends the payer back;
 * #2 a started checkout is "Continue payment"; #5 a plan is "activated" only
 * once paid; #6 the lawyer withdraws an unpaid fee, support records a refund
 * and clears a review; #7 quick review wording; #8 a blocked payment tab is
 * said with the link; #9 "Not paid" = still payable; #10 CSV safe for Excel;
 * #11 receipt errors; #12 history rows say why; #16 #17 Raise fee; #18 admin
 * dates/rate/labels; #19 chat limit, lawyer row dates.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("#1 the gateway's return page exists and only reads the payment", () => {
    const path = new URL("../src/app/pay/return/[id]/page.jsx", import.meta.url);
    assert.ok(existsSync(path), "no /pay/return/[id] page");
    const page = readFileSync(path, "utf8");
    assert.match(page, /getPayment\(id\)/);
    assert.doesNotMatch(page, /mockPay|startCheckout/, "the return page must never settle anything");
    assert.match(page, /don't pay again/);
    assert.match(page, /\/tracking\?/);
});

test("#2 #8 #11 #12 client payments", () => {
    const t = read("components/client/ModTracking.jsx");
    assert.match(t, /p\.status === "pending" \? `\$\{T\("Continue payment"/);
    assert.match(t, /const w = window\.open\(data\.checkout_url, "_blank"\);/);
    assert.match(t, /\{ blocked: data\.checkout_url \}/);
    assert.match(t, /typeof res\.error === "string" \? res\.error/);
    assert.doesNotMatch(t, /\{p\.status === "paid" && payErr\(p\)\}/);
});

test("#5 a lawyer plan is activated only once paid", () => {
    const s = read("components/lawyer/SettingsPage.jsx");
    assert.match(s, /const res = await mockPay\(data\.payment_id\);/);
    assert.match(s, /if \(res\?\.error\) toast\.show/);
    assert.match(s, /your plan switches once it is paid/);
    assert.match(s, /data-sub-checkout/);
});

test("#6 cancel and refund are wired to the server", () => {
    const api = read("lib/api.js");
    assert.match(api, /\/payments\/\$\{id\}\/cancel/);
    assert.match(api, /\/admin\/payments\/\$\{id\}\/refund/);
    assert.match(api, /\/admin\/payments\/\$\{id\}\/review-done/);
    assert.match(read("components/lawyer/PaymentsPage.jsx"), /data-cancel-fee=\{p\.id\}/);
    const admin = read("components/admin/AdminPayments.jsx");
    assert.match(admin, /data-pay-refund/);
    assert.match(admin, /data-pay-review-done/);
    assert.match(read("components/admin/AdminBell.jsx"), /payment_needs_review/);
});

test("#7 quick review does not promise a charge", () => {
    const d = read("components/client/documents/DocsDrafts.jsx");
    assert.doesNotMatch(d, /due only if they accept/);
    assert.doesNotMatch(d, /shared or charged/);
});

test("#9 #10 #18 admin payments", async () => {
    const a = read("components/admin/AdminPayments.jsx");
    assert.match(a, /const STILL_OWED = new Set\(\["waiting", "failed"\]\);/);
    assert.match(a, /\/\^\[=\+\\-@\\t\\r\]\/\.test\(s\) \? `'\$\{s\}`/);
    assert.match(a, /"\\uFEFF" \+ csvText/);
    assert.match(a, /timeZone: "Asia\/Karachi"/);
    assert.doesNotMatch(a, /no 5% fee saved|"5% of fees/);
    const d = read("components/admin/AdminDashboard.jsx");
    assert.match(d, /adminListPayments\(\{ days: 365 \}\)/);
    assert.match(d, /p\.kind === "subscription" \? "Lawyer plan" : "Fee"/);
});

test("#16 #17 #19 lawyer Raise fee and rows", () => {
    const p = read("components/lawyer/PaymentsPage.jsx");
    assert.match(p, /if \(!caseId && cases\[0\]\?\._id\) setCaseId\(cases\[0\]\._id\)/);
    assert.match(p, /request_id: requestId\.current/);
    assert.match(p, /engagements === null/);
    assert.match(p, /maxLength=\{500\}/);
    assert.match(p, /formatPkt\(p\.paid_at \|\| p\.created_at/);
    assert.match(read("components/client/ModChatbot.jsx"), /limit: \(u && u\.limit\) \|\| null/);
});
