/* Document QA, second pass (2026-12-09), the screens' side.
 * F1 lawyer: unsent edits survive a bell switch / reload (confirm + beforeunload).
 * F2 client: the send form is per document and version; only a listed lawyer.
 * F5 client: document lists re-read on document / review notices.
 * F6 client: a deep-linked review request follows its own cancel / delete.
 * #6 client: the lawyer who returned a quick review is offered to send back to.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("F1 the lawyer's edits are guarded", () => {
    const s = read("components/lawyer/DocumentsPage.jsx");
    assert.match(s, /window\.addEventListener\("beforeunload", warn\)/);
    assert.match(s, /if \(reviewEditsUnsent && typeof window !== "undefined" && !window\.confirm\(DISCARD_EDITS\)\) return;/);
});

test("F2 the send form resets per document/version and needs a listed lawyer", () => {
    const s = read("components/client/documents/DocsDrafts.jsx");
    assert.match(s, /setSendForm\(\{ lawyerId: null, urgency: "normal", note: "", confirmed: false \}\);\s*\}, \[workspace\?\.document_id, workspace\?\.base_version\]\);/);
    assert.match(s, /shownLawyers\.some\(l => l\.id === sendForm\.lawyerId\)/);
});

test("#6 the returning quick reviewer is offered", () => {
    const s = read("components/client/documents/DocsDrafts.jsx");
    assert.match(s, /detail\?\.review_status === "returned"/);
    assert.match(s, /r\.status === "completed" && r\.closed_at/);
});

test("F5/F6 lists and the focused request refresh", () => {
    const h = read("lib/useMyDocuments.js");
    assert.match(h, /import \{ onNotification \} from "\.\/notificationTarget\.js";/);
    assert.match(h, /ty\.startsWith\("document_"\) \|\| ty\.startsWith\("quick_review_"\)/);
    const p = read("components/client/documents/ReviewRequestsPanel.jsx");
    assert.match(p, /refocus\(request, kind === "delete"\)/);
    assert.match(p, /\}, \[focusId, focusInvalid, focusSeq\]\);/);
});
