/* A lawyer who finished onboarding but is not yet approved sees it on every
 * page (2026-12-10): before, the dashboard said nothing and it looked as if the
 * lawyer got in without admin permission. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
for (const n of ["window", "document", "navigator", "HTMLElement", "Node"]) {
    Object.defineProperty(globalThis, n, { value: dom.window[n], writable: true, configurable: true });
}
const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const h = React.createElement;
const mod = await import("../src/components/lawyer/KycPendingBanner.jsx");
const { default: KycPendingBanner, kycState, AWAITING_APPROVAL_PAGES } = mod;

const me = (lp) => ({ role: "lawyer", lawyer_profile: { bar_number: "PBC/123/2019", specializations: ["civil"], ...lp } });

test("pending, rejected, approved and not-onboarded states", () => {
    assert.deepEqual(kycState(me({ kyc_verified: false, kyc_status: "pending" })), { status: "pending", reason: null });
    assert.deepEqual(kycState(me({ kyc_verified: false, kyc_status: "rejected", kyc_rejection_reason: "Bar card unclear" })),
        { status: "rejected", reason: "Bar card unclear" });
    assert.equal(kycState(me({ kyc_verified: true, kyc_status: "approved" })), null);
    assert.equal(kycState({ lawyer_profile: { specializations: [] } }), null);   // onboarding not done
    assert.equal(kycState(null), null);
});

test("the pending banner says clients cannot reach the lawyer yet", () => {
    const html = renderToStaticMarkup(h(KycPendingBanner, { kyc: { status: "pending", reason: null } }));
    assert.match(html, /waiting for admin approval/);
    assert.match(html, /clients can&#x27;t find, book or hire you/);
    assert.doesNotMatch(html, /Open Settings/);
});

test("the rejected banner shows the reason and a way to fix it", () => {
    let opened = false;
    const html = renderToStaticMarkup(h(KycPendingBanner, { kyc: { status: "rejected", reason: "Bar card unclear" },
        onOpenSettings: () => { opened = true; } }));
    assert.match(html, /not approved/);
    assert.match(html, /Bar card unclear/);
    assert.match(html, /Open Settings/);
    assert.equal(opened, false);
});

test("nothing renders when approved", () => {
    assert.equal(renderToStaticMarkup(h(KycPendingBanner, { kyc: null })), "");
});

test("client-facing pages are marked; tools are not", () => {
    for (const p of ["appointments", "cases", "clients", "agreements"]) assert.ok(AWAITING_APPROVAL_PAGES.has(p));
    for (const p of ["dashboard", "ai-legal", "doc-automation", "caselaw"]) assert.ok(!AWAITING_APPROVAL_PAGES.has(p));
});

test("the shell shows the banner and passes the locks to the sidebar", () => {
    const app = readFileSync(new URL("../src/components/lawyer/App.jsx", import.meta.url), "utf8");
    assert.match(app, /<KycPendingBanner kyc=\{kyc\}/);
    assert.match(app, /waitingIds=\{kyc && page !== "onboarding" \? AWAITING_APPROVAL_PAGES : null\}/);
    assert.match(app, /setKyc\(kycState\(data\)\)/);
    const layout = readFileSync(new URL("../src/components/lawyer/layout.jsx", import.meta.url), "utf8");
    assert.match(layout, /data-awaiting-approval=/);
    assert.match(layout, /<WaitCtx.Provider value=\{waitingIds\}>/);
});
