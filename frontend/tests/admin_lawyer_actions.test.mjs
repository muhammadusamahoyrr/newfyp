/* Admin actions on a lawyer, in the lawyer's details form (2026-12-09). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
function define(name, value) { Object.defineProperty(globalThis, name, { value, writable: true, configurable: true }); }
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "Element",
                    "Node", "Event", "MouseEvent", "KeyboardEvent", "getComputedStyle", "sessionStorage", "localStorage"]) {
    if (dom.window[name] !== undefined) define(name, dom.window[name]);
}
define("IS_REACT_ACT_ENVIRONMENT", true);
dom.window.confirm = () => true;

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const api = await import("./support/api-stub.mjs");
const { default: LawyerActions } = await import("../src/components/admin/LawyerActions.jsx");
const { LIGHT } = await import("../src/components/admin/themes.js");
const h = React.createElement;
const settle = (ms = 40) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

async function render(el) {
    const c = document.createElement("div"); document.body.appendChild(c);
    const root = createRoot(c);
    await act(async () => { root.render(el); }); await settle();
    return { c, root, unmount: async () => { await act(async () => root.unmount()); c.remove(); } };
}
const click = async (el) => { assert.ok(el, "missing control"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };
const type = async (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, v);
    await act(async () => { el.dispatchEvent(new Event("input", { bubbles: true })); });
};

test("an approved lawyer: View cases, Block, Reset, Modules and Revoke", async () => {
    api.__reset();
    api.__respond("adminUpdateUser", { data: { ok: true }, error: null });
    api.__respond("adminResetPassword", { data: { message: "Reset link sent", success: true }, error: null });
    api.__respond("adminProcessKYC", { data: { success: true, message: "KYC rejected · 1 upcoming appointment cancelled and the other side told" }, error: null });
    const went = []; const changes = [];
    const v = await render(h(LawyerActions, { T: LIGHT, go: (id, a) => went.push([id, a]), onChanged: p => changes.push(p),
        lawyer: { id: "L1", name: "Adnan", isActive: true, approved: true } }));
    try {
        await click(v.c.querySelector("[data-lawyer-cases]"));
        assert.deepEqual(went.at(-1), ["cases", { lawyerId: "L1", lawyerName: "Adnan" }]);
        await click(v.c.querySelector("[data-lawyer-block]"));
        assert.deepEqual(api.__calls("adminUpdateUser").at(-1).args, ["L1", { is_active: false }]);
        assert.deepEqual(changes.at(-1), { isActive: false });
        await click(v.c.querySelector("[data-lawyer-reset]"));
        assert.deepEqual(api.__calls("adminResetPassword").at(-1).args, ["L1"]);
        await click(v.c.querySelector("[data-lawyer-revoke]"));
        await click(v.c.querySelector("[data-revoke-confirm]"));
        assert.equal(api.__calls("adminProcessKYC").length, 0, "a reason is required");
        await type(v.c.querySelector("[data-revoke-form] textarea"), "Enrolment not confirmed");
        await click(v.c.querySelector("[data-revoke-confirm]"));
        assert.deepEqual(api.__calls("adminProcessKYC").at(-1).args, ["L1", false, "Enrolment not confirmed"]);
        assert.deepEqual(changes.at(-1), { kyc: "rejected" });
        assert.match(v.c.querySelector("[role=status]").textContent, /Approval revoked/);
    } finally { await v.unmount(); }
});

test("a closed account offers nothing that changes it; a not-approved one has no Revoke", async () => {
    api.__reset();
    let v = await render(h(LawyerActions, { T: LIGHT, lawyer: { id: "L2", name: "X", isActive: false, approved: true, closed: true } }));
    assert.equal(v.c.querySelector("[data-lawyer-block]"), null);
    assert.equal(v.c.querySelector("[data-lawyer-revoke]"), null);
    assert.equal(v.c.querySelector("[data-lawyer-reset]"), null);
    await v.unmount();
    v = await render(h(LawyerActions, { T: LIGHT, lawyer: { id: "L3", name: "Y", isActive: true, approved: false } }));
    assert.equal(v.c.querySelector("[data-lawyer-revoke]"), null);
    assert.ok(v.c.querySelector("[data-lawyer-block]"));
    await v.unmount();
});

test("both lawyer forms carry the actions; Case tracking filters by lawyer", () => {
    assert.match(read("components/admin/AdminLawyerMonitoring.jsx"), /<LawyerActions T=\{T\} go=\{go\}/);
    assert.match(read("components/admin/AdminKYCVerification.jsx"), /<LawyerActions T=\{T\} go=\{go\}/);
    const ct = read("components/admin/AdminCaseTracking.jsx");
    assert.match(ct, /lawyerId: lawyerF\?\.kind === "Lawyer"/);
    assert.match(ct, /data-lawyer-filter/);
    assert.match(read("components/admin/AdminLawyerMonitoring.jsx"), /<span style=\{\{ textAlign: "center" \}\}>Actions<\/span><\/div>/);
});

test("a client: View cases (client filter) and View payments; no Revoke", async () => {
    api.__reset();
    const went = [];
    const v = await render(h(LawyerActions, { T: LIGHT, role: "client", go: (id, a) => went.push([id, a]),
        lawyer: { id: "C1", name: "Sana Riaz", isActive: true } }));
    try {
        await click(v.c.querySelector("[data-lawyer-cases]"));
        assert.deepEqual(went.at(-1), ["cases", { clientId: "C1", clientName: "Sana Riaz" }]);
        await click(v.c.querySelector("[data-client-payments]"));
        assert.deepEqual(went.at(-1), ["payments", { search: "Sana Riaz" }]);
        assert.equal(v.c.querySelector("[data-lawyer-revoke]"), null);
        assert.ok(v.c.querySelector("[data-lawyer-block]") && v.c.querySelector("[data-lawyer-reset]") && v.c.querySelector("[data-lawyer-modules]"));
    } finally { await v.unmount(); }
});

test("the Users table opens a person's details with these actions; pages take the filters", () => {
    const um = read("components/admin/AdminUserManagement.jsx");
    assert.match(um, /data-user-view=\{u\._id\}/);
    assert.match(um, /<LawyerActions T=\{T\} go=\{go\} role=\{viewing\.role\}/);
    assert.match(read("components/admin/AdminCaseTracking.jsx"), /clientId: lawyerF\?\.kind === "Client"/);
    assert.match(read("components/admin/AdminPayments.jsx"), /useState\(args\?\.search \|\| ""\)/);
});
