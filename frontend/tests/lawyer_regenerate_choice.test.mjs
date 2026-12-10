import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isLessVerified, verificationRank } from "../src/lib/regenerateChoice.js";

const ok = n => Array.from({ length: n }, () => ({ support: "supported" }));
const good = { role: "assistant", content: "Answer", claims: ok(9) };
const caution = "Answer\n> Caution: Some claims in this response may not be fully supported by the retrieved law sections.";

test("a regenerated answer with a caution is less verified than a clean one", () => {
  assert.equal(isLessVerified({ content: caution, claims: [] }, good), true);
});

test("more unsupported claims is less verified", () => {
  const fresh = { content: "A", claims: [...ok(8), { support: "unsupported" }] };
  assert.equal(isLessVerified(fresh, good), true);
});

test("an equally or better verified answer replaces the old one", () => {
  assert.equal(isLessVerified({ content: "B", claims: ok(9) }, good), false);
  assert.equal(isLessVerified({ content: "B", claims: ok(4) }, { role: "assistant", content: caution, claims: [] }), false);
});

test("nothing to compare against keeps the new answer", () => {
  assert.equal(isLessVerified({ content: caution, claims: [] }, { role: "assistant", content: "x", claims: [] }), false);
  assert.equal(isLessVerified({ content: caution }, { role: "assistant", clarification: true, content: "?" }), false);
});

test("rank orders caution first, then unsupported", () => {
  assert.deepEqual(verificationRank({ content: caution, claims: [] }).slice(0, 2), [1, 0]);
});

const page = readFileSync(new URL("../src/components/lawyer/AILegalPage.jsx", import.meta.url), "utf8");
test("lawyer page folds a less-verified regeneration and keeps the earlier answer", () => {
  assert.match(page, /send\(question, \{ regenOf: i \}\)/);
  assert.match(page, /isLessVerified\(/);
  assert.match(page, /data-regen-kept/);
});
