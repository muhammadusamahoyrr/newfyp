import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/components/client/ModIntake.jsx", import.meta.url), "utf8");

test("intake language is Urdu only when Urdu letters outnumber Latin ones", () => {
  const body = src.slice(src.indexOf("const intakeLanguage = () =>"));
  const fn = body.slice(0, body.indexOf("};") + 2);
  assert.doesNotMatch(fn, /\.test\(description\)\) return "ur"/);
  assert.match(fn, /if \(urdu > latin\) return "ur"/);
});
