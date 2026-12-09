/* Appointment QA, second pass (2026-12-09), the screens' side.
 * F1 client: a case meeting with the hired lawyer reads that hire (no "Hire").
 * F2 client: the hub's re-read also refreshes Overview's shared list.
 * F3 client: the hub reads further pages so its counts cover every row.
 * F4 lawyer: one answer per move proposal (double click guarded).
 * Also: a refused decline/cancel re-reads the list; the video window follows
 * a moved time.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const lawyer = read("components/lawyer/AppointmentsPage.jsx");
const tracking = read("components/client/ModTracking.jsx");
const video = read("components/shared/VideoJoin.jsx");

test("F1 a case meeting finds the hire of its case", () => {
    assert.match(tracking, /const k = `case:\$\{e\.case_id\}:\$\{e\.lawyer_id\}`/);
    assert.match(tracking, /a\.case_meeting && a\.case_id \? engByAppt\[`case:\$\{a\.case_id\}:\$\{a\.lawyer_id\}`\]/);
    assert.doesNotMatch(tracking, /engByAppt\[(appt|a|opened|hireFor)\.id\] \|\| null/);
    assert.match(tracking, /NEXT_STEP_STATES\.has\(engFor\(a\)\?\.status/);
});

test("F2/F3 the hub reads every page (to a cap) and refreshes the shared list", () => {
    assert.match(tracking, /const APPT_AUTO_PAGES = 8;/);
    assert.match(tracking, /for \(let p = 2; p <= Math\.min\(pages, APPT_AUTO_PAGES\); p\+\+\)/);
    assert.match(tracking, /setApiAppointments\(all\);\s*Promise\.resolve\(\)\.then\(\(\) => refreshShared\.current\?\.\(\)\)/);
    assert.match(tracking, /setApptPage\(lastPage\)/);
});

test("F4 a move proposal is answered once", () => {
    assert.match(lawyer, /if \(proposalInFlight\.current\) return;/);
    assert.match(lawyer, /finally \{ proposalInFlight\.current = false; \}/);
});

test("a refused decline re-reads the list; video follows a moved time", () => {
    assert.match(lawyer, /if \(\[404, 409\]\.includes\(status\)\) \{ reload\(\);/);
    assert.match(video, /\}, \[apptId, eligible, scheduledAt\]\);/);
    assert.match(tracking, /<VideoJoin [^>]*scheduledAt=\{appt\.scheduled_at\}/);
    assert.match(lawyer, /<VideoJoin apptId=\{apt\.id\} scheduledAt=/);
});
