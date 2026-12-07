/* Phase 3: controls on the lawyer dashboard either work or are not shown.
 *
 * Each test here names a control that used to render with no handler, or with
 * a handler that faked its result, and asserts the page no longer offers it
 * (or that it now does what it says). Approved rule: unsupported controls are
 * hidden or removed, never labelled "coming soon".
 */
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Element",
                    "Node", "Event", "CustomEvent", "MouseEvent", "KeyboardEvent", "MutationObserver",
                    "getComputedStyle", "localStorage", "sessionStorage", "requestAnimationFrame",
                    "cancelAnimationFrame"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
if (!dom.window.HTMLElement.prototype.scrollIntoView) dom.window.HTMLElement.prototype.scrollIntoView = () => {};
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { AuthProvider } = await import("../src/context/AuthContext.jsx");
const { ToastCtx } = await import("../src/components/lawyer/Toast.jsx");
const { CaseCtx, NotifCtx } = await import("../src/components/lawyer/theme.js");
const h = React.createElement;

const settle = (ms = 40) => act(async () => { await new Promise(r => setTimeout(r, ms)); });

// Every lawyer page mounts inside the same providers the dashboard shell gives it.
export async function mountPage(Page, { caseCtx = {}, notif = () => {} } = {}) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
        root.render(h(AuthProvider, null,
            h(ToastCtx.Provider, { value: { show: () => {} } },
                h(NotifCtx.Provider, { value: { addNotif: notif } },
                    h(CaseCtx.Provider, { value: { setOpenCaseId: () => {}, setActiveCase: () => {},
                                                   setPage: () => {}, docs: {}, setDocs: () => {}, ...caseCtx } },
                        h(Page))))));
    });
    await settle(120);
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}
const buttonTexts = (root) => [...root.querySelectorAll("button")].map(b => b.textContent.trim());

test.beforeEach(() => {
    api.__reset();
    api.__respond("bootstrapAuth", true);
    api.__respond("getMe", { data: { _id: "l1", role: "lawyer", full_name: "Asad Ali", lawyer_profile: {} }, error: null });
});

/* ── 3.2 Settings ─────────────────────────────────────────────────────── */

test("3.2 Settings shows no notification preferences it cannot store", async () => {
    const { SettingsPage } = await import("../src/components/lawyer/SettingsPage.jsx");
    const view = await mountPage(SettingsPage);
    assert.equal(view.container.querySelectorAll('input[type="checkbox"]').length, 0);
    assert.doesNotMatch(view.container.textContent, /Email for new appointments|Hearing date reminders/);
    await view.unmount();
});

/* ── 3.3 Documents ────────────────────────────────────────────────────── */

function serveQueue() {
    api.__respond("reviewQueueV2", {
        data: { items: [{ id: "d1", title: "Plaint", client_name: "Ayesha", case_id: "c1",
                          review_status: "submitted", submitted_revision_id: "r1" }],
                next_cursor: null, status: "all",
                counts: { all: 1, submitted: 1, approved: 0, returned: 0, rejected: 0 } },
        error: null, status: 200,
    });
}

