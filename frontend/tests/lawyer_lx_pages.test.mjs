/* Case law and Cause lists in the app's theme (2026-11-27).
 *
 * The two pages were restyled; these pin what a lawyer relies on: one search
 * box whose mode decides which lookup runs, an empty library that says so, and
 * a cause-list listing that shows its date, case and court.
 *
 * The real components are mounted against the API stub.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node",
                    "Event", "CustomEvent", "MutationObserver", "getComputedStyle", "sessionStorage", "localStorage"]) {
    define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { CaseLawPage } = await import("../src/components/lawyer/CaseLawPage.jsx");
const { CauselistPage } = await import("../src/components/lawyer/CauselistPage.jsx");
const { createElement: h } = React;

const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });
async function mount(Comp) {
    const container = dom.window.document.createElement("div");
    dom.window.document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(Comp)); });
    await settle();
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
async function press(el) {
    assert.ok(el, "control missing");
    await act(async () => { el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); });
    await settle();
}
async function type(el, value) {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(el, value);
    await act(async () => { el.dispatchEvent(new dom.window.Event("input", { bubbles: true })); });
}
const button = (root, text) => [...root.querySelectorAll("button")].find(b => b.textContent.trim() === text);

test("case law: an empty library says so instead of a blank page", async () => {
    api.__reset();
    api.__respond("citatorStats", { data: { judgments: 0, citation_edges: 0 } });
    const ui = await mount(CaseLawPage);
    assert.equal(ui.container.querySelector("[data-caselaw-empty]").getAttribute("data-caselaw-empty"), "library");
    assert.match(ui.container.querySelector("[data-caselaw-stats]").textContent, /0 judgments/);
    await ui.unmount();
});

test("case law: the mode tab decides which lookup the one box runs", async () => {
    api.__reset();
    api.__respond("citatorStats", { data: { judgments: 5, citation_edges: 9 } });
    api.__respond("citatorSearch", { data: [{ id: "j1", title: "Ali v. State", pdf_url: "https://x/1.pdf" }] });
    api.__respond("citatorCitedBy", { data: { citation: "PLD 2019 SC 675", count: 0, cited_by: [] } });
    const ui = await mount(CaseLawPage);
    const input = () => ui.container.querySelector("[data-caselaw] input");

    await type(input(), "bail in narcotics");
    await press(button(ui.container, "Search"));
    assert.equal(api.__calls("citatorSearch").length, 1);
    assert.match(ui.container.querySelector("[data-caselaw-results]").textContent, /Ali v\. State/);

    await press(button(ui.container, "Who cites this?"));
    await type(input(), "PLD 2019 SC 675");
    await press(button(ui.container, "Find citing judgments"));
    assert.equal(api.__calls("citatorCitedBy").length, 1);
    assert.equal(api.__calls("citatorCitedBy")[0].args[0], "PLD 2019 SC 675");
    assert.equal(api.__calls("citatorSearch").length, 1, "the citator ran a text search too");
    await ui.unmount();
});

test("cause lists: a listing shows its case and court, and a watch can be removed", async () => {
    api.__reset();
    api.__respond("listCauselistWatches", { data: [{ id: "w1", case_no: "39043/26", title_hint: "Fayyaz bail" }] });
    api.__respond("listCauselistEntries", { data: [{ id: "e1", case_no: "39043/26", title: "Fayyaz v. State",
        hearing_date: "2026-12-01", judge: "Mr. Justice A", court_room: "Court 4", seq: 12, list_type: "Main" }] });
    api.__respond("deleteCauselistWatch", { data: {} });
    const ui = await mount(CauselistPage);
    const row = ui.container.querySelector('[data-listing="e1"]');
    assert.ok(row, "the listing is not shown");
    assert.match(row.textContent, /39043\/26/);
    assert.match(row.textContent, /Court 4 · Seq #12/);
    assert.match(row.textContent, /Mr\. Justice A/);
    assert.equal(row.getAttribute("data-watch"), "w1", "the listing and its watch are not one row");
    await press(ui.container.querySelector('[aria-label="Stop watching 39043/26"]'));
    assert.equal(api.__calls("deleteCauselistWatch")[0].args[0], "w1");
    await ui.unmount();
});

/* 2026-11-28 (layout A): the paste box is folded until asked for, and the
 * watch bar sits first. */
