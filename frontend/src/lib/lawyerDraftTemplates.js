/* The lawyer drafter's starting points.
 *
 * WHY THE CATALOGUE WAS SHORT, AND WHAT CHANGED
 *
 * It once advertised fourteen document types of which only two had a body of
 * their own; the rest opened the same generic court-petition scaffold with the
 * card's title pasted on top. Those cards were removed: a card exists only when
 * it opens its own document.
 *
 * 2026-10-14: 24 templates with real bodies were added from the reference
 * library (lawyerTemplateLibrary.js, GENERATED -- see the generator named in its
 * header). Their Word formatting is kept: centred bold court headings, numbered
 * "That ..." paragraphs, bold clause headings, nested lists. The generator
 * corrects the legal errors found in the reference text (Dissolution under
 * DMMA 1939 s.2, not MFLO s.7; the Guardians and Wards Act; FIR registration
 * under CrPC s.22-A(6); plaint valuation and verification). They are starting
 * points: a lawyer reviews each before filing.
 *
 * Kept out of the component so it can be tested by import. */
import { escapeHtml } from "./escapeHtml.js";
import { LIBRARY } from "./lawyerTemplateLibrary.js";

export const BLANK_TEMPLATE = {
    id: 0,
    name: "Blank legal draft",
    cat: "General",
    // The law a card names: taken from what the body itself is drafted under.
    law: "Generic scaffold — no statute",
    desc: "A generic court-filing scaffold — introduction, facts, grounds, prayer. Not specific to any instrument; adapt it yourself.",
    icon: "📄",
    popular: false,
};

// The plaint is the instrument the pleading-requirements rules are keyed by.
const TEMPLATE_TYPE = { 2: "plaint_civil" };
const POPULAR = new Set([1, 2, 3, 4, 10]);

// Card fields only; the body is looked up by id in buildContent.
export const TEMPLATES = [
    ...LIBRARY.map(({ id, name, cat, law, desc, icon }) => ({
        id, name, cat, law, desc, icon, popular: POPULAR.has(id),
        ...(TEMPLATE_TYPE[id] ? { template_type: TEMPLATE_TYPE[id] } : {}),
    })),
    BLANK_TEMPLATE,
];

// Derived, so a category pill can never lead to an empty grid.
export const CATEGORIES = ["All", ...new Set(TEMPLATES.map(t => t.cat))];

const BODY = new Map(LIBRARY.map(t => [t.id, t.html]));

/* The editor's starting HTML for a template. Library bodies are fixed,
   generator-escaped HTML; anything else (the blank card, an unknown id) gets the
   generic scaffold, built from ESCAPED case data. */
export function buildContent(tmpl, caseObj) {
    // A template the admin uploaded (2026-12-08): its text, already cleaned
    // by the server, with the same [Field] placeholders the library uses.
    // A library card the server sent with its text (2026-12-09) is the same:
    // the server's copy is used, the bundled one is only the fallback.
    if (typeof tmpl?.html === "string") return tmpl.html;
    // Locked by its plan: never fall back to the bundled text (2026-12-09).
    if (tmpl?.locked) return "";
    const body = BODY.get(tmpl?.id);
    if (body) return body;

    const caseRef = escapeHtml(caseObj?.id || "[Case No.]");
    const clientRef = escapeHtml(caseObj?.client || "[Client Name]");
    const court = escapeHtml(caseObj?.court || "[Court Name]");
    const title = escapeHtml(tmpl?.name || BLANK_TEMPLATE.name);
    const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    return `IN THE COURT OF [COURT]\n\nCase Reference: ${caseRef}\n\n${title.toUpperCase()}\n\nIN THE MATTER OF: ${clientRef}\n\nBefore: ${court}\n\nDate: ${today}\n\n${"─".repeat(60)}\n\n1. INTRODUCTION\n\n[Nature of this filing and on whose behalf it is made.]\n\n2. FACTS\n\nThe relevant facts are as follows:\n\n   a) [State first material fact]\n   b) [State second material fact]\n   c) [State third material fact]\n\n3. GROUNDS\n\n   i.  [Ground one — legal basis]\n   ii. [Ground two — factual basis]\n\n4. PRAYER\n\n[Relief sought.]\n\n${"─".repeat(60)}\n\nDate: ${today}\t\t\t_______________________\n\t\t\t\t\t[Advocate Name]\n\t\t\t\t\tBar Council Enrollment No.: [__________]`;
}

/* The library as the server sent it (GET /documents/lawyer-templates,
 * 2026-12-09): the bundled cards the admin left visible, each with the
 * server's text and lock. `null` (the server was not reached) keeps the whole
 * bundled library, so drafting never breaks for want of the server. The blank
 * card is always offered. */
export function libraryFromServer(items) {
    if (!Array.isArray(items)) return TEMPLATES;
    const byId = new Map(items.map(i => [i.id, i]));
    return TEMPLATES.filter(t => t.id === BLANK_TEMPLATE.id || byId.has(t.id)).map(t => {
        const s = byId.get(t.id);
        if (!s) return t;
        return { ...t, locked: !!s.locked, plan: s.plan || "free", ...(typeof s.html === "string" ? { html: s.html } : {}) };
    });
}

/* An admin-uploaded template (GET /documents/uploaded-templates) as a card of
 * this catalogue (2026-12-08). Its id is the server's ("up_…"), never a number,
 * so it can never collide with a library id. */
export function uploadedCard(item) {
    return {
        id: item.id, name: item.label, cat: item.category || "General",
        law: item.source === "built-in" ? "From the client templates" : "Added by the admin",
        desc: item.source === "built-in" ? "A client template the admin shared with lawyers. Review it before filing."
            : "A template the admin added. Review it before filing.",
        icon: "📄", popular: false, uploaded: true, html: item.body_html ?? null,
        locked: !!item.locked, plan: item.plan || "free",
    };
}
