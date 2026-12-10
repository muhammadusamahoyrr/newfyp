/* Agreement QA fixes (2026-12-09), the screens' side.
 * #1 Finish sends the adopted signature; #5 #18 the sign page keeps its token
 * for a reload, re-reads after a refusal and offers the signed copy; #8 expired
 * is said; #9 the lawyer sees a plain decline; #10 lists follow notifications;
 * #11 #12 unsaved work asks before it is lost; #13 #14 #15 follow-ups and
 * Request changes; #16 a follow-up's case is fixed; #17 deep links; #20
 * Overview; #25 counts and download errors; #26 filled buttons.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const client = read("components/client/ModAgreements.jsx");
const lawyer = read("components/lawyer/AgreementsPage.jsx");
const sign = read("app/sign/page.jsx");

test("#1 both sides sign with the signature shown on the paper", () => {
    for (const src of [client, lawyer]) {
        assert.match(src, /if \(!adopted\?\.data\) \{/);
        assert.match(src, /adopted\.method, adopted\.data, true\)/);
        assert.doesNotMatch(src, /signSig\.method, signSig\.data, true\)/);
    }
});

test("#5 #18 #22 the public sign page", () => {
    assert.match(sign, /window\.sessionStorage\.setItem\(TOKEN_KEY, tokenRef\.current\)/);
    assert.match(sign, /await refresh\(\);/);
    assert.match(sign, /data-download-executed/);
    assert.match(sign, /toLocaleDateString\('en-GB', PKT_DATE\)/);
    assert.match(read("lib/api.js"), /'\/agreements\/invitation\/executed-pdf'/);
});

test("#8 an expired agreement is not 'needs my signature' anywhere", () => {
    assert.match(client, /needsMySig: a\.status === "pending" && !!me && !me\.signed && !a\.expired/);
    assert.match(lawyer, /needsMySig: a\.status === "pending" && !!me && !me\.signed && !a\.expired/);
    assert.match(read("components/lawyer/DashboardPage.jsx"), /a\.status === "pending" && !a\.expired && mine\(a\)/);
    assert.match(read("lib/caseTodos.js"), /a\.status === "pending" && !a\.expired && userId/);
});

test("#9 #10 the lawyer page: decline reason, live list, reload after a refusal", () => {
    assert.match(lawyer, /data-declined-reason/);
    // The handler also re-reads the open agreement now (2026-12-09 QA 2).
    assert.match(lawyer, /startsWith\("agreement_"\)\) \{\s*reload\(\); setSummarySeq/);
    assert.match(read("components/lawyer/DashboardPage.jsx"), /useEffect\(\(\) => onNotification/);
});

test("#11 #12 unsaved work asks first", () => {
    assert.match(read("components/lawyer/DraftComposer.jsx"), /<div onClick=\{closeAsk\}/);
    assert.match(client, /window\.addEventListener\("beforeunload", warn\)/);
    assert.match(client, /if \(pageRef\.current === "create" && p !== "create" && !leaveBuilderOk\(\)\) return;/);
});

test("#13 #14 #15 #16 follow-ups and Request changes", () => {
    // Not when cancelled by the relationship ending (2026-12-09 QA 2).
    assert.match(client, /\(viewing\.createdBy === user\?\._id \|\| doc\?\.authorIsLawyer\) && DIY_BUILDER_ENABLED\s+&& viewing\.declined\.kind !== "cancelled"\s+&& !\(doc\?\.followups/);
    assert.match(client, /data-request-changes/);
    assert.match(client, /declineAgreement\(viewing\.id, declineReason, changes\)/);
    assert.match(client, /disabled=\{!matterOptions \|\| matterOptions\.state !== "ready" \|\| !!followup\}/);
});

test("#17 #20 #25 links, Overview, counts", () => {
    assert.match(client, /getAgreement\(focusAgreementId\)\.then/);
    assert.match(client, /onNavigate\("all", \{ filter: "Pending", focus: a\.id \}\)/);
    assert.match(client, /const more = \(meta\?\.total \?\? agmts\.length\) > agmts\.length \? "\+" : "";/);
    assert.match(client, /typeof error === "string" \? error : error\.message/);
    assert.match(read("components/client/ModOverview.jsx"), /!openIds\.has\(String\(a\.case_id \|\| ""\)\)/);
});

test("#26 the client's agreement buttons are filled", () => {
    assert.doesNotMatch(client, /: \{ background: "transparent", color: t\.textDim/);
    assert.doesNotMatch(client, /\.ag-nav\.back\{[^}]*background:transparent/);
    assert.doesNotMatch(client, /\.al-arch\{[^}]*background:transparent/);
});
