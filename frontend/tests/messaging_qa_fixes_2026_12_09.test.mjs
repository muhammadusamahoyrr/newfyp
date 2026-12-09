/* Messaging QA fixes (2026-12-09), the screens' side.
 * #5 the dock clears the bell by event; #6 a key per message; #9 reading a
 * thread reads its notices; #10 threads re-read after a reconnect; #11 a
 * failed read is said, not an empty thread; #12 merged by id; #13 current
 * lawyer and a divider; #18 read up to what was shown; #20 a message opens
 * Messages; #21 #22 drafts and refresh; #23 #24 #25 composer, links, buttons.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const client = read("components/client/ModTracking.jsx");
const lawyer = read("components/lawyer/CasesPage.jsx");
const thread = read("components/shared/AppointmentThread.jsx");
const dock = read("components/lawyer/ChatDock.jsx");

test("#5 #18 the dock reads up to what it showed and clears the bell by event", () => {
    assert.match(dock, /markThreadRead\(id, seen === "loaded" \? null : seen\)/);
    assert.match(dock, /new CustomEvent\("attorney:thread-read"/);
    assert.match(read("components/lawyer/App.jsx"), /addEventListener\("attorney:thread-read"/);
    assert.match(read("lib/api.js"), /export async function markThreadRead\(id, upTo = null\)/);
});

test("#6 both case composers send a key and reuse it on a retry", () => {
    assert.match(read("lib/api.js"), /export async function sendMessage\(caseId, text, clientKey = null\)/);
    assert.match(client, /apiSendMessage\(caseId, text, key\)/);
    assert.match(client, /apiSendMessage\(caseId, body, key\)/);
    assert.match(lawyer, /apiSendMessage\(caseId, text, key\)/);
});

test("#9 #10 #11 #12 client thread", () => {
    assert.match(client, /n\.rawType === "case_message" && n\.payload\?\.case_id === caseId/);
    assert.match(client, /n\.rawType === "appointment_message" && n\.payload\?\.appointment_id === appt\.id/);
    assert.match(client, /n\.type === "live_reconnected"/);
    assert.match(client, /Could not refresh — these messages may be out of date\./);
    assert.match(client, /const kept = prev\.filter\(m => m\.justSent && !ids\.has\(m\.id\)\);/);
});

test("#10 #11 #12 lawyer thread and shared appointment thread", async () => {
    assert.match(lawyer, /data-messages-error/);
    assert.match(lawyer, /if \(n\.type === "live_reconnected"\) \{ readMessages\(\); return; \}/);
    assert.match(thread, /if \(t === "live_reconnected"\) load\(\);/);
    const { mergeMessages } = await import("../src/components/lawyer/CasesPage.jsx");
    const prev = [{ _id: "a", created_at: "2026-12-01T10:00:00Z" }, { _id: "mine", created_at: "2026-12-01T10:05:00Z", _justSent: true }];
    // an older read that has not seen "mine" keeps it; a duplicate is one row
    assert.deepEqual(mergeMessages(prev, [{ _id: "a", created_at: "2026-12-01T10:00:00Z" }], true).map(m => m._id), ["a", "mine"]);
    assert.deepEqual(mergeMessages(prev, [{ _id: "mine", created_at: "2026-12-01T10:05:00Z" }]).map(m => m._id), ["a", "mine"]);
});

test("#13 #20 #21 #22", () => {
    assert.match(client, /Earlier messages, with a previous lawyer/);
    assert.match(client, /lawyerId: c\.lawyer_id \|\| null,/);
    assert.match(read("components/lawyer/App.jsx"), /sessionStorage\.setItem\("attorney:lawyer-case-tab", "messages"\)/);
    assert.match(thread, /data-thread-unsent/);
    assert.match(client, /refreshKey=\{appt\.status\}/);
    assert.match(read("components/lawyer/ClientsPage.jsx"), /m\.read_only \? "Read messages" : "Message"/);
});

test("#23 #24 #25 client composer, links, buttons", async () => {
    assert.match(client, /el\.scrollTop = el\.scrollHeight/);
    assert.doesNotMatch(client, /ref=\{endRef\}/);
    assert.match(client, /<textarea value=\{input\} maxLength=\{4000\} rows=\{2\}/);
    assert.match(client, /data-case-reply value=\{text\} maxLength=\{4000\}/);
    assert.match(client, /off=\{!hasLawyer && !closed\}/);
    assert.match(client, /quiet: t\.inputBg,/);
    assert.match(thread, /background: primary \? p\.primary : \(p\.quiet \|\| "transparent"\)/);
    const React = (await import("react")).default;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Linkified } = await import("../src/components/client/ModTracking.jsx");
    const html = renderToStaticMarkup(React.createElement("div", null, React.createElement(Linkified, { text: "see https://ex.pk/a and javascript:alert(1)" })));
    assert.match(html, /<a href="https:\/\/ex\.pk\/a" target="_blank" rel="noopener noreferrer"/);
    assert.doesNotMatch(html, /href="javascript/);
});
