/* Agreement QA, second pass (2026-12-09/10), the screens' side.
 * F1 client Request changes keeps to the server's 120 / 600 limits.
 * F2 a revision / amendment cannot add or change signers.
 * F3 a deep-linked agreement opens once (the address is cleared on close).
 * F4 lawyer list says when it could not load.
 * F5 an open agreement is re-read on others' actions and a refused signature.
 * F7 lawyer dashboard "waiting on others" leaves expired ones out.
 * #12 the sender withdraws; an expired one can be sent again.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const client = read("components/client/ModAgreements.jsx");
const lawyer = read("components/lawyer/AgreementsPage.jsx");

test("F1 change rows use the server's limits", () => {
    assert.match(client, /placeholder="Clause \(optional\)" value=\{r\.clause\} maxLength=\{120\}/);
    assert.match(client, /placeholder="What should change" value=\{r\.request\} maxLength=\{600\}/);
});

test("F2 a follow-up keeps its signers", () => {
    assert.match(client, /data-signers-locked/);
    assert.match(client, /\{!followup && signers\.length < MAX_SIGNERS && \(/);
    assert.match(client, /placeholder="signer@example\.com" readOnly=\{!!followup\}/);
});

test("F3 closing clears the agreement link", () => {
    assert.match(client, /const closeView = \(\) => \{\s*onFocusClear\?\.\(\);/);
    assert.match(client, /u\.searchParams\.delete\("agreement"\)/);
});

test("F4/F5 lawyer list errors are said; the open agreement is re-read", () => {
    assert.match(lawyer, /data-agreements-error/);
    assert.match(lawyer, /refreshActiveRef\.current\?\.\(n\?\.payload\?\.agreement_id\)/);
    assert.match(lawyer, /refreshActiveRef\.current\?\.\(active\.id\)/);
    assert.match(client, /await refreshOpen\(viewing\.id\); return; \}/);
});

test("F7 and #12", () => {
    const dash = read("components/lawyer/DashboardPage.jsx");
    assert.equal((dash.match(/a\.status === "pending" && !a\.expired && !onMe\(a\)/g) || []).length, 2);
    assert.match(client, /data-withdraw-agreement/);
    assert.match(client, /data-resend-expired/);
    const api = read("lib/api.js");
    assert.match(api, /export async function withdrawAgreement\(agreement_id, reason = null\)/);
});