test("cause lists: the paste box opens on 'Paste a list' and then scans the text", async () => {
    api.__reset();
    api.__respond("listCauselistWatches", { data: [] });
    api.__respond("listCauselistEntries", { data: [] });
    api.__respond("matchCauselistText", { data: [{ case_no: "39043/26", line: "12. 39043/26 Fayyaz v State" }] });
    const ui = await mount(CauselistPage);
    const paste = ui.container.querySelector("[data-paste]");
    assert.equal(paste.querySelector("textarea"), null, "the paste box is open before it was asked for");
    const first = ui.container.querySelector("[data-causelist] section");
    assert.ok(first.hasAttribute("data-watch-bar"), "the watch bar is not the first section");
    await press(button(paste, "Paste a list"));
    const box = paste.querySelector("textarea");
    assert.ok(box, "Paste a list did not open the box");
    Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value").set.call(box, "12. 39043/26 Fayyaz v State");
    await act(async () => { box.dispatchEvent(new dom.window.Event("input", { bubbles: true })); });
    await press(button(paste, "Find my cases"));
    assert.equal(api.__calls("matchCauselistText").length, 1);
    assert.match(paste.textContent, /1 match found/);
    await ui.unmount();
});

/* 2026-12-04 (layout B): ONE list, one row per watched case with its next
 * hearing; cases not listed yet sit last; extra dates fold under the row. */
