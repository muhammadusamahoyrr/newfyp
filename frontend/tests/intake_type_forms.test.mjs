/* Intake: category → sub-type → its own form; documents check; the client
 * owns the category (2026-12-08).
 *
 * The registry fixture is the backend's own registry, exported by
 * backend/tests/test_intake_forms.py::test_frontend_fixture_matches_the_registry
 * so the two cannot drift silently.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const REGISTRY = JSON.parse(readFileSync(new URL("./fixtures/intake_forms_registry.json", import.meta.url), "utf8"));

const F = await import("../src/lib/intakeForms.js");

// ── pure helpers ────────────────────────────────────────────────────────────

const PROPERTY_OK = { kind: "plot", location: "Gulshan", possession: "other_side",
                      other_side: "family_member", papers: ["registry"], wanted: ["possession_back"] };

test("the form follows the sub-type, never just the category", () => {
    assert.equal(F.formFor(REGISTRY, "civil", "property").form_id, "civil.property");
    assert.equal(F.formFor(REGISTRY, "civil", "money_owed").form_id, "civil.money_owed");
    assert.equal(F.formFor(REGISTRY, "criminal", "cheque_bounce").form_id, "criminal.cheque_bounce");
    assert.equal(F.formFor(REGISTRY, "family", "other").form_id, "general");
    assert.equal(F.formFor(REGISTRY, "civil", "khula"), null, "a family sub-type under civil found a form");
});

test("required questions, 'Don't know' and hidden questions", () => {
    const form = F.formFor(REGISTRY, "civil", "property");
    assert.ok(F.missingRequired(form, {}).length > 0);
    assert.equal(F.missingRequired(form, PROPERTY_OK).length, 0);
    assert.equal(F.missingRequired(form, { ...PROPERTY_OK, location: F.DONT_KNOW }).length, 0, "Don't know is an answer");
    const money = F.formFor(REGISTRY, "civil", "money_owed");
    const ids = (a) => F.visibleFields(money, a).map(f => f.id);
    assert.ok(!ids({ purpose: "loan" }).includes("partnership_registered"));
    assert.ok(ids({ purpose: "business" }).includes("partnership_registered"));
    const cleaned = F.cleanAnswers(money, { purpose: "loan", partnership_registered: "yes", amount: " 5 " });
    assert.deepEqual(cleaned, { purpose: "loan", amount: "5" }, "a hidden answer was kept");
});

test("multi-choice 'Don't know' stands alone", () => {
    assert.deepEqual(F.toggleMulti(["a"], "b"), ["a", "b"]);
    assert.deepEqual(F.toggleMulti(["a", "b"], F.DONT_KNOW), [F.DONT_KNOW]);
    assert.deepEqual(F.toggleMulti([F.DONT_KNOW], "a"), ["a"]);
});

test("documents follow the answers and readiness counts papers only", () => {
    const khula = { nikah_date: "2019", living_together: "separated", children: "yes", wanted: ["maintenance"] };
    const docs = F.documentsFor(REGISTRY, "family", "khula", khula);
    assert.ok(docs.some(d => d.id === "children_bform"));
    assert.ok(!F.documentsFor(REGISTRY, "family", "khula", { ...khula, children: "no" }).some(d => d.id === "children_bform"));
    const r = F.papersReadiness(docs, { nikah_nama: "have", cnic: "have", husband_address: "have", children_bform: "no" });
    assert.equal(r.level, "partly_ready");
    assert.equal(r.usualHave, 3);
    assert.equal(r.missing[0].id, "children_bform");
    assert.equal(F.papersReadiness(docs, {}).level, "not_started");
});

test("the CNIC is never something to upload", () => {
    for (const items of Object.values(REGISTRY.documents)) {
        for (const d of items) if (d.id === "cnic") assert.equal(d.upload, false);
    }
});

// ── mounted ────────────────────────────────────────────────────────────────

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) { Object.defineProperty(globalThis, name, { value, writable: true, configurable: true }); }
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event", "CustomEvent",
                    "MutationObserver", "getComputedStyle", "localStorage", "sessionStorage",
                    "requestAnimationFrame", "cancelAnimationFrame", "Blob", "FileReader", "URL"]) {
    define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);
dom.window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addEventListener() {},
    removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false });
const liveTimers = new Set();
const realSetTimeout = globalThis.setTimeout, realClearTimeout = globalThis.clearTimeout;
const realSetInterval = globalThis.setInterval, realClearInterval = globalThis.clearInterval;
define("setInterval", (...a) => { const id = realSetInterval(...a); liveTimers.add(id); return id; });
define("clearInterval", id => { liveTimers.delete(id); return realClearInterval(id); });
define("setTimeout", (...a) => { const id = realSetTimeout(...a); liveTimers.add(id); return id; });
define("clearTimeout", id => { liveTimers.delete(id); return realClearTimeout(id); });

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const h = React.createElement;
const TOKEN = "tok-forms";

function reset() {
    api.__reset();
    try { dom.window.localStorage.clear(); } catch { /* ignore */ }
    api.__respond("getMe", { data: { _id: "u1", role: "client", full_name: "C" } });
    api.__respond("bootstrapAuth", { data: { _id: "u1", role: "client" } });
    api.__respond("getNotifications", { data: [] });
    api.__respond("listCases", { data: { items: [] } });
    api.__respond("listAppointments", { data: { items: [] } });
    api.__respond("intakeStart", { data: { session_token: TOKEN } });
    api.__respond("intakeGet", { data: null, error: { message: "none" }, status: 404 });
    api.__respond("getResumableIntake", { data: null });
    api.__respond("intakeSaveStep", { data: { current_step: 2 } });
    api.__respond("intakeClarify", { data: { question: null, done: true, round: 0 } });
    api.__respond("intakeForms", { data: REGISTRY });
    api.__respond("intakeCategoryCheck", { data: { suggestion: null } });
}

