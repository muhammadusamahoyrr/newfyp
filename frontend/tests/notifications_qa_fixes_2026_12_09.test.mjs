/* Notifications QA fixes (2026-12-09), the screens' side.
 * #5 #6 #17 clicks go somewhere; #9 one preference save at a time; #12 read
 * in another tab; #13 catch-up on the first open; #14 failed writes put the
 * row back; #15 admin bell re-keys the page; #16 PKT; #19 ChatDock clears the
 * bell; #25 icons, filled buttons, clickable feed.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as nt from "../src/lib/notificationTarget.js";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("#5 #17 lawyer clicks land on something real", () => {
    assert.deepEqual(nt.lawyerNotificationTarget("engagement_requested", { case_id: "c", engagement_id: "e" }),
        { page: "cases", caseId: null, requestId: "e" });
    assert.deepEqual(nt.lawyerNotificationTarget("engagement_terminated", { case_id: "c" }), { page: "cases", caseId: null });
    assert.deepEqual(nt.lawyerNotificationTarget("review_request_submitted", { review_request_id: "r1" }),
        { page: "review-queue", caseId: null, reviewRequestId: "r1" });
    assert.deepEqual(nt.lawyerNotificationTarget("reminder_due", { case_id: "c" }), { page: "cases", caseId: "c" });
    assert.deepEqual(nt.lawyerNotificationTarget("reminder_due", {}), { page: "settings", caseId: null });
    assert.equal(nt.lawyerNotificationTarget("subscription_activated").page, "settings");
    assert.deepEqual(nt.lawyerNotificationTarget("hearing_rescheduled", { case_id: "c" }), { page: "cases", caseId: "c" });
    const app = read("components/lawyer/App.jsx");
    assert.match(app, /new CustomEvent\("attorney:open-request"/);
    assert.match(app, /\?request=\$\{encodeURIComponent\(target\.reviewRequestId\)\}/);
});

test("#6 client clicks land on something real; only app paths are followed", () => {
    assert.equal(nt.clientNotificationTarget("dispute_triage", { route: "/lawyers" }), "/lawyers");
    assert.equal(nt.clientNotificationTarget("dispute_triage", { route: "https://evil.example" }), "/dashboard");
    assert.equal(nt.clientNotificationTarget("dispute_triage", { route: "//evil.example" }), "/dashboard");
    assert.equal(nt.clientNotificationTarget("reminder_due", {}), "/profile");
    assert.match(nt.clientNotificationTarget("reminder_due", { case_id: "c1" }), /\/tracking\?case=c1/);
    assert.match(nt.clientNotificationTarget("hearing_cancelled", { case_id: "c1" }), /tab=timeline/);
    assert.equal(nt.notificationCategory("hearing_cancelled"), "hearing");
    assert.equal(nt.notificationCategory("reminder_due"), "reminder");
});

test("#9 #14 preferences: one save at a time, a failure is said", () => {
    const s = read("components/shared/NotificationSettings.jsx");
    assert.match(s, /if \(savingCat\) return;/);
    assert.match(s, /disabled=\{!!savingCat\}/);
    assert.match(s, /data-prefs-save-error/);
});

test("#12 #13 #14 every bell hears reads, catches up, and puts back failures", () => {
    for (const p of ["components/shared/CaseContext.jsx", "components/admin/AdminBell.jsx", "components/lawyer/App.jsx"]) {
        const s = read(p);
        assert.match(s, /type === ["']notifications_read["']/, p);
        assert.match(s, /unread: true|done: false/, p);
    }
    assert.match(read("components/shared/CaseContext.jsx"), /const mergeNotifications = /);
    assert.match(read("lib/api.js"), /export async function markAllNotificationsRead\(before = null\)/);
});

test("#15 #16 #19 #25", () => {
    assert.match(read("components/admin/AdminApp.jsx"), /\$\{navArgs\?\.seq \|\| ''\}/);
    assert.match(read("components/shared/CaseContext.jsx"), /timeZone: "Asia\/Karachi",\s*\}\)\.format\(parsed\) \+ " PKT"/);
    // Messaging QA 2026-12-09: an event, because the dock sits outside the
    // app's notification context (the context call never ran).
    assert.match(read("components/lawyer/ChatDock.jsx"), /new CustomEvent\("attorney:thread-read"/);
    assert.match(read("components/lawyer/App.jsx"), /addEventListener\("attorney:thread-read"/);
    const dash = read("components/client/Dashboard.jsx");
    assert.match(dash, /typeIcon\[notificationCategory\(n\.rawType \|\| n\.type\)\]/);
    assert.match(dash, /data-mark-all-read style=\{\{[^}]*background: t\.primary,/);
    const ov = read("components/client/ModOverview.jsx");
    assert.match(ov, /data-feed-row=\{n\.id\}/);
    assert.match(ov, /className="ov-btn sm tl" data-see-all-updates/);
});
