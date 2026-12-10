import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/components/lawyer/AILegalPage.jsx", import.meta.url), "utf8");

test("lawyer AI: no 'waiting on your answer' banner; the composer placeholder hints instead (2026-12-11)", () => {
    assert.doesNotMatch(src, /This thread is waiting on your answer/);
    assert.match(src, /pendingQuestion && !loading \? "Reply to the question above, or ask something new\.\.\."/);
});
