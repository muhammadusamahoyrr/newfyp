/* downloadCaseSummaryPdf in the REAL api.js (Module 2, 2026-12-05). */
import test from "node:test";
import assert from "node:assert/strict";

test("it asks for the case's summary.pdf with the id encoded", async () => {
    const calls = [];
    globalThis.BroadcastChannel = class { constructor() { this.onmessage = null; } postMessage() {} close() {} };
    globalThis.localStorage = { _v: {}, getItem(k) { return this._v[k] ?? null; }, setItem(k, v) { this._v[k] = String(v); }, removeItem(k) { delete this._v[k]; } };
    globalThis.fetch = async (url, options = {}) => {
        calls.push(String(url));
        return new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
    };
    const api = await import("../src/lib/api.js");
    const r = await api.downloadCaseSummaryPdf("C 1/x", "case-summary-C1.pdf");
    assert.match(calls[0], /\/cases\/C%201%2Fx\/summary\.pdf$/);
    assert.ok(r.error, "a failed download reports an error");
});
