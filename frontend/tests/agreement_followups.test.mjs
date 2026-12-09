/* Request changes / amendments (2026-12-08): the lawyer's read-only strip
 * says where an agreement came from, what was asked and what followed it. */
import test from "node:test";
import assert from "node:assert/strict";

const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const { FollowupStrip } = await import("../src/components/lawyer/AgreementsPage.jsx");

const T = { border: "#333", surface: "#111", text: "#eee" };
const html = (doc) => renderToStaticMarkup(React.createElement(FollowupStrip, { doc, T, onOpen: () => {} }));

test("nothing to say, nothing shown", () => {
    assert.equal(html({ followups: [], amendments: [] }), "");
});

test("requested changes are listed with their clause", () => {
    const out = html({ declined: { kind: "changes_requested", by_name: "Adv Imran", reason: "Otherwise fine.",
        changes: [{ clause: "Clause 2", request: "Fee should be PKR 35,000." }] } });
    assert.match(out, /Adv Imran asked for changes/);
    assert.match(out, /Clause 2: <\/b>Fee should be PKR 35,000\./);
});

test("a plain decline is not shown as a change request", () => {
    // 2026-12-09: it IS shown -- who declined and why -- but as a decline.
    const out = html({ declined: { kind: "declined", by_name: "X", reason: "Fee too high", changes: [] } });
    assert.doesNotMatch(out, /asked for changes/);
    assert.match(out, /data-declined-reason/);
    assert.match(out, /Declined by X/);
    assert.match(out, /Fee too high/);
});

test("amendment requests show whether the author has answered", () => {
    const out = html({ amendments: [
        { id: "a", by_name: "Adv Imran", status: "open", changes: [{ request: "Add a refund clause." }] },
        { id: "b", by_name: "Adv Imran", status: "answered", changes: [{ request: "Change the date." }] },
    ] });
    // 2026-12-09: an open one says what comes next, not "waiting for the
    // author" (a lawyer author cannot write one in the app).
    assert.match(out, /open — the amendment comes as a new agreement to sign/);
    assert.match(out, /answered/);
});

test("links back to the source and on to what followed", () => {
    const out = html({ derivedFrom: { agreement_id: "src", kind: "amend", title: "Fee agreement" },
        followups: [{ agreement_id: "new", kind: "amend", title: "Amendment to Fee agreement" }] });
    assert.match(out, /Amends <button[^>]*>Fee agreement<\/button>/);
    assert.match(out, /Amended by <button[^>]*>Amendment to Fee agreement<\/button>/);
});
