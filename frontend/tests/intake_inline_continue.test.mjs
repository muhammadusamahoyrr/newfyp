import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/components/client/ModIntake.jsx", import.meta.url), "utf8");

test("story box has an inline Continue beside Speak instead", () => {
  const foot = src.slice(src.indexOf('className="in-compose-foot"'));
  const block = foot.slice(0, foot.indexOf("</div>"));
  assert.match(block, /Speak instead/);
  assert.match(block, /data-step2-continue-inline/);
  assert.match(block, /onClick=\{\(\) => handleStep2Continue\(\)\}/);
});

test("inline Continue uses the same disabled rule as the footer Continue", () => {
  const rule = "disabled={advancing || !intakeToken || storyTooShort || evidenceFiles.some(f => f.uploading)}";
  const count = src.split(rule).length - 1;
  assert.equal(count, 2);
});

test("footer Continue is still there", () => {
  assert.match(src, /data-step2-continue\b(?!-)/);
});
