/* Admin > Lawyer Monitoring (2026-12-04).
 *
 * Two numbers were wrong: the average rating counted lawyers with no reviews
 * as 0 (4.5 shown as 2.79), and "N pending" was every lawyer not yet verified
 * (a closed account and a lawyer with no bar number) while the KYC queue was
 * empty. The rating is now the review-weighted mean of reviewed lawyers, and
 * the KYC column and card read the server's `kyc_state`.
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
const { DARK } = await import("../src/components/admin/themes.js");
const { LawyerMonitoring } = await import("../src/components/admin/AdminLawyerMonitoring.jsx");
const { createElement: h } = React;

const row = (id, name, extra) => ({ _id: id, full_name: name, email: `${id}@x.example`, bar_number: "B-1",
    specializations: ["civil"], kyc_verified: false, rating: 0, total_reviews: 0, experience_years: 3,
    active_cases: 0, completed_cases: 0, is_active: true, kyc_state: "not_submitted", ...extra });

async function mount() {
    const container = dom.window.document.createElement("div");
    dom.window.document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(h(LawyerMonitoring, { T: DARK })); });
    await act(async () => { await new Promise(r => setTimeout(r, 30)); });
    return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}

test("lawyer monitoring: rating ignores unreviewed lawyers; pending is the KYC queue", async () => {
    api.__reset();
    api.__respond("adminListLawyers", { data: [
        row("a", "Ayesha", { kyc_verified: true, kyc_state: "verified", rating: 4.0, total_reviews: 10 }),
        row("b", "Bilal", { kyc_verified: true, kyc_state: "verified", rating: 5.0, total_reviews: 30 }),
        row("c", "Closed", { kyc_state: "closed", is_active: false }),
        row("d", "No bar", { kyc_state: "not_submitted", bar_number: null }),
        row("e", "Waiting", { kyc_state: "waiting" }),
        row("f", "Rejected", { kyc_state: "rejected" }),
    ] });
    const ui = await mount();
    const text = ui.container.textContent;
    // (4.0*10 + 5.0*30) / 40 = 4.75; the old mean over all six was 1.50.
    assert.match(text, /Avg\. Rating\s*4\.75/);
    assert.match(text, /2 lawyers · 40 reviews/);
    // KYC card: 2 verified, and only the one in the queue is "waiting".
    assert.match(text, /KYC Verified\s*2/);
    assert.match(text, /1 waiting for review/);
    assert.doesNotMatch(text, /4 pending/);
    const badge = name => [...ui.container.querySelectorAll("[data-lawyer-row]")].find(r => r.textContent.includes(name))?.textContent || "";
    assert.match(badge("Closed"), /Account closed/);
    assert.match(badge("No bar"), /Not submitted/);
    assert.match(badge("Waiting"), /Waiting for review/);
    assert.match(badge("Rejected"), /Rejected/);
    assert.match(badge("Ayesha"), /Verified/);
    await ui.unmount();
});

test("lawyer monitoring: with nobody reviewed the rating is a dash, and nobody is waiting", async () => {
    api.__reset();
    api.__respond("adminListLawyers", { data: [row("x", "New", {}), row("y", "Other", { kyc_state: "verified", kyc_verified: true })] });
    const ui = await mount();
    assert.match(ui.container.textContent, /Avg\. Rating\s*—/);
    assert.match(ui.container.textContent, /None waiting for review/);
    await ui.unmount();
});

/* The dashboard's attention band lists only real, countable work; it used to
 * show a red "Review cases" every time. */
test("admin dashboard: the attention band shows only what is waiting", async () => {
    const { Dashboard } = await import("../src/components/admin/AdminDashboard.jsx");
    const mountDash = async () => {
        const container = dom.window.document.createElement("div");
        dom.window.document.body.appendChild(container);
        const root = createRoot(container);
        await act(async () => { root.render(h(Dashboard, { T: DARK, nav: () => {} })); });
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });
        return { container, unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
    };
    const band = c => c.querySelector("[data-attention]");

    api.__reset();
    api.__respond("adminGetAnalytics", { data: { total_users: 5, total_cases: 3, total_documents: 1, users_by_role: {}, cases_by_status: { open: 2, in_progress: 1 }, pending_kyc: 0 } });
    let ui = await mountDash();
    assert.match(band(ui.container).textContent, /Nothing needs attention right now/);
    assert.equal(band(ui.container).querySelectorAll("[data-attention-go]").length, 0, "a shortcut is shown as if it needed attention");
    await ui.unmount();

    api.__reset();
    api.__respond("adminGetAnalytics", { data: { total_users: 5, total_cases: 3, total_documents: 1, users_by_role: {}, cases_by_status: { pending_lawyer: 3 }, pending_kyc: 2 } });
    ui = await mountDash();
    assert.deepEqual([...band(ui.container).querySelectorAll("[data-attention-go]")].map(b => b.dataset.attentionGo), ["kyc", "cases"]);
    assert.match(band(ui.container).textContent, /2 KYC pending/);
    assert.match(band(ui.container).textContent, /3 cases waiting for a lawyer/);
    await ui.unmount();
});