test("3.3 Documents: no Upload button; AI Generate opens the Draft Generator", async () => {
    serveQueue();
    const { DocWorkflowApp } = await import("../src/components/lawyer/DocumentsPage.jsx");
    const pages = [];
    const view = await mountPage(DocWorkflowApp, { caseCtx: { setPage: p => pages.push(p) } });
    assert.ok(!buttonTexts(view.container).some(t => /Upload Document/.test(t)));
    const gen = [...view.container.querySelectorAll("button")].find(b => b.textContent.includes("AI Generate"));
    await act(async () => { gen.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    assert.deepEqual(pages, ["doc-automation"]);
    await view.unmount();
});

test("3.3 Documents review screen: no inert Request-changes toggle or unsent notes box", async () => {
    serveQueue();
    const { DocWorkflowApp } = await import("../src/components/lawyer/DocumentsPage.jsx");
    const view = await mountPage(DocWorkflowApp);
    const open = [...view.container.querySelectorAll("button")].find(b => b.textContent.includes("Review Now"));
    await act(async () => { open.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await settle();
    assert.ok(!buttonTexts(view.container).some(t => /Request changes/.test(t)));
    assert.equal(view.container.querySelector('textarea[placeholder="Add internal notes for this review..."]'), null);
    // The decision's notes, which ARE sent, are still reachable -- on the
    // review screen itself since 2026-10-11, where Approve / Return / Reject
    // sit beside the document instead of on a second screen.
    assert.ok(buttonTexts(view.container).some(t => /Approve/.test(t)));
    assert.ok(buttonTexts(view.container).some(t => /Return/.test(t)));
    await view.unmount();
});

/* ── 3.4 Appointments ─────────────────────────────────────────────────── */

test("3.4 Appointments: no View Details button that does nothing", async () => {
    const when = new Date(Date.now() + 72 * 36e5);
    when.setUTCMinutes(0, 0, 0);
    const inPerson = { id: "a1", scheduled_at: when.toISOString(),
        end_at: new Date(when.getTime() + 36e5).toISOString(), duration_minutes: 60,
        status: "confirmed", mode: "in_person", client_name: "Client A", purpose: "Consultation",
        notes: null, case_id: null, schedule_version: 1 };
    api.__respond("listAppointments", { data: { items: [inPerson], total: 1, page: 1, page_size: 25, pages: 1 },
                                        error: null, status: 200 });
    api.__respond("listPendingOutcomes", { data: { items: [], next_cursor: null, cutoff: "2026-10-01T00:00:00Z" },
                                           error: null, status: 200 });
    api.__respond("getMyWorkingHours", { data: { lawyer_id: "l1", configured: false, enforced: false,
        timezone: "Asia/Karachi", working_hours: [], exceptions: [], updated_at: null }, error: null, status: 200 });
    const { AppointmentsPage } = await import("../src/components/lawyer/AppointmentsPage.jsx");
    const view = await mountPage(AppointmentsPage);
    assert.match(view.container.textContent, /Client A/, "the appointment did not render");
    assert.ok(!buttonTexts(view.container).some(t => /View Details/.test(t)));
    await view.unmount();
});

/* ── 3.5 AI Assistant ─────────────────────────────────────────────────── */

test("3.5 AI Assistant: the history sidebar folds and reopens; inert globe, Pro and Upgrade are gone", async () => {
    api.__respond("listCases", { data: { items: [] }, error: null });
    api.__respond("listResearchConversations", { data: { conversations: [], next_cursor: null }, error: null });
    api.__respond("createResearchConversation", { data: { session_id: "s1" }, error: null });
    const { AILegalPage } = await import("../src/components/lawyer/AILegalPage.jsx");
    const view = await mountPage(AILegalPage, { caseCtx: { activeCase: null } });
    const texts = buttonTexts(view.container);
    assert.ok(!texts.includes("Upgrade Plan"));
    assert.ok(!texts.includes("Search"), "the inert Search globe is still offered");
    assert.doesNotMatch(view.container.textContent, /\bPro\b/);

    // The round button on the sidebar's edge folds it; "Open history" brings it back.
    const sidebar = () => view.container.querySelector('section[aria-label="Conversations"]');
    const collapse = view.container.querySelector('button[aria-label="Collapse history"]');
    assert.ok(collapse, "no collapse button");
    await act(async () => { collapse.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await settle();
    assert.equal(sidebar().style.width, "0px");
    const reopen = view.container.querySelector('button[aria-label="Open history"]');
    assert.ok(reopen, "no history button");
    await act(async () => { reopen.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await settle();
    assert.equal(sidebar().style.width, "200px");
    await view.unmount();
});

/* ── 3.6 Draft Generator ──────────────────────────────────────────────── */

test("3.6 Draft Generator: no Insert Link button wired to nothing", async () => {
    // Its toolbar renders inside the editor, behind a template choice; the
    // guard is on the source, which is where the no-op handler lived.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/components/lawyer/DocAutomationPage.jsx", import.meta.url), "utf8");
    assert.doesNotMatch(src, /label="Insert Link"/);
    assert.doesNotMatch(src, /onClick=\{\(\) => \{ \}\}/, "a toolbar button with an empty handler remains");
});

/* ── 3.7 Clients and Dashboard ────────────────────────────────────────── */

const CLIENT_CASE = { _id: "665f00000000000000000001", case_number: "CIV-2026-001", title: "Rent dispute",
    client_id: "cl1", client_name: "Ayesha", province: "punjab", case_type: "civil", status: "in_progress",
    hearing_dates: [], created_at: "2026-09-01T00:00:00Z" };

test("3.7 Clients: Add client opens the real walk-in form; Suggest a meeting opens a real dialog, no fake notification", async () => {
    // 2026-10-19 (Marhala 4): the page reads /lawyer-clients; "Schedule" (which
    // only jumped to Appointments) became "Suggest a meeting" on the case.
    api.__respond("listMyClients", { data: { items: [{
        client_id: "cl1", name: "Ayesha", email: null, province: "punjab", stage: "Engaged",
        counts: { requests: 0, upcoming: 0, consultations: 0, open_cases: 1, closed_cases: 0 },
        needs_outcome: false, next_appointment: null, latest_appointment_id: null, pending_request_id: null,
        next_action: { kind: "open_case", target_id: CLIENT_CASE._id }, pending: { hire_requests: 0, outcomes: 0, appointment_requests: 0 },
        waiting_for_client: 0, targets: { case_id: CLIENT_CASE._id, case_number: CLIENT_CASE.case_number },
        message: { kind: "case", target_id: CLIENT_CASE._id, case_number: CLIENT_CASE.case_number },
        cases: [{ id: CLIENT_CASE._id, case_number: CLIENT_CASE.case_number, title: CLIENT_CASE.title, status: "in_progress" }],
    }], totals: { Engaged: 1 }, total: 1 }, error: null });
    const { ClientsPage } = await import("../src/components/lawyer/ClientsPage.jsx");
    const notifs = [];
    const pages = [];
    const view = await mountPage(ClientsPage, { notif: n => notifs.push(n), caseCtx: { setPage: p => pages.push(p) } });
    // 2026-12-04: "Add client" is real now — it opens the walk-in client + case form.
    const add = view.container.querySelector("[data-client-add]");
    await act(async () => { add.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    assert.match(document.body.textContent, /Someone who is not on Attorney.AI/, "Add client did not open its form");
    const cancel = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Cancel");
    await act(async () => { cancel.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    // Design A (2026-12-04): the summary blocks, Sort, Stage, the pills, Columns,
    // the case link and the row's one button; Message and Suggest a meeting live
    // in the row's quick view — no inert "more".
    assert.deepEqual(buttonTexts(view.container).filter(Boolean), ["Add client", "0Need youYour step is waiting", "0Waiting for the clientTerms sent, no answer yet",
        "1EngagedHired you", "0Upcoming meetingsA meeting is booked", "Needs you first", "Stage", "All 1", "Engaged 1", "Columns", "Rent dispute", "Open case"]);
    const row = view.container.querySelector("[data-client-card]");
    await act(async () => { row.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const quick = document.querySelector("[data-client-quick]");
    assert.ok(quick, "the row did not open its quick view");
    assert.deepEqual(buttonTexts(quick).filter(Boolean), ["Message", "Suggest a meeting", "Open case", "Rent dispute", "Open"]);
    assert.ok(quick.querySelector('[aria-label="Close quick view"]'), "the quick view has no close button");
    const suggest = [...quick.querySelectorAll("button")].find(b => b.textContent.includes("Suggest a meeting"));
    await act(async () => { suggest.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    assert.ok(document.querySelector("[data-propose-meeting]"), "Suggest a meeting did nothing");
    assert.deepEqual(pages, []);
    assert.deepEqual(notifs, [], "a fake notification was raised");
    await view.unmount();
});

test("3.7 Dashboard: no inert buttons — only Ctrl K and the chart range switches", async () => {
    // v4 (2026-12-04) has no case rows; every button it has must do something.
    api.__respond("listCases", { data: { items: [CLIENT_CASE], total: 1 }, error: null });
    api.__respond("listAppointments", { data: { items: [], total: 0, pages: 0 }, error: null });
    const { DashboardPage } = await import("../src/components/lawyer/DashboardPage.jsx");
    const view = await mountPage(DashboardPage);
    const buttons = [...view.container.querySelectorAll("button")];
    assert.ok(buttons.length > 0);
    for (const b of buttons) {
        assert.ok(b.classList.contains("db-cmdk") || b.closest(".ds-rng"), `unexpected button "${b.textContent}"`);
    }
    await view.unmount();
});

/* ── 3.8a Profile ─────────────────────────────────────────────────────── */

test("3.8a Profile: no camera button for an avatar upload that does not exist", async () => {
    const { ProfilePage } = await import("../src/components/lawyer/ProfilePage.jsx");
    const view = await mountPage(ProfilePage);
    // The only buttons are real actions (Save Changes); none is icon-only.
    const iconOnly = [...view.container.querySelectorAll("button")].filter(b => !b.textContent.trim());
    assert.equal(iconOnly.length, 0);
    await view.unmount();
});

/* ── 3.8b Onboarding ──────────────────────────────────────────────────── */

test("3.8b Onboarding: no fields that are never sent, and no dead support link", async () => {
    api.__respond("updateMe", { data: {}, error: null, status: 200 });
    api.__respond("updateLawyerProfile", { data: {}, error: null, status: 200 });
    const { OnboardingPage } = await import("../src/components/lawyer/OnboardingPage.jsx");
    const view = await mountPage(() => h(OnboardingPage, { onComplete: () => {} }));
    const root = view.container;
    const press = async (text) => {
        const b = [...root.querySelectorAll("button")].find(x => x.textContent.includes(text));
        assert.ok(b, `no "${text}" button`);
        await act(async () => { b.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
        await settle();
    };

    // Step 1: no Bar Council input (it was never sent).
    assert.equal([...root.querySelectorAll("input")].filter(i => i.value === "Punjab Bar Council").length, 0);
    const license = root.querySelector('input[placeholder="e.g. PBC/12345/2019"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    await act(async () => { setter.call(license, "PBC/12345/2019"); license.dispatchEvent(new Event("input", { bubbles: true })); });
    const civil = [...root.querySelectorAll("span")].find(x => x.textContent.trim() === "Civil Litigation");
    await act(async () => { civil.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await press("Continue");
    await press("Continue");

    // Step 3: only fields that reach the server.
    const text = root.textContent;
    for (const gone of ["Maximum Fee", "Working Days", "Office Hours", "Map Preview", "Exception/Holiday"]) {
        assert.ok(!text.includes(gone), `"${gone}" is still offered`);
    }
    // The one select is Province, and it is sent (updateMe.province).
    const selects = [...root.querySelectorAll("select")];
    assert.deepEqual(selects.map(x => x.id), ["ob-prov"], "an unsent select remains");
    await act(async () => { selects[0].value = "punjab"; selects[0].dispatchEvent(new Event("change", { bubbles: true })); });
    await settle();

    await press("Finish profile");
    assert.ok(JSON.stringify(api.__calls("updateMe")[0]).includes('"province":"punjab"'), "province was not sent");
    assert.equal(api.__calls("updateLawyerProfile").length, 1);
    assert.ok(!root.textContent.includes("Admin Support"), "the dead support link remains");
    await view.unmount();
});

/* ── 3.9 Case workspace ───────────────────────────────────────────────── */

test("3.9 Case workspace: no browser-only Documents/Timeline tabs or hearing edit/delete", async () => {
    const CASE = { ...CLIENT_CASE, hearing_dates: [{ _id: "h1", date: "2026-11-20T00:00:00Z", time: "10:00",
                                                    court: "Civil Court", purpose: "Framing of issues" }] };
    api.__respond("listCases", { data: { items: [CASE], total: 1 }, error: null });
    api.__respond("listEngagements", { data: [], error: null });
    const { CasesPage } = await import("../src/components/lawyer/CasesPage.jsx");
    const view = await mountPage(CasesPage, { caseCtx: { openCaseId: CASE.case_number, activeCase: null } });
    // Documents is back as a SERVER-backed tab (GET /documents/case/{id});
    // Timeline, which only ever lived in browser state, stays gone.
    const tabs = [...view.container.querySelectorAll('[role="tab"]')].map(b => b.textContent.replace(/\d+$/, "").trim());
    assert.deepEqual(tabs, ["Overview", "Schedule", "Messages", "Tasks", "Documents"]);
    assert.doesNotMatch(view.container.textContent, /Recent Documents|Recent Activity|Full Timeline/);

    const schedule = [...view.container.querySelectorAll('[role="tab"]')].find(b => b.textContent.startsWith("Schedule"));
    await act(async () => { schedule.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await settle();
    const texts = buttonTexts(view.container);
    assert.ok(texts.some(t => t.includes("Schedule Hearing")), "scheduling must stay");
    assert.ok(texts.some(t => t.includes("Record outcome")), "outcome recording must stay");
    assert.ok(!texts.some(t => /Edit|🗑/.test(t)), "local-only hearing edit/delete is still offered");
    await view.unmount();
});

/* ── 3.10 Dead code ───────────────────────────────────────────────────── */

test("3.10 never-rendered components are gone, not just hidden", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (f) => readFileSync(new URL(`../src/components/lawyer/${f}`, import.meta.url), "utf8");
    const gone = {
        "CasesPage.jsx": ["function WorkspaceAI(", "function WorkspaceTrust(", "function DocumentsTab(", "function TimelineTab("],
        // EditMenu/StatusBadge referenced EDIT_MENU / STATUS_STYLES, which do not exist.
        "DocumentsPage.jsx": ["function EditMenu(", "function StatusBadge(", "function DocTopbar("],
        "App.jsx": ["const LoginPage", 'page === "login"'],
        "layout.jsx": ["function Topbar("],
    };
    for (const [file, needles] of Object.entries(gone)) {
        const src = read(file);
        for (const n of needles) assert.ok(!src.includes(n), `${file} still contains ${n}`);
    }
});