async function mount() {
    const { default: ModIntake } = await import("../src/components/client/ModIntake.jsx");
    const { CaseProvider } = await import("../src/components/client/CaseContext.jsx");
    const { AuthProvider } = await import("../src/context/AuthContext.jsx");
    const { ToastContainer } = await import("../src/components/shared/Toast.jsx");
    const { DARK } = await import("../src/components/admin/themes.js");
    const { ThemeCtx, HeaderActionsCtx } = await import("../src/components/client/theme.js");
    const container = dom.window.document.createElement("div");
    dom.window.document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
        root.render(h(AuthProvider, null, h(ThemeCtx.Provider, { value: DARK },
            h(HeaderActionsCtx.Provider, { value: { setHeaderActions: () => {} } },
                h(ToastContainer, { theme: DARK }, h(CaseProvider, null, h(ModIntake)))))));
    });
    await act(async () => { await new Promise(r => setTimeout(r, 60)); });
    return { container, unmount: async () => { await act(async () => { root.unmount(); }); container.remove(); } };
}

async function click(el) {
    assert.ok(el, "nothing to click");
    await act(async () => { el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); });
    await act(async () => { await new Promise(r => setTimeout(r, 30)); });
}
async function type(el, value) {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
    await act(async () => {
        setter.call(el, value);
        el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
}
async function typeArea(el, value) {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value").set;
    await act(async () => {
        setter.call(el, value);
        el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
}
const btn = (c, text) => [...c.querySelectorAll("button")].find(b => (b.textContent || "").includes(text));
const inField = (c, id, text) => [...c.querySelectorAll(`[data-field="${id}"] button`)].find(b => b.textContent.trim() === text);

async function fillProperty(c) {
    await click(c.querySelector('[data-category="civil"]'));
    await click(c.querySelector('[data-subtype="property"]'));
    assert.equal(c.querySelector("[data-form-id]")?.getAttribute("data-form-id"), "civil.property");
    await click(inField(c, "kind", "Plot"));
    await type(c.querySelector('[data-field="location"] input'), "Gulshan, Karachi");
    await click(inField(c, "possession", "The other side"));
    await click(inField(c, "other_side", "A family member"));
    await click(inField(c, "papers", "Don't know"));
    await click(inField(c, "wanted", "Get possession back"));
    await click(c.querySelector(".in-role"));
    await click(c.querySelector(".in-prov"));
}

test("a civil · property intake saves the property form with step 2, owned by the client", async () => {
    reset();
    const { container: c, unmount } = await mount();
    assert.ok(btn(c, "Continue").disabled, "Continue was open before a case type was chosen");
    await fillProperty(c);
    await click(btn(c, "Continue"));
    const s2 = api.__calls("intakeSaveStep").find(x => x.args[1] === 2)?.args[2];
    assert.ok(s2, "step 2 was not saved with step 1");
    assert.equal(s2.case_type, "civil");
    assert.equal(s2.category_source, "user");
    assert.equal(s2.subtype, "property");
    assert.equal(s2.form.form_id, "civil.property");
    assert.equal(s2.form.answers.location, "Gulshan, Karachi");
    assert.deepEqual(s2.form.answers.papers, ["dont_know"]);
    // Step 2 shows the client's choice and the suggested documents for it.
    assert.ok(c.querySelector("[data-chosen-type]"), "the step-2 type line re-guessed the category");
    assert.ok(c.querySelector('[data-doc="death_certificate"]'), "inheritance documents did not follow the answers");
    await unmount();
});

test("a family form is never shown under a property choice, and switching keeps answers apart", async () => {
    reset();
    const { container: c, unmount } = await mount();
    await click(c.querySelector('[data-category="family"]'));
    await click(c.querySelector('[data-subtype="khula"]'));
    await type(c.querySelector('[data-field="nikah_date"] input'), "March 2019");
    await click(c.querySelector('[data-category="civil"]'));
    await click(c.querySelector('[data-subtype="property"]'));
    assert.equal(c.querySelector('[data-field="nikah_date"]'), null, "a family question appeared in the property form");
    await click(c.querySelector('[data-category="family"]'));
    await click(c.querySelector('[data-subtype="khula"]'));
    assert.equal(c.querySelector('[data-field="nikah_date"] input').value, "March 2019", "the khula answer was lost on switching back");
    await unmount();
});

test("documents: have / no / not sure, the CNIC is never uploaded, readiness is papers only", async () => {
    reset();
    const { container: c, unmount } = await mount();
    await fillProperty(c);
    await click(btn(c, "Continue"));
    const seg = (doc, v) => c.querySelector(`[data-doc="${doc}"] [data-v="${v}"]`);
    await click(seg("cnic", "have"));
    assert.equal(c.querySelector('[data-doc="cnic"] [data-attach]'), null, "the CNIC offered an upload");
    assert.match(c.querySelector('[data-doc="cnic"]').textContent, /Don't upload it/);
    await click(seg("ownership_papers", "no"));
    assert.match(c.querySelector('[data-doc="ownership_papers"]').textContent, /How to get it/);
    await click(seg("fard", "have"));
    assert.ok(c.querySelector('[data-doc="fard"] [data-attach]'), "a document you have offered no Attach");
    const card = c.querySelector("[data-readiness]");
    assert.ok(card, "no readiness card");
    assert.match(card.textContent, /not whether you will win/);
    assert.doesNotMatch(card.textContent, /chance|strength/i);
    await unmount();
});

test("a story that may be another type asks — Stay keeps the choice, See goes back with answers saved", async () => {
    reset();
    api.__respond("intakeCategoryCheck", { data: { suggestion: { category: "family", subtype: "other", confidence: "low" } } });
    const { container: c, unmount } = await mount();
    await fillProperty(c);
    await click(btn(c, "Continue"));
    await typeArea(c.querySelector("#in-story-text"), "After my father died my brothers took the house and refuse to give my share of it to me.");
    await click(c.querySelector("[data-step2-continue]"));
    assert.ok(c.querySelector("[data-mismatch]"), "no suggestion was shown");
    assert.equal(api.__calls("intakeClarify").length, 0, "it moved on before the client chose");
    await click(c.querySelector("[data-mm-see]"));
    assert.ok(c.querySelector("[data-switched-banner]"), "no 'your answers are saved' banner after switching");
    assert.equal(c.querySelector('[data-category="family"]').getAttribute("aria-checked"), "true");
    await click(c.querySelector("[data-switch-back]"));
    assert.equal(c.querySelector('[data-field="location"] input').value, "Gulshan, Karachi", "going back lost the property answers");
    await unmount();
});

test("Stay keeps the category and moves on; the check is not repeated for the same story", async () => {
    reset();
    api.__respond("intakeCategoryCheck", { data: { suggestion: { category: "family", subtype: null, confidence: "low" } } });
    const { container: c, unmount } = await mount();
    await fillProperty(c);
    await click(btn(c, "Continue"));
    await typeArea(c.querySelector("#in-story-text"), "After my father died my brothers took the house and refuse to give my share of it to me.");
    await click(c.querySelector("[data-step2-continue]"));
    await click(c.querySelector("[data-mm-stay]"));
    const s2 = api.__calls("intakeSaveStep").filter(x => x.args[1] === 2).pop().args[2];
    assert.equal(s2.case_type, "civil", "Stay did not keep the client's category");
    assert.equal(api.__calls("intakeCategoryCheck").length, 1);
    assert.equal(api.__calls("intakeClarify").length, 1, "Stay did not move on to the questions");
    await unmount();
});

test("without the registry the intake still works the old way", async () => {
    reset();
    api.__respond("intakeForms", { data: null, error: { message: "down" }, status: 503 });
    const { container: c, unmount } = await mount();
    await click(c.querySelector('[data-category="civil"]'));
    await click(c.querySelector(".in-role"));
    await click(c.querySelector(".in-prov"));
    assert.equal(btn(c, "Continue").disabled, false, "no registry blocked step 1");
    await unmount();
});

const PROPERTY_STEP2 = { case_type: "civil", urgency: "medium", category_source: "user", subtype: "property",
    form: { form_id: "civil.property", form_version: 1, answers: PROPERTY_OK } };

test("after a refresh, a file attached for a document is still shown beside it", async () => {
    reset();
    dom.window.localStorage.setItem("aai-intake:u1:aai-intake-token", TOKEN);
    api.__respond("intakeGet", { data: {
        session_token: TOKEN, current_step: 2, completed: false, case_id: null, case_status: null,
        ai_structured_case: null, clarification_qa: [],
        steps: { 1: { province: "sindh", party_role: "plaintiff" }, 2: PROPERTY_STEP2 },
        evidence_files: [{ file_id: "f1", filename: "registry.pdf", content_type: "application/pdf", size: 2048, doc_id: "ownership_papers" }],
    } });
    const { container: c, unmount } = await mount();
    const cont = c.querySelector("[data-continue-draft]");
    if (cont) await click(cont);
    const row = c.querySelector('[data-doc="ownership_papers"]');
    assert.ok(row, "the documents list did not come back");
    assert.match(row.textContent, /registry\.pdf/, "the attached file is no longer shown beside its document");
    assert.equal(row.querySelector('[data-v="have"]').getAttribute("aria-checked"), "true", "an attached document was not marked 'I have it'");
    await unmount();
});

test("an Attach upload sends which document the file is for", async () => {
    reset();
    api.__respond("uploadIntakeEvidence", { data: { file_id: "f9", filename: "fard.pdf", size: 10, content_type: "application/pdf", doc_id: "fard" } });
    const { container: c, unmount } = await mount();
    await fillProperty(c);
    await click(btn(c, "Continue"));
    await click(c.querySelector('[data-doc="fard"] [data-v="have"]'));
    await click(c.querySelector('[data-doc="fard"] [data-attach]'));
    const input = c.querySelector("[data-doc-file-input]");
    const file = new dom.window.File(["%PDF"], "fard.pdf", { type: "application/pdf" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => { input.dispatchEvent(new dom.window.Event("change", { bubbles: true })); });
    await act(async () => { await new Promise(r => setTimeout(r, 40)); });
    const call = api.__calls("uploadIntakeEvidence").pop();
    assert.equal(call.args[2], "fard", "the upload did not say which document it is for");
    assert.match(c.querySelector('[data-doc="fard"]').textContent, /fard\.pdf/);
    await unmount();
});

test("the confirm step shows the type chosen on step 1 instead of asking again", async () => {
    reset();
    dom.window.localStorage.setItem("aai-intake:u1:aai-intake-token", TOKEN);
    api.__respond("intakeGet", { data: {
        session_token: TOKEN, current_step: 5, completed: true, case_id: "case-x", case_status: "draft",
        case_type: "civil", ai_case_type: "civil", clarification_qa: [], evidence_files: [],
        ai_structured_case: { summary: "A property dispute.", applicable_laws: [], recommended_actions: [],
                              risk_level: "medium", grounded: true, grounding_status: "grounded" },
        steps: { 1: { province: "sindh", party_role: "plaintiff" }, 2: PROPERTY_STEP2, 3: { incident_description: "My brothers took the plot." } },
    } });
    api.__respond("confirmCase", { data: { _id: "case-x", status: "open" } });
    const { container: c, unmount } = await mount();
    const cont = c.querySelector("[data-continue-draft]");
    if (cont) await click(cont);
    await click(btn(c, "Continue to category"));
    assert.ok(c.querySelector("[data-confirm-chosen-type]"), "the chosen type was not shown");
    assert.match(c.querySelector("[data-confirm-chosen-type]").textContent, /Civil · Property/);
    assert.equal(c.querySelectorAll(".in-cat2").length, 0, "the old category picker was still offered");
    await click(c.querySelector("[data-confirm-change]"));
    assert.ok(c.querySelector("[data-confirm-change-warning]"), "changing gave no warning about the step-1 answers");
    assert.ok(c.querySelectorAll(".in-cat2").length > 0);
    await click(c.querySelector("[data-confirm-keep]"));
    await click(c.querySelector("[data-confirm-case]"));
    const call = api.__calls("confirmCase").pop();
    assert.equal(call.args[1], "civil", "confirm sent a different category than the client chose");
    await unmount();
});

test("a file attached under one sub-type is never counted as another's document", async () => {
    reset();
    api.__respond("uploadIntakeEvidence", { data: { file_id: "f7", filename: "nikah.pdf", size: 10, content_type: "application/pdf",
                                                  doc_id: "nikah_nama", doc_for: "family.khula" } });
    api.__respond("unlinkIntakeEvidence", { data: { file_id: "f7", doc_id: null } });
    const { container: c, unmount } = await mount();
    await click(c.querySelector('[data-category="family"]'));
    await click(c.querySelector('[data-subtype="khula"]'));
    await type(c.querySelector('[data-field="nikah_date"] input'), "2019");
    await click(inField(c, "living_together", "Separated"));
    await click(inField(c, "wanted", "Maintenance"));
    await click(c.querySelector(".in-role"));
    await click(c.querySelector(".in-prov"));
    await click(btn(c, "Continue"));
    await click(c.querySelector('[data-doc="nikah_nama"] [data-v="have"]'));
    await click(c.querySelector('[data-doc="nikah_nama"] [data-attach]'));
    const input = c.querySelector("[data-doc-file-input]");
    Object.defineProperty(input, "files", { value: [new dom.window.File(["%PDF"], "nikah.pdf", { type: "application/pdf" })], configurable: true });
    await act(async () => { input.dispatchEvent(new dom.window.Event("change", { bubbles: true })); });
    await act(async () => { await new Promise(r => setTimeout(r, 40)); });
    assert.match(c.querySelector('[data-doc="nikah_nama"]').textContent, /nikah\.pdf/);
    // Switch to Maintenance: same document id, different sub-type.
    await click(btn(c, "Back"));
    await click(c.querySelector('[data-subtype="maintenance"]'));
    await click(inField(c, "who_for", "Me"));
    await type(c.querySelector('[data-field="stopped_when"] input'), "August");
    await click(inField(c, "living_together", "Separated"));
    await click(inField(c, "wanted", "Monthly maintenance"));
    await click(btn(c, "Continue"));
    const row = c.querySelector('[data-doc="nikah_nama"]');
    assert.doesNotMatch(row.textContent, /nikah\.pdf/, "the khula file was shown as the maintenance document");
    assert.notEqual(row.querySelector('[data-v="have"]').getAttribute("aria-checked"), "true", "the khula 'I have it' was carried over");
    const note = c.querySelector('[data-other-subtype-file="f7"]');
    assert.ok(note, "the left-over file was not explained");
    assert.match(note.textContent, /Khula/);
    await click(c.querySelector('[data-keep-general="f7"]'));
    assert.equal(api.__calls("unlinkIntakeEvidence").length, 1);
    assert.equal(c.querySelector('[data-other-subtype-file="f7"]'), null);
    await unmount();
});

test("'I'm not sure' answers survive a refresh before step 2 is saved", async () => {
    reset();
    const first = await mount();
    await click(first.container.querySelector('[data-category="unsure"]'));
    await type(first.container.querySelector('[data-field="started_when"] input'), "About 3 months ago");
    await click(inField(first.container, "against_whom", "A company"));
    await first.unmount();
    // The server has step 1 only; the same intake comes back.
    api.__respond("intakeGet", { data: { session_token: TOKEN, current_step: 2, completed: false, case_id: null,
        case_status: null, ai_structured_case: null, clarification_qa: [], evidence_files: [],
        steps: { 1: { province: "punjab", party_role: "plaintiff" } } } });
    const second = await mount();
    const cont = second.container.querySelector("[data-continue-draft]");
    if (cont) await click(cont);
    const back = [...second.container.querySelectorAll("button")].find(b => /Back/.test(b.textContent) && b.className.includes("in-back"));
    if (back && !second.container.querySelector('[data-category="unsure"]')) await click(back);
    assert.equal(second.container.querySelector('[data-category="unsure"]').getAttribute("aria-checked"), "true", "the 'I'm not sure' choice was lost");
    assert.equal(second.container.querySelector('[data-field="started_when"] input').value, "About 3 months ago", "the answer was lost on refresh");
    await second.unmount();
});

test("another intake does not pick up someone's kept 'not sure' answers", async () => {
    reset();
    dom.window.localStorage.setItem("aai-intake:u1:unsure-answers", JSON.stringify({ token: "some-other-intake", answers: { started_when: "x" } }));
    const v = await mount();
    assert.notEqual(v.container.querySelector('[data-category="unsure"]')?.getAttribute("aria-checked"), "true");
    await v.unmount();
});

test.after(() => {
    for (const id of liveTimers) { realClearTimeout(id); realClearInterval(id); }
    liveTimers.clear();
    dom.window.close();
});
