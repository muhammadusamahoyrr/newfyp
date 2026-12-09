/* Review QA fixes (2026-12-09), the screens' side.
 * Ratings: no pre-filled stars, a privacy note and a limit, every review
 * reachable, the client can withdraw theirs, the lawyer reads and reports,
 * support hides. Document reviews: no quick review offered where the server
 * refuses it; a 409 re-reads; "accepting" is waiting; the lawyer's list
 * expires and refreshes; decline asks; the badge counts quick requests;
 * deep links reach an open page.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const lawyers = read("components/client/ModLawyers.jsx");

test("client review form", () => {
    assert.match(lawyers, /const \[reviewStars, setReviewStars\] = useState\(0\);/);
    assert.doesNotMatch(lawyers, /setReviewStars\(5\)/);
    assert.match(lawyers, /disabled=\{reviewSubmitting \|\| reviewStars < 1\}/);
    assert.match(lawyers, /data-review-privacy/);
    assert.match(lawyers, /maxLength=\{1000\}/);
    assert.match(lawyers, /data-more-reviews/);
    assert.match(lawyers, /data-remove-review/);
    assert.doesNotMatch(lawyers, /\.mlp-outline\{[^}]*background:transparent/);
});

test("lawyer reads and reports; support hides", () => {
    assert.match(read("components/lawyer/ProfilePage.jsx"), /function MyReviews\(\)/);
    assert.match(read("components/lawyer/ProfilePage.jsx"), /reportLawyerReview\(r\.id, reason\.trim\(\)\)/);
    assert.match(read("components/admin/AdminDisputes.jsx"), /<ReportedReviews t=\{t\} \/>/);
    assert.match(read("lib/api.js"), /\/admin\/reviews\/\$\{encodeURIComponent\(review_id\)\}\/moderate/);
});

test("document reviews", () => {
    const drafts = read("components/client/documents/DocsDrafts.jsx");
    assert.match(drafts, /hasLawyer \? \(docCaseId \? null : reviewersSection\)/);
    assert.match(drafts, /r\.status === "requested" \|\| r\.status === "accepting"/);
    assert.match(drafts, /if \(workspace\?\.document_id\) loadQuickReqs\(workspace\.document_id\);\s*return setQrIssue/);
    const inbox = read("components/lawyer/DocumentsPage.jsx");
    assert.match(inbox, /data-quick-expired/);
    assert.match(inbox, /setInterval\(loadQuick, 60000\)/);
    assert.match(inbox, /window\.confirm\(`Decline \$\{r\.client_name/);
    assert.match(read("components/lawyer/App.jsx"), /Promise\.resolve\(quickReviewInbox\(\)\)/);
    assert.match(read("components/lawyer/ReviewQueuePage.jsx"), /addEventListener\("attorney:open-review-request"/);
    assert.match(read("components/client/ModDocuments.jsx"), /addEventListener\("aai:open-review-request"/);
});
