// Sub-type short forms — pure helpers (2026-12-08).
//
// The registry itself comes from the server (GET /intake/forms, see
// backend app/services/intake_forms.py); these helpers MIRROR its rules so the
// browser can show the right questions, documents and readiness instantly.
// The server re-checks everything on save: a form that does not belong to the
// chosen sub-type is refused there, whatever this file says.
//
// Must not import api.js (lib modules stay free of the network client).

export const DONT_KNOW = "dont_know";

export function label(obj, lang) {
    if (!obj) return "";
    return (lang === "ur" ? obj.ur : obj.en) || obj.en || "";
}

export function subtypesOf(registry, category) {
    return registry?.categories?.find(c => c.id === category)?.subtypes || [];
}

export function subtypeEntry(registry, category, subtype) {
    return subtypesOf(registry, category).find(s => s.id === subtype) || null;
}

export function formFor(registry, category, subtype) {
    const s = subtypeEntry(registry, category, subtype);
    return s ? registry?.forms?.[s.form_id] || null : null;
}

function condOk(cond, answers) {
    if (!cond) return true;
    if (Array.isArray(cond)) return cond.every(c => condOk(c, answers));
    const val = answers?.[cond.field];
    const want = cond.any || [];
    if (Array.isArray(val)) return val.some(v => want.includes(v));
    return want.includes(val);
}

export function visibleFields(form, answers) {
    return (form?.fields || []).filter(f => condOk(f.show_if, answers || {}));
}

function answered(v) {
    if (v == null) return false;
    if (Array.isArray(v)) return v.length > 0;
    return String(v).trim() !== "";
}

/** Required questions still unanswered ("Don't know" counts as an answer). */
export function missingRequired(form, answers) {
    return visibleFields(form, answers).filter(f => f.required && !answered(answers?.[f.id]));
}

/** Only the answers to questions that are visible — what the server keeps. */
export function cleanAnswers(form, answers) {
    const keep = new Set(visibleFields(form, answers).map(f => f.id));
    const out = {};
    for (const [k, v] of Object.entries(answers || {})) {
        if (!keep.has(k) || !answered(v)) continue;
        out[k] = typeof v === "string" ? v.trim() : v;
    }
    return out;
}

/** Toggle one option of a multi-choice answer; "Don't know" stands alone. */
export function toggleMulti(current, optionId) {
    const list = Array.isArray(current) ? current : [];
    if (optionId === DONT_KNOW) return list.includes(DONT_KNOW) ? [] : [DONT_KNOW];
    const without = list.filter(v => v !== DONT_KNOW);
    return without.includes(optionId) ? without.filter(v => v !== optionId) : [...without, optionId];
}

export function documentsFor(registry, category, subtype, answers) {
    const s = subtypeEntry(registry, category, subtype);
    const key = s ? s.form_id : "general";
    const items = registry?.documents?.[key] || registry?.documents?.general || [];
    return items.filter(d => condOk(d.show_if, answers || {}));
}

export function nextStepsFor(registry, category, subtype) {
    const s = subtypeEntry(registry, category, subtype);
    return (s && registry?.next_steps?.[s.form_id]) || [];
}

/** How complete the PAPERS are — never a case strength or chance of winning. */
export function papersReadiness(docs, docAnswers) {
    const a = docAnswers || {};
    const usual = docs.filter(d => d.tier === "usual");
    const have = usual.filter(d => a[d.id] === "have");
    const missing = usual.filter(d => a[d.id] === "no");
    const toCheck = docs.filter(d => a[d.id] === "unsure");
    const unanswered = docs.filter(d => !(d.id in a));
    let level;
    if (!usual.length) level = "not_applicable";
    else if (!usual.some(d => d.id in a)) level = "not_started";
    else if (have.length === usual.length) level = "ready";
    else if (have.length * 2 >= usual.length) level = "partly_ready";
    else level = "needs_documents";
    return { level, usualHave: have.length, usualTotal: usual.length, missing, toCheck, unanswered };
}

/** The "What do you want?" answers as a plain sentence, for the outcome field. */
export function wantedSentence(form, answers, lang) {
    const f = (form?.fields || []).find(x => x.id === "wanted");
    const v = answers?.wanted;
    if (!f || !Array.isArray(v) || !v.length || v.includes(DONT_KNOW)) return "";
    return v.map(id => label(f.options.find(o => o.id === id)?.label, lang)).filter(Boolean).join(", ");
}

/** The draft key a form's answers are kept under when the client switches away. */
export const draftKey = (category, subtype) => `${category}.${subtype}`;
