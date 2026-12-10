import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/components/lawyer/AgreementsPage.jsx", import.meta.url), "utf8");

test("rows offer a menu with download and remove-from-my-list, never delete or edit", () => {
  assert.match(src, /function RowMenu\(/);
  assert.match(src, /"Download signed copy"/);
  assert.match(src, /"Remove from my list"/);
  assert.match(src, /"Restore to my list"/);
  const menu = src.slice(src.indexOf("function RowMenu("), src.indexOf("export function AgreementsPage"));
  assert.doesNotMatch(menu, /Delete|deleteAgreement|Edit agreement/);
});

test("download only for signed agreements; never hide one awaiting my signature", () => {
  const menu = src.slice(src.indexOf("function RowMenu("), src.indexOf("export function AgreementsPage"));
  assert.match(menu, /const canDownload = a\.status === "Executed"/);
  assert.match(menu, /const canArchive = archivedView \|\| !a\.needsMySig/);
});

test("Archived tab lists archived agreements through the server's archive filter", () => {
  assert.match(src, /data-folder="archived"/);
  assert.match(src, /archived: archivedView/);
  assert.match(src, /archiveAgreement\(a\.id\)/);
  assert.match(src, /unarchiveAgreement\(a\.id\)/);
});
