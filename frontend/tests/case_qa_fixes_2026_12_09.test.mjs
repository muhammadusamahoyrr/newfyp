/* Case QA fixes (2026-12-09), the screens' side.
 * Lawyer: #3 one-sided completion once proposed; #4 Record outcome only once
 * the hearing's day has come; #6 close a walk-in case; #12 hearing dates from
 * today; #13 walk-in wording; #14 walk-in court details; #15 Raise fee lists
 * every billable case; #16 untimed hearings stay untimed; #20 task toggle
 * guard, client count by account, messages with day + PKT, overdue "+".
 * Client: #5 the page follows the client's own hire-request action; #8 a failed
 * engagements read is "checking", re-read with the to-dos; #9 fees due on an
 * ended case stay on the Overview; #10 paid = this engagement's professional
 * fees on both screens; #18 receipt errors said, failed fees are due; #19 PKT.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const cases = read("components/lawyer/CasesPage.jsx");
const tracking = read("components/client/ModTracking.jsx");
const overview = read("components/client/ModOverview.jsx");
const hire = read("components/client/HireRequests.jsx");

test("#3 the lawyer completes one-sided once completion is proposed", () => {
    assert.match(cases, /const oneSided = req\.completion_proposed_by === "lawyer";/);
    assert.match(cases, /completeEngagement\(req\.id, \{ note: note\.trim\(\) \|\| null, one_sided: oneSided \}\)/);
    assert.match(cases, /"Complete without client"/);
    assert.match(cases, /data-completion-waiting/);
});

test("#4 Record outcome only once the hearing's day has come", () => {
    assert.match(cases, /\{d !== null && d <= 0 && <button type="button" className="cw-btn" onClick=\{\(\) => onRecord\(nextHearing\)\}>Record outcome<\/button>\}/);
    assert.match(cases, /!readOnly && d !== null && d <= 0 && <button type="button" className="cw-btn sm" onClick=\{\(\) => onRecord\(h\)\}>Record outcome<\/button>/);
});

test("#6 #14 a walk-in case shows its court and can be closed", async () => {
    assert.match(cases, /data-close-walkin onClick=\{closeWalkIn\}/);
    assert.match(cases, /apiCloseWalkIn\(realId, \{ note: note\.trim\(\) \|\| null \}\)/);
    assert.match(cases, /courtCaseNumber: c\.court_case_number \|\| ""/);
    assert.match(read("lib/api.js"), /\/cases\/\$\{case_id\}\/close-walk-in/);
});

test("#12 every hearing date box starts today", () => {
    assert.equal((cases.match(/type="date" min=\{pktToday\(\)\}/g) || []).length, 5);
    assert.match(cases, /placeholder=\{placeholder\} maxLength=\{maxLength\} min=\{min\}/);
});

test("#13 walk-in cases are not told the client was notified", () => {
    assert.match(cases, /\$\{c\.walkIn \? "" : " — the client has been notified"\}/);
    assert.match(cases, /c\.walkIn \? "✅ Hearing scheduled" : "✅ Hearing scheduled — the client can see it"/);
    assert.match(cases, /c\.walkIn \? "Record outcome" : "Record & Notify Client"/);
});

test("#15 Raise fee lists every case with a client to bill", () => {
    const pay = read("components/lawyer/PaymentsPage.jsx");
    assert.match(pay, /listAllCases\(listCases\)/);
    // Payment QA (2026-12-09) later also left out closed cases.
    assert.match(pay, /rows\.filter\(c => !c\.walk_in && c\.client_id[ )&]/);
});

test("#16 a hearing with no time stays without one", () => {
    assert.match(cases, /time: h\.time \|\| "",/);
    assert.match(cases, /time: rsForm\.time \|\| null/);
    assert.match(cases, /const fmtTime = \(t\) => \(t \? fmtClock\(t\) : "time not set"\);/);
});

test("#20 lawyer small fixes", () => {
    assert.match(cases, /if \(toggling\.current\.has\(task\._id\)\) return;/);
    assert.match(cases, /cases\.filter\(x => x\.clientId === c\.clientId\)\.length/);
    assert.match(cases, /timeZone: "Asia\/Karachi" \}\) : "";/);
    assert.match(read("components/lawyer/DashboardPage.jsx"), /set\(setTasksPartial\)\(working\.length > 12\)/);
});

test("#5 the client's own hire-request action updates the whole case page", () => {
    assert.match(hire, /broadcastNotification\(\{ type: "engagement_changed_here"/);
    assert.equal((hire.match(/announce\(\{|announce\(e\)/g) || []).length, 3, "withdraw, accept, and the note actions");
    assert.match(hire, /if \(engBusy\) return;/);
});

test("#8 #9 Overview: unknown engagements are 'checking'; fees due on ended cases stay", () => {
    assert.match(overview, /todoSrc\.state !== "ready" \|\| engState !== "ready"/);
    assert.match(overview, /\}, \[todoSeq\]\);\r?\n/);
    assert.match(overview, /cases\.filter\(c => !isDraftCase\(c\) && isEndedCase\(c\)\)\.flatMap/);
});

test("#10 #18 #19 client payments and dates", async () => {
    assert.equal((tracking.match(/String\(p\.engagement_id\) === String\(engagement\.id\)/g) || []).length, 2);
    assert.match(tracking, /data-receipt=\{p\.id\}/);
    // Payment QA (2026-12-09) shows the problem on every payment row.
    assert.match(tracking, /\{payErr\(p\)\}/);
    assert.match(tracking, /month: "short", day: "numeric", timeZone: "Asia\/Karachi"/);
    assert.match(read("lib/caseUpdates.js"), /p\.status === "failed"\)\.reduce/);
});
