/* listAgreements in the REAL api.js (2026-12-06): Agreements turned off for
 * this user reads as "none", so Overview, My Cases, a case and the lawyer
 * dashboard do not show "could not load". Any other failure stays a failure. */
import test from "node:test";
import assert from "node:assert/strict";

let reply;
globalThis.BroadcastChannel = class { constructor() { this.onmessage = null; } postMessage() {} close() {} };
globalThis.localStorage = { _v: {}, getItem(k) { return this._v[k] ?? null; }, setItem(k, v) { this._v[k] = String(v); }, removeItem(k) { delete this._v[k]; } };
globalThis.fetch = async () => new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } });
const api = await import("../src/lib/api.js");

test("module_off is an empty list", async () => {
    reply = { status: 403, body: { detail: { code: "module_off", message: "This feature is turned off by the admin." } } };
    const r = await api.listAgreements();
    assert.equal(r.error, null);
    assert.deepEqual(r.data.items, []);
    assert.equal(r.moduleOff, true);
});

test("another 403 or a 500 is still an error", async () => {
    reply = { status: 403, body: { detail: { code: "not_a_party", message: "Not yours." } } };
    assert.ok((await api.listAgreements()).error);
    reply = { status: 500, body: { detail: "down" } };
    assert.ok((await api.listAgreements()).error);
});