test("cause lists: one row per watched case, soonest hearing first, not-listed last", async () => {
    api.__reset();
    api.__respond("listCauselistWatches", { data: [
        { id: "w0", case_no: "2290/26", title_hint: "Khula appeal" },
        { id: "w1", case_no: "39043/26", title_hint: "Fayyaz bail" },
        { id: "w2", case_no: "18211/25", title_hint: "Rent appeal", last_checked_at: "2026-12-04T04:40:00Z" },
    ] });
    api.__respond("listCauselistEntries", { data: [
        { id: "e3", watch_id: "w2", case_no: "18211/25", title: "Traders v. Punjab", hearing_date: "2099-01-20", court_room: "Court Room 12", seq: 3 },
        { id: "e1", watch_id: "w1", case_no: "39043/26", title: "Fayyaz v. State", hearing_date: "2099-01-12", court_room: "Court Room 4", seq: 31, bench: "Single Bench", list_type: "Regular Cause List", connected: false },
        { id: "e2", watch_id: "w2", case_no: "18211/25", title: "Traders v. Punjab", hearing_date: "2099-01-05", court_room: "Court Room 12", seq: 14 },
        { id: "e9", watch_id: "gone", case_no: "777/26", title: "Old watch v. Someone", hearing_date: "2099-02-01", seq: 1 },
    ] });
    const ui = await mount(CauselistPage);
    const rows = [...ui.container.querySelectorAll("[data-watches] .cz-row:not(.cz-hd)")];
    assert.deepEqual(rows.map(r => r.querySelector(".cz-no").textContent), ["18211/25", "39043/26", "777/26", "2290/26"]);
    // The row shows its soonest listing; the later date is folded.
    assert.equal(rows[0].getAttribute("data-listing"), "e2");
    assert.match(rows[0].textContent, /Room 12 · Seq #14/);
    assert.equal(rows[0].querySelector("[data-later-dates]"), null);
    await press(rows[0].querySelector("[data-more-dates]"));
    const later = ui.container.querySelector('[data-watch="w2"] [data-later-dates]');
    assert.ok(later, "+1 more date did not open the later dates");
    assert.ok(later.querySelector('[data-listing="e3"]'));
    assert.match(later.textContent, /Seq #3/);
    // Not listed yet says so, has no Share, and can still be removed.
    const khula = ui.container.querySelector('[data-watch="w0"]');
    assert.match(khula.textContent, /Not listed yet/);
    assert.equal(button(khula, "Share"), undefined);
    assert.ok(khula.querySelector('[aria-label="Stop watching 2290/26"]'));
    // A listing whose watch is gone still shows, without a remove button.
    const orphan = ui.container.querySelector('[data-listing="e9"]');
    assert.ok(orphan && !orphan.querySelector("[aria-label^='Stop watching']"));
    // Header line: the next hearing; footer: when the lists were last checked.
    assert.match(ui.container.querySelector("[data-next-up]").textContent, /Next in court: .*18211\/25 · Room 12 · Seq #14/);
    assert.match(ui.container.querySelector("[data-last-checked]").textContent, /checked 4 Dec/);
    await ui.unmount();
});

test("cause lists: the watch form opens from the header, and search narrows the list", async () => {
    api.__reset();
    api.__respond("listCauselistWatches", { data: [
        { id: "w1", case_no: "39043/26", title_hint: "Fayyaz bail" },
        { id: "w2", case_no: "18211/25", title_hint: "Rent appeal" },
    ] });
    api.__respond("listCauselistEntries", { data: [] });
    api.__respond("createCauselistWatch", { data: { id: "w3" } });
    const ui = await mount(CauselistPage);
    assert.equal(ui.container.querySelector("[data-watch-bar]"), null, "the watch form is open before it was asked for");
    await press(ui.container.querySelector("[data-watch-open]"));
    const bar = ui.container.querySelector("[data-watch-bar]");
    assert.ok(bar, "+ Watch a case did not open the form");
    await type(bar.querySelector("input"), "5522/26");
    await press(button(bar, "Start watching"));
    assert.equal(api.__calls("createCauselistWatch")[0].args[0].case_no, "5522/26");
    assert.equal(ui.container.querySelector("[data-watch-bar]"), null, "the form stayed open after adding");

    await type(ui.container.querySelector("[data-causelist-search]"), "rent");
    const rows = [...ui.container.querySelectorAll("[data-watches] .cz-row:not(.cz-hd)")];
    assert.deepEqual(rows.map(r => r.getAttribute("data-watch")), ["w2"]);
    await ui.unmount();
});

/* 2026-12-04: a watch can be linked to one of the lawyer's cases; a linked
 * watch gets "Open case", which opens that case on the Cases page. */
test("cause lists: link a watch to a case, and Open case opens it", async () => {
    api.__reset();
    api.__respond("listCases", { data: { items: [
        { _id: "c1", case_number: "AAI-0007", title: "Fayyaz bail", court_case_number: "39043/26" },
        { _id: "c2", case_number: "AAI-0009", title: "Rent appeal" },
    ] } });
    api.__respond("listCauselistWatches", { data: [
        { id: "w1", case_no: "39043/26", title_hint: "Fayyaz bail", case_id: "c1" },
        { id: "w2", case_no: "18211/25", title_hint: "Rent appeal", case_id: null },
    ] });
    api.__respond("listCauselistEntries", { data: [
        { id: "e1", watch_id: "w1", case_no: "39043/26", hearing_date: "2099-01-12", seq: 4, case_id: "c1" },
    ] });
    api.__respond("linkCauselistWatch", { data: {} });
    api.__respond("createCauselistWatch", { data: { id: "w3" } });
    const nav = [];
    const { CaseCtx } = await import("../src/components/lawyer/theme.js");
    const Wrapped = () => h(CaseCtx.Provider, { value: { setPage: p => nav.push(["page", p]), setOpenCaseId: id => nav.push(["case", id]) } }, h(CauselistPage));
    const ui = await mount(Wrapped);

    const linked = ui.container.querySelector('[data-watch="w1"]');
    assert.match(linked.querySelector("[data-linked-case]").textContent, /AAI-0007 — Fayyaz bail/);
    await press(linked.querySelector("[data-open-case]"));
    assert.deepEqual(nav, [["case", "AAI-0007"], ["page", "cases"]]);

    // Not linked: no Open case; "+ Link to my case" picks one and saves it.
    const loose = ui.container.querySelector('[data-watch="w2"]');
    assert.equal(loose.querySelector("[data-open-case]"), null);
    await press(loose.querySelector("[data-link-case]"));
    const picker = ui.container.querySelector('[data-watch="w2"] [data-link-picker]');
    assert.ok(picker, "+ Link to my case did not open the picker");
    picker.value = "c2";
    await act(async () => { picker.dispatchEvent(new dom.window.Event("change", { bubbles: true })); });
    await settle();
    assert.deepEqual(api.__calls("linkCauselistWatch")[0].args, ["w2", "c2"]);

    // The add form: picking a case fills its court number and sends the link.
    await press(ui.container.querySelector("[data-watch-open]"));
    const bar = ui.container.querySelector("[data-watch-bar]");
    const sel = bar.querySelector("[data-watch-case]");
    sel.value = "c1";
    await act(async () => { sel.dispatchEvent(new dom.window.Event("change", { bubbles: true })); });
    await settle();
    assert.equal(bar.querySelector("input").value, "39043/26");
    await press(button(bar, "Start watching"));
    const sent = api.__calls("createCauselistWatch")[0].args[0];
    assert.equal(sent.case_id, "c1");
    assert.equal(sent.case_no, "39043/26");
    await ui.unmount();
});
