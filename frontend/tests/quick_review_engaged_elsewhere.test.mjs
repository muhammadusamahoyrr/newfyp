import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/components/client/documents/DocsDrafts.jsx", import.meta.url), "utf8");

test("quick review hides only lawyers who can take THIS document, not every hired lawyer (2026-12-11)", () => {
    assert.match(src, /const engagedIds = new Set\(shownLawyers\.map\(l => l\.id\)\);/);
    assert.doesNotMatch(src, /const engagedIds = new Set\(\(lawyers \|\| \[\]\)\.map/);
});
