import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/components/client/ModLawyers.jsx", import.meta.url), "utf8");

test("the review list and header re-read the server after the client adds or removes a review (2026-12-11)", () => {
    assert.match(src, /\}, \[selectedLawyer\?\._id, reviewsSeq\]\);/);
    const submit = src.slice(src.indexOf("const submitUserReview"), src.indexOf("// ── STAR RENDERER"));
    assert.match(submit, /setReviewsSeq\(n => n \+ 1\)/, "submit does not reload the reviews");
    const remove = src.slice(src.indexOf("const removeMyReview"), src.indexOf("const submitUserReview"));
    assert.match(remove, /setReviewsSeq\(n => n \+ 1\)/, "remove does not reload the reviews");
    assert.match(src, /setSelectedLawyer\(prev => \(prev && prev\._id === id/, "the header count is not updated");
});
