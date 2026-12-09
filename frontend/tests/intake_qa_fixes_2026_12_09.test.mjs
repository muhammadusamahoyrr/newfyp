/* Intake QA fixes (2026-12-09), the screens' side.
 * #5 the lawyer sees the client's account and files; #7 a finished intake
 * whose case moved on is forgotten; #8 polling tells slow from failed; #9 a
 * draft link opens THAT draft; #10 hiring from a draft asks first; #11 the
 * outcome is saved early; #12 not legal advice, always; #24 print status;
 * #27 pre-upload checks; #28 dir=auto; #29 labels; #30 filled buttons.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const intake = read("components/client/ModIntake.jsx");

test("#5 the hired lawyer sees what the client told us", () => {
    const cases = read("components/lawyer/CasesPage.jsx");
    assert.match(cases, /data-terms-description/);
    assert.match(cases, /function ClientIntakeCard\(\{ caseId \}\)/);
    assert.match(cases, /downloadCaseIntakeEvidence\(caseId, f\.file_id, f\.filename\)/);
    assert.match(read("lib/api.js"), /\/cases\/\$\{encodeURIComponent\(caseId\)\}\/intake`/);
});

test("#7 #8 #9 resume, polling, one draft", () => {
    assert.match(intake, /if \(data\.completed && data\.case_status !== "draft"\) \{\s*scopedRemove\("aai-intake-token"\);/);
    assert.match(intake, /if \(now && !now\.converting && i >= 1\)/);
    assert.match(intake, /now\?\.completed \|\| now\?\.ocr_review_required/);
    assert.match(intake, /now && !now\.analysis_retrying/);
    assert.match(intake, /intakeForCase\(askedCase\)/);
    assert.match(read("components/client/ModOverview.jsx"), /go: `\/intake\?case=\$\{encodeURIComponent\(c\._id\)\}`/);
});

test("#10 hiring from a draft asks first", () => {
    for (const p of ["components/client/HireDialog.jsx", "components/client/ModLawyers.jsx"]) {
        assert.match(read(p), /window\.confirm\("Hiring opens your draft case as it is now/, p);
    }
});

test("#11 #12 #24 #27", () => {
    assert.match(intake, /if \(desiredOutcome\.trim\(\)\) \{\s*const r5 = await intakeSaveStep\(intakeToken, 5,/);
    assert.match(intake, /data-not-legal-advice/);
    assert.match(intake, /Status: \$\{esc\(statusLabel/);
    assert.doesNotMatch(intake, /Status: Ready/);
    assert.match(intake, /Too large — the limit is 10 MB per file\./);
});

test("#28 #29 #30 direction, labels, filled buttons", () => {
    assert.match(intake, /<textarea id="in-story-text" dir="auto"/);
    assert.match(intake, /<span dir="auto">\{q\}<\/span>/);
    assert.match(intake, /aria-label=\{`Remove \$\{ef\.filename \|\| "file"\}`\}/);
    for (const cls of ["in-file-x", "in-mode button", "in-seg button", "in-drop-btn", "in-cat2", "in-exports button"]) {
        const rule = intake.match(new RegExp(`\\[data-intake\\] \\.${cls.replace(" ", " ")}\\{[^}]*`))[0];
        assert.doesNotMatch(rule, /background:transparent/, cls);
    }
    assert.match(read("components/shared/shared.jsx"), /<button onClick=\{onClick\} disabled=\{disabled\}/);
});
