import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { profileChanges } from "../src/components/admin/AdminAccountSettings.jsx";

const src = readFileSync(new URL("../src/components/admin/AdminAccountSettings.jsx", import.meta.url), "utf8");

test("only changed fields are sent; a blank phone clears it", () => {
    const user = { full_name: "Faisal Nadeem", phone: "+923001234567" };
    assert.deepEqual(profileChanges(user, { name: "Faisal Nadeem", phone: "+923001234567" }), {});
    assert.deepEqual(profileChanges(user, { name: "  Faisal N  ", phone: "+923001234567" }), { full_name: "Faisal N" });
    assert.deepEqual(profileChanges(user, { name: "Faisal Nadeem", phone: "  " }), { phone: null });
    assert.deepEqual(profileChanges({ full_name: "A B" }, { name: "A B", phone: "03001234567" }), { phone: "03001234567" });
});

test("the Account page edits name and phone, keeps email read-only, lists devices", () => {
    assert.match(src, /updateMe\(changes\)/);
    assert.match(src, /label="Full name"/);
    assert.match(src, /label="Phone"/);
    assert.doesNotMatch(src, /label="Email"/, "the sign-in email must not be editable here");
    assert.match(src, /<SessionsPanel t=\{T\} onSignedOut=\{signedOut\} \/>/);
});

test("Save details is disabled until something changes; no 'Nothing to save' message", () => {
    assert.match(src, /disabled=\{profileSaving \|\| !dirty\}/);
    assert.doesNotMatch(src, /Nothing to save/);
});

test("admin password inputs have a show/hide eye", () => {
    const comp = readFileSync(new URL("../src/components/admin/AdminComponent.jsx", import.meta.url), "utf8");
    assert.match(comp, /type=\{isPw && shown \? "text" : type\}/);
    assert.match(comp, /data-pw-eye/);
    assert.match(comp, /aria-label=\{shown \? "Hide password" : "Show password"\}/);
});
