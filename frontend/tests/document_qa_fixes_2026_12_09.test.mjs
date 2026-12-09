/* Document QA fixes (2026-12-09), the screens' side.
 * #2 the open client page re-reads the workspace when the lawyer decides;
 * #4 the lawyer inbox reads the whole tab and orders it; a notice opens All;
 * #7 a template with no fields can be drafted; #9 keys follow the whole
 * request; #10 draft delete asks and says failures; #11 leaving the review
 * editor asks; #12 a failed translation is an issue, not text; #14 badges and
 * History follow; #15 a failed "Turn off" is said; #17 no Send while a quick
 * review waits; #18 Urdu PDF .pdf + case; #19 Word export escaping; #20 Edit
 * only where editable.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const drafts = read("components/client/documents/DocsDrafts.jsx");
const inbox = read("components/lawyer/DocumentsPage.jsx");
const auto = read("components/lawyer/DocAutomationPage.jsx");

test("#2 #14 the client page re-reads the workspace when the lawyer decides", () => {
    assert.match(drafts, /if \(r\?\.data && r\.data\.review_status !== "submitted"\) \{\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*await loadWorkspace\(docId\);\s*docs\.reload\(\);/);
    assert.match(drafts, /Edits you hadn't saved were made on an older version/);
});

test("#4 the inbox reads the whole tab and orders decided rows newest first", async () => {
    assert.match(inbox, /const QUEUE_CAP = 500;/);
    assert.match(inbox, /while \(!after && cursor && rows\.length < QUEUE_CAP\)/);
    assert.match(inbox, /else changeTabRef\.current\("All"\);/);
    const { workOrder } = await import("../src/components/lawyer/DocumentsPage.jsx");
    const rows = workOrder([
        { id: "old", status: "Approved", decidedAt: "2026-11-01T10:00:00Z" },
        { id: "new", status: "Returned", decidedAt: "2026-12-01T10:00:00Z" },
        { id: "p", status: "Pending Review", submittedAt: "2026-12-02T10:00:00Z" },
    ]);
    assert.deepEqual(rows.map(r => r.id), ["p", "new", "old"]);
});

test("#7 a template with no details to fill can be drafted", () => {
    assert.match(read("components/client/ModDocuments.jsx"), /if \(!Object\.keys\(fields\)\.length && own\.size\)/);
});

test("#9 #12 #18 #19 lawyer drafting", () => {
    assert.match(auto, /const publishIntent = JSON\.stringify\(\[bodyHtml, docTitle, caseId \|\| null\]\);/);
    assert.match(auto, /const urduIntent = JSON\.stringify\(\[urduText, urduMeta\.title_ur, urduMeta\.court_ur, caseId \|\| null\]\);/);
    assert.doesNotMatch(auto, /setUrduText\("Translation failed/);
    assert.match(auto, /pleading-urdu"\}\.pdf`/);
    assert.match(auto, /case_id: caseId \|\| null/);
    assert.match(auto, /\.replace\(\/\[&<>"\]\/g/);
    assert.match(read("lib/api.js"), /caseId: case_id \|\| null,\s+\/\/ on the case it was written under/);
});

test("#10 draft delete is confirmed and a failure is said", () => {
    assert.match(auto, /window\.confirm\(`Delete the draft/);
    assert.match(auto, /setDraftIssue\(error\.message/);
    assert.match(read("components/lawyer/DraftingHome.jsx"), /data-draft-issue/);
});

test("#11 leaving the review editor with edits asks", () => {
    assert.match(inbox, /onBack=\{leaving\(onBack\)\}/);
    assert.match(inbox, /<NextDocButton next=\{guardedNext\} \/>/);
});

test("#14 #15 #17 #20", () => {
    assert.match(read("components/lawyer/App.jsx"), /ty\.startsWith\("document_"\) \|\| ty\.startsWith\("quick_review_"\)/);
    assert.match(read("components/client/documents/ShareLinkDialog.jsx"), /The link could not be turned off/);
    // #17: while a quick review waits, "Review requested" opens the waiting
    // view (cancel there); the send panel then lists no lawyers to send to.
    assert.match(drafts, /\{openReq \? pendingView : \(<>/);
    assert.match(drafts, /\{hasLawyer && !openReq && \(/);
    assert.match(inbox, /&& doc\.textEditable !== false;/);
});
