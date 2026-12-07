/* adminListCases in the REAL api.js, against a mocked fetch (2026-12-05):
 * "not moving" is asked of the server as `stale=true`, and only when wanted. */
import test from "node:test";
import assert from "node:assert/strict";

async function loadApi(calls) {
    globalThis.BroadcastChannel = class { constructor() { this.onmessage = null; } postMessage() {} close() {} };
    globalThis.localStorage = {
        _v: {}, getItem(k) { return this._v[k] ?? null; },
        setItem(k, v) { this._v[k] = String(v); }, removeItem(k) { delete this._v[k]; },
    };
    globalThis.fetch = async (url, options = {}) => {
        calls.push({ url: String(url), options });
        return new Response(JSON.stringify({ items: [], total: 0 }), { status: 200, headers: { "content-type": "application/json" } });
    };
    return import("../src/lib/api.js");
}

test("stale is sent as a query flag only when asked for", async () => {
    const calls = [];
    const api = await loadApi(calls);
    await api.adminListCases({ page: 1, pageSize: 1, stale: true });
    await api.adminListCases({ page: 2, pageSize: 10, status: "open", search: "rent" });
    const q = calls.map(c => new URL(c.url, "http://x").searchParams);
    assert.match(calls[0].url, /\/admin\/cases\?/);
    assert.equal(q[0].get("stale"), "true");
    assert.equal(q[0].get("page_size"), "1");
    assert.equal(q[1].get("stale"), null, "an ordinary list is not filtered");
    assert.equal(q[1].get("status"), "open");
    assert.equal(q[1].get("search"), "rent");
});
