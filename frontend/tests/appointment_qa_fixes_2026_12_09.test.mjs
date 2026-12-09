/* Appointment QA fixes (2026-12-09), the screens' side.
 * #1 lawyer: no Cancel once a meeting has started; "I couldn't attend" /
 *    "It didn't take place" open from the start.
 * #2 lawyer: the clash check reads the diary for the pending requests' days in
 *    any view; Accept sends allow_clash only when "accept anyway" is ticked; a
 *    clash only the server saw comes back into the dialog.
 * #3 lawyer: hearings held as the server holds them (180 min, untimed = day,
 *    held / closed-case hearings ignored).
 * #4 client: passed suggested times can't be picked; the to-do only while one
 *    can still be taken.
 * #14 client: no promise of the lawyer's number.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const lawyer = read("components/lawyer/AppointmentsPage.jsx");
const tracking = read("components/client/ModTracking.jsx");

test("#1 the lawyer is not offered Cancel once a meeting has started", () => {
    assert.match(lawyer, /if \(apt\.status === "Upcoming" && !started\(apt, now\)\) buttons\.push\(btn\("Cancel"/);
    const card = lawyer.indexOf('aria-label="Cancel appointment"');
    assert.match(lawyer.slice(card - 200, card), /\{!started\(apt, now\) && \(/);
    assert.match(lawyer, /disabled=\{k === "no_show" \? !canNoShow : k === "held" \? early : false\}/);
});

test("#2 the clash check reads the pending days' diary in any view", () => {
    assert.match(lawyer, /const \[reqDiary, setReqDiary\] = useState\(\[\]\)/);
    assert.match(lawyer, /listLawyerEvents\(pktRange\(first, last\)\)/);
    assert.match(lawyer, /const clashDays = calendarDays\(calItems, clashDiary, hearings\.filter\(h => !h\.held && !h\.closed\)\)/);
    assert.match(lawyer, /return \(clashDays\.get\(day\) \|\| \[\]\)\.filter/);
});

test("#2 Accept sends allow_clash only when ticked, and a server clash returns to the dialog", async () => {
    assert.match(lawyer, /\.\.\.\(opts\.allowClash \? \{ allow_clash: true \} : \{\}\)/);
    assert.match(lawyer, /onConfirm\(video && trimmed \? trimmed : null, \{ allowClash: hasClash && ack \}\)/);
    assert.match(lawyer, /if \(r\?\.clash\) \{ setServerClash\(r\.clash\); setAck\(false\); \}/);
    assert.match(lawyer, /return \{ clash: errMsg \}/);
    const api = read("lib/api.js");
    assert.match(api, /\.\.\.\(allow_clash \? \{ allow_clash: true \} : \{\}\)/);
});

test("#3 hearings are held as the server holds them", () => {
    assert.match(lawyer, /untimed: !h\.time, closed: c\.status === "closed" \|\| c\.status === "dismissed"/);
    assert.match(lawyer, /en = st \+ 180 \* 60000;/);
    assert.match(lawyer, /en = st \+ 24 \* 3600000;/);
});

test("#4 passed suggestions are struck out and the to-do needs one still open", async () => {
    assert.match(tracking, /disabled=\{Boolean\(busy\) \|\| passed\(o\)\}/);
    assert.match(tracking, /All the suggested times have passed/);
    const { appointmentTodos } = await import("../src/lib/caseTodos.js");
    const past = new Date(Date.now() - 3600e3).toISOString();
    const future = new Date(Date.now() + 86400e3).toISOString();
    const base = { id: "a1", case_id: null, status: "pending", lawyer_name: "Adv X" };
    assert.equal(appointmentTodos({ appointments: [{ ...base, time_suggestion: { options: [past] } }] }).length, 0);
    assert.equal(appointmentTodos({ appointments: [{ ...base, time_suggestion: { options: [past, future] } }] }).length, 1);
});

test("#14 the client is not promised the lawyer's number", () => {
    assert.doesNotMatch(tracking, /The lawyer's number appears here once they confirm/);
});

test("#16 B the client can report a lawyer's recorded outcome", () => {
    assert.match(tracking, /appt\.status === "cancelled" && \["lawyer_no_show", "did_not_take_place"\]\.includes\(appt\.outcome_code\)/);
    assert.match(tracking, /return "incorrect_outcome";/);
    assert.match(tracking, /incorrect_outcome:\s*\n\s*"Tell us what happened\. Your lawyer recorded that the consultation "/);
});

test("#16 C support sees what the record shows, including the video", () => {
    const admin = read("components/admin/AdminDisputes.jsx");
    assert.match(admin, /incorrect_outcome: 'Client disputes the outcome the lawyer recorded'/);
    assert.match(admin, /\{dispute\.evidence && <Evidence ev=\{dispute\.evidence\} \/>\}/);
    assert.match(admin, /The in-app video shows both the lawyer and the client in the call\./);
});

test("#6 the lawyer's Appointments badge is the server's waiting count", () => {
    const app = read("components/lawyer/App.jsx");
    assert.match(app, /const unreadAppts = apptRequests;/);
    assert.match(app, /setApptRequests\(error \|\| !data \? 0 : Number\(data\.appointment_requests\) \|\| 0\)/);
    assert.match(app, /window\.addEventListener\("attorney:appointments-changed", read\)/);
    assert.match(lawyer, /window\.dispatchEvent\(new Event\("attorney:appointments-changed"\)\)/);
    assert.match(read("components/lawyer/DashboardPage.jsx"), /`\$\{toAnswer\} still to answer`/);
});

test("#7 the Today card counts only accepted meetings", () => {
    assert.match(lawyer, /!DID_NOT_HAPPEN\.has\(a\.status\) && a\.status !== "Pending"\);/);
    assert.match(lawyer, /request\$\{todayRequests === 1 \? "" : "s"\} for today still to answer/);
});

test("#11 Accept all says why a single request was left out", () => {
    assert.match(lawyer, /not accepted: \$\{failedNames\[0\]\} — \$\{lastReason\}/);
});

test("#8 no Change time once a pending request's time has passed", () => {
    assert.match(tracking, /if \(appt\.scheduled_at && new Date\(appt\.scheduled_at\)\.getTime\(\) <= Date\.now\(\)\) return null;/);
});

test("#9 an appointment outside the loaded page is read on its own; Back clears the link", () => {
    assert.match(tracking, /apiGetAppointment\(openId\)\.then/);
    assert.match(tracking, /\|\| \(single\?\.id === openId && single\.appt \? single\.appt : null\)/);
    assert.match(tracking, /url\.searchParams\.delete\("appointment"\); url\.searchParams\.delete\("thread"\);/);
});

test("#10 Overview Needs you opens the appointment itself", () => {
    assert.match(read("components/client/ModOverview.jsx"), /t\.action === "appointment" && t\.id \? `\/appointments\?appointment=\$\{encodeURIComponent\(t\.id\)\}`/);
});

test("#12 the hub re-renders with the clock; Total is the server's", () => {
    assert.match(tracking, /setInterval\(\(\) => setClock\(c => c \+ 1\), 30000\)/);
    assert.match(tracking, /\["total", "Total", t\.textMuted, Number\.isInteger\(total\) \? total : appointments\.length, null\]/);
});

test("#13 the video opening time is Pakistan time", () => {
    const vj = read("components/shared/VideoJoin.jsx");
    assert.equal((vj.match(/timeZone: "Asia\/Karachi"/g) || []).length, 2);
    assert.doesNotMatch(vj, /toLocaleString\(\[\]/);
});
