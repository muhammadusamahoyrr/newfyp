/* Intake review: "Before you meet a lawyer" (2026-12-10).
 *
 * Built only from answers already given. It lists papers, every "Don't know"
 * and missing paper, three fixed questions and the cheaper first steps. It
 * must never show a verdict, a win chance or a case strength.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const REGISTRY = JSON.parse(readFileSync(new URL("./fixtures/intake_forms_registry.json", import.meta.url), "utf8"));
const F = await import("../src/lib/intakeForms.js");

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) { Object.defineProperty(globalThis, name, { value, writable: true, configurable: true }); }
for (const name of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event", "CustomEvent",
                    "MutationObserver", "getComputedStyle", "localStorage", "sessionStorage"]) {
    define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const P = await import("../src/components/client/IntakeTypeParts.jsx");
const h = React.createElement;
const T = (en) => en;

const form = F.formFor(REGISTRY, "criminal", "cheque_bounce");
const firstField = F.visibleFields(form, {})[0];
const answers0 = { [firstField.id]: F.DONT_KNOW };
const docs = F.documentsFor(REGISTRY, "criminal", "cheque_bounce", answers0);

test("facts: Don't know answers and missing papers are listed, nothing judged", () => {
    const docAnswers = { [docs[0].id]: "have" };
    if (docs[1]) docAnswers[docs[1].id] = "no";
    const f = P.beforeLawyerFacts({ docs, answers: docAnswers, form, formAnswers: answers0, lang: "en" });
    assert.ok(f.unknown.some(u => u.kind === "dont_know" && u.id === `f:${firstField.id}`), "Don't know not listed");
    if (docs[1]) assert.ok(f.unknown.some(u => u.kind === "no_paper" && u.id === `d:${docs[1].id}`), "missing paper not listed");
    assert.ok(!f.unknown.some(u => u.id === `d:${docs[0].id}`), "a paper the client has was listed as missing");
    if (docs[2]) assert.ok(f.unknown.some(u => u.kind === "unanswered_paper" && u.id === `d:${docs[2].id}`), "an unanswered paper was not listed");
    assert.equal(f.papers.length, docs.length);
    assert.ok(P.isDontKnow([F.DONT_KNOW]) && !P.isDontKnow("yes"));
});

async function render(props) {
    const c = dom.window.document.createElement("div");
    dom.window.document.body.appendChild(c);
    const root = createRoot(c);
    await act(async () => { root.render(h("div", { "data-intake": "" }, h(P.BeforeLawyerCard, props))); });
    await act(async () => { await new Promise(r => setTimeout(r, 30)); });
    return { c, done: async () => { await act(async () => root.unmount()); c.remove(); } };
}

test("card: papers fact, three columns, lowest fees, no verdict words", async () => {
    api.__reset();
    api.__respond("searchLawyers", { data: { items: [
        { lawyer_profile: { hourly_rate: 3000 } }, { lawyer_profile: { hourly_rate: 1500 } }, { lawyer_profile: {} },
    ] } });
    api.__respond("listQuickReviewers", { data: [{ fee_pkr: 2500 }, { fee_pkr: 2000 }, { fee_pkr: null }] });
    const usual = docs.filter(d => d.tier === "usual");
    const docAnswers = usual.length ? { [usual[0].id]: "have" } : {};
    const { c, done } = await render({ docs, answers: docAnswers, form, formAnswers: answers0, province: "Punjab", T, lang: "en" });
    const card = c.querySelector("[data-before-lawyer]");
    assert.ok(card, "card not shown");
    if (usual.length) assert.match(c.querySelector("[data-papers-fact]").textContent, new RegExp(`You have 1 of ${usual.length} papers`));
    assert.ok(c.querySelector("[data-bl-papers]") && c.querySelector("[data-bl-unknown]") && c.querySelector("[data-bl-ask]"));
    assert.match(c.querySelector("[data-bl-unknown]").textContent, /you said Don't know/);
    assert.match(c.querySelector("[data-bl-consult]").textContent, /from Rs 1,500/);
    assert.match(c.querySelector("[data-bl-review]").textContent, /from Rs 2,000/);
    const text = card.textContent.toLowerCase();
    for (const w of ["win chance", "chance of winning", "strong case", "weak case", "case strength", "%"]) {
        assert.ok(!text.includes(w), `verdict-like text shown: ${w}`);
    }
    assert.equal(card.querySelectorAll("button").length, 0, "the card should not add buttons");
    await done();
});

test("card: no prices when the fee lookups fail", async () => {
    api.__reset();
    api.__respond("searchLawyers", { data: null, error: { message: "down" } });
    api.__respond("listQuickReviewers", { data: null, error: { message: "down" } });
    const { c, done } = await render({ docs, answers: {}, form, formAnswers: {}, province: "", T, lang: "en" });
    assert.doesNotMatch(c.querySelector("[data-bl-cheaper]").textContent, /Rs /);
    await done();
});

test("ModIntake shows the card on the review step, after the summary", () => {
    const src = readFileSync(new URL("../src/components/client/ModIntake.jsx", import.meta.url), "utf8");
    const card = src.indexOf("<BeforeLawyerCard");
    assert.ok(card > 0, "card not used");
    assert.ok(card < src.indexOf("data-form-answers"), "card is not above What you told us");
    assert.ok(card > src.indexOf("{step === 4 &&"), "card is outside the review step");
});
