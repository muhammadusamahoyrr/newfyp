/* Lawyer Settings (2026-12-09): Chrome filled the account email into the
 * settings search, taking it for the password form's username, so the section
 * list vanished behind "No setting matches". The search opts out of autofill
 * and the password form carries its own hidden username field. The same
 * hidden field sits beside every other password form (client Settings, lawyer
 * Profile), so the email never lands in a search or profile box.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/components/lawyer/SettingsPage.jsx", import.meta.url), "utf8");

test("the settings search is not an autofill target", () => {
    const tag = src.slice(src.indexOf('aria-label="Search settings"') - 200, src.indexOf("data-settings-search") + 120);
    assert.match(tag, /type="search"/);
    assert.match(tag, /autoComplete="off"/);
    assert.match(tag, /data-lpignore="true"/);
});

test("the change-password form has its own username field, before the current password", () => {
    const user = src.indexOf("data-pw-username");
    const cur = src.indexOf('id="st-cur"');
    assert.ok(user > 0 && user < cur, "no username field ahead of the current password");
    assert.match(src.slice(src.lastIndexOf("<input", user), user), /autoComplete="username"[^>]*hidden/);
});

test("every password form, client and lawyer, names its account for the browser", () => {
    for (const [file, n] of [["lawyer/SettingsPage.jsx", 2], ["lawyer/ProfilePage.jsx", 2], ["client/ModProfile.jsx", 2]]) {
        const s = readFileSync(new URL(`../src/components/${file}`, import.meta.url), "utf8");
        const count = (s.match(/data-pw-username/g) || []).length;
        assert.equal(count, n, `${file}: ${count} hidden username fields`);
        assert.equal((s.match(/autoComplete="username"[^>]*readOnly hidden/g) || []).length, n, `${file}: a username field is not hidden`);
    }
});

test("admin: the Account password form names its account, and admin searches skip autofill", () => {
    const read = f => readFileSync(new URL(`../src/components/admin/${f}`, import.meta.url), "utf8");
    const acct = read("AdminAccountSettings.jsx");
    assert.match(acct, /autoComplete="username"[^>]*readOnly hidden/);
    assert.match(acct, /label="Current password" type="password" autoComplete="current-password"/);
    assert.equal((acct.match(/autoComplete="new-password"/g) || []).length, 2);
    assert.match(read("AdminComponent.jsx"), /maxLength=\{maxLength\} autoComplete=\{autoComplete\}/, "Input drops autoComplete");
    for (const [f, mark] of [["AdminDashboard.jsx", 'aria-label="Search admin pages"'], ["AdminPayments.jsx", "data-pay-search"], ["AdminSystemSettings.jsx", "data-template-search"]]) {
        const s = read(f);
        const tag = s.slice(s.indexOf(mark), s.indexOf(mark) + 220);
        assert.match(tag, /autoComplete="off"/, `${f}: search can be autofilled`);
    }
});
