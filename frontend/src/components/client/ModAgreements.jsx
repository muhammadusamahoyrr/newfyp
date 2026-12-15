'use client';
// Paste your ModAgreements.jsx code here
import CountUp from "./CountUp.jsx";
import React, { useState, useRef, useCallback, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import { useT } from "./theme.js";
import { useToast } from "@/components/shared/Toast.jsx";
import Ic from "./Ic.jsx";
import { LIcon } from "./documents/icons.jsx";
// The Documents module's typeface (Nunito Sans), so the two paperwork
// modules read as one product (2026-10-11).
import { DOCS_FONT as AG_FONT } from "./documents/ui.jsx";
// The client theme's body face (clientTheme.js), as the Overview reads.
// Declared up here: CSS strings below interpolate it at module load.
const CLIENT_BODY_FONT = `"Hanken Grotesk", system-ui, sans-serif`;
import { Card, BtnPrimary, BtnOutline, ThemedInput, Badge } from "@/components/shared/shared.jsx";
import SignaturePad from "@/components/shared/SignaturePad.jsx";
import { useAuth } from "@/context/AuthContext.jsx";
import AgreementBody from "@/components/shared/AgreementBody.jsx";
import { textToAgreementHtml, agreementPlainText } from "@/lib/agreementHtml.js";
import { AGREEMENTS_VIEW_EVENT, takePendingAgreementsView, announceAgreementsView } from "@/lib/agreementsNav.js";
import { useAgreementBuilderOn } from "./useAgreementBuilder.js";
import { shortMatterTitle, fullMatterTitle } from "@/lib/matterTitle.js";
import { onNotification, matterHref } from "@/lib/notificationTarget.js";
import { useClientRouter } from "./clientNav.js";
import { isDraftCase, isEndedCase } from "@/lib/caseStatus.js";
import { AGREEMENT_TEMPLATES } from "./agreementTemplates.js";
import { getCase, listCases, listEngagements, previewAgreementBody, createAgreement, getAgreement, signAgreement, declineAgreement, listAgreements, searchLawyers, downloadExecutedAgreement, idempotencyKey, reissueAgreementInvitation, archiveAgreement, unarchiveAgreement, getAgreementPrefill, requestAgreementAmendment, withdrawAgreement } from "@/lib/api.js";

/* ══════════════════════════════════════════════════════
   MODULE: AGREEMENTS — 5-Step Wizard
══════════════════════════════════════════════════════ */



// ─────────────────────────────────────────────
//  ModAgreements — redesigned to match new UI screens
//  Pages: Dashboard → Templates → Create (4-step) → All Agreements
// ─────────────────────────────────────────────


// ── Theme tokens (passed in via useT() in host app, replicated here for self-contained demo) ──
const useTheme = useT;

// ── Shared micro-components ──────────────────
const Btn = ({ children, primary, outline, danger, style, disabled, onClick, ...p }) => {
    const t = useTheme();
    const base = {
        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
        fontFamily: "inherit", fontWeight: 600, fontSize: 13, cursor: disabled ? "not-allowed" : "pointer",
        border: "none", borderRadius: 10, padding: "10px 20px", transition: "all 0.18s", outline: "none",
        opacity: disabled ? 0.45 : 1,
    };
    const variants = primary
        ? { background: t.grad1, color: "#1A2E35", boxShadow: `0 4px 16px ${t.primaryGlow}` }
        : danger
            ? { background: `${t.danger}1A`, color: t.danger, border: `1.5px solid ${t.danger}` }
            : { background: t.inputBg, color: t.text, border: `1.5px solid ${t.border}` };
    return <button onClick={disabled ? undefined : onClick} style={{ ...base, ...variants, ...style }} {...p}>{children}</button>;
};

/* How far through signing, as a ring. The number stays beside it: a ring alone
   is a proportion, and "1 of 3" is the thing a person actually reads. */
const ProgressRing = ({ done, total, tone }) => {
    const t = useTheme();
    const pct = total > 0 ? Math.min(1, done / total) : 0;
    const r = 13, c = 2 * Math.PI * r;
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <svg width={32} height={32} style={{ transform: "rotate(-90deg)", flexShrink: 0 }}>
                <circle cx={16} cy={16} r={r} fill="none" stroke={t.border} strokeWidth={2.5} />
                <circle cx={16} cy={16} r={r} fill="none" stroke={tone} strokeWidth={2.5}
                    strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
                    strokeLinecap="round" style={{ transition: "stroke-dashoffset 0.4s" }} />
            </svg>
            <span style={{ fontSize: 13, color: t.textMuted, fontWeight: 600 }}>
                {done}/{total}
            </span>
        </div>
    );
};

/* Initials, not a photo: there are no avatars in this product, and a generic
   silhouette for everybody carries less information than two letters. */
const PartyAvatar = ({ name, tone, title }) => {
    const t = useTheme();
    const initials = (name || "?").trim().split(/\s+/).slice(0, 2)
        .map(w => w[0]).join("").toUpperCase() || "?";
    return (
        <div title={title || name} style={{
            width: 26, height: 26, borderRadius: "50%", flexShrink: 0,
            background: `${tone}22`, border: `1px solid ${tone}55`, color: tone,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 9.5, fontWeight: 800, letterSpacing: "0.2px",
        }}>{initials}</div>
    );
};

const StatusBadge = ({ status }) => {
    const t = useTheme();
    const map = {
        Signed: { bg: "rgba(77,212,163,0.15)", color: "#4DD4A3", border: "rgba(77,212,163,0.3)" },
        Pending: { bg: "rgba(255,200,87,0.15)", color: "#FFC857", border: "rgba(255,200,87,0.3)" },
        Rejected: { bg: "rgba(255,107,122,0.15)", color: "#FF6B7A", border: "rgba(255,107,122,0.3)" },
        Draft: { bg: "rgba(154,154,148,0.2)", color: "#ACACAA", border: "rgba(154,154,148,0.3)" },
        // DERIVED, not stored. `needsMySig` means this agreement is pending
        // AND waiting on the person reading the screen. The four stored
        // statuses are unchanged.
        "Needs Attention": { bg: "rgba(90,179,255,0.15)", color: "#5AB3FF", border: "rgba(90,179,255,0.35)" },
    };
    const s = map[status] || map.Draft;
    return (
        <span style={{
            fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 20,
            background: s.bg, color: s.color, border: `1px solid ${s.border}`
        }}>
            {status}
        </span>
    );
};

const Input = ({ style, ...p }) => {
    const t = useTheme();
    return (
        <input style={{
            background: t.inputBg, border: `1.5px solid ${t.border}`, color: t.text,
            borderRadius: 10, padding: "11px 14px", fontSize: 13, outline: "none", width: "100%",
            fontFamily: "inherit", boxSizing: "border-box",
            ...style
        }} {...p} />
    );
};



// ── TEMPLATE DATA ────────────────────────────
// Pakistani sample wording (2026-12-07), replacing the withdrawal notice. Not
// reviewed by a lawyer: the gallery says so. See agreementTemplates.js.
const TEMPLATES = AGREEMENT_TEMPLATES;

// ── REAL AGREEMENT HELPERS ───────────────────
/* A failed send needs a different action depending on WHY, and the sender is
   the only one who can take it. A provider's daily cap clears by itself; a hard
   rejection never will. Reporting every failure as "could not be emailed" left
   them with no way to tell those apart -- which is exactly how a Gmail daily
   sending limit looked identical to the software being broken. */
const DELIVERY_REASON = {
    provider_daily_limit:
        "the mail account has hit its daily sending limit \u2014 it resets within 24 hours",
    provider_temporarily_unavailable:
        "the mail provider deferred it \u2014 worth resending shortly",
    rejected_by_provider:
        "the mail provider rejected it \u2014 check the address is correct",
    email_not_configured:
        "no mail server is configured",
    no_email_on_file:
        "that account has no email address on file",
};
const deliveryReason = (code) => DELIVERY_REASON[code] || "the email did not go out";

const AG_STATUS_LABEL = { pending: "Pending", executed: "Signed", cancelled: "Rejected", draft: "Draft" };

// The tab label the user clicks, as the status the server filters on. "All"
// is deliberately absent: no key means no `status` parameter.
const AG_FILTER_STATUS = { Signed: "executed", Pending: "pending", Rejected: "cancelled" };

// Pakistan's calendar day (2026-12-09).
const AG_PKT_DAY = { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric" };

// Unsaved work in the builder (2026-12-09): read by the module's navigation,
// which asks before leaving it. One builder is mounted at a time.
const builderUnsaved = { current: false };
const leaveBuilderOk = () => !builderUnsaved.current
    || window.confirm("Leave the agreement you are writing? It has not been sent, and what you wrote will be lost.");

const mapAgreement = (a, myId) => {
    const parties = a.parties || [];
    const me = parties.find(p => p.user_id === myId);
    return {
        id: a.id || a._id,
        name: a.title || "Agreement",
        // NO `body` HERE. Gate 3F made the list light, and deriving the
        // displayed text from a list row is what made every agreement open as
        // "No content." beside a working Sign button. The body is fetched by
        // id when the document is opened -- see `openAgreement`.
        status: AG_STATUS_LABEL[a.status] || "Pending",
        rawStatus: a.status,
        parties,
        // PREFER THE SERVER'S COUNTS. It derives them from the parties on every
        // read (signing_progress), and it is the side that knows about an
        // external signer whose row carries no user_id. Counting here is the
        // fallback for a response that predates those fields.
        signedCount: a.signed_count ?? parties.filter(p => p.signed).length,
        totalParties: a.total_parties ?? parties.length,
        partiallySigned: a.partially_signed ?? null,
        // NO `expiresAt` HERE. `AgreementListItem` does not carry one, so
        // reading it off a row yields undefined and renders as "no expiry" for
        // every agreement -- the same shape of bug as the body in 3F. It comes
        // from the fetched document, below.
        createdBy: a.created_by || null,
        // Past its date it cannot be signed (2026-12-09): not "waiting on me".
        expired: !!a.expired,
        needsMySig: a.status === "pending" && !!me && !me.signed && !a.expired,
        authorIsLawyer: a.author_is_lawyer ?? null,
        date: a.created_at ? new Date(a.created_at).toLocaleDateString("en-GB", AG_PKT_DAY) : "",
        // An external signer has NO user_id, so `p.user_id !== myId` keeps them
        // — which is right — but `full_name` may be absent, and an empty name
        // in a dot-separated list reads as a missing party rather than an
        // invited one.
        counterparts: parties
            .filter(p => p.user_id !== myId)
            .map(p => p.full_name || p.email || "Invited signer")
            .join(" · "),
        // NO `eto` HERE either. Like the body, it is a property of the
        // DOCUMENT and the list does not carry it -- reading it off a row
        // yielded undefined, so the subtitle silently said "Awaiting first
        // signature" for agreements that were already executed. It now comes
        // from the fetched document.
        isEngagementLetter: !!a.engagement_id,
        // Who declined, when and why (2026-11-25). The server derives it from
        // its audit log without the IP address; it was never sent before, so a
        // declined agreement said "Rejected" and nothing else.
        declined: a.declined || null,
        // The matter it is for (board 7); shown by NAME, never the raw id.
        caseId: a.case_id || null,
    };
};

/* The client's own matters by id -> title, for the matter chip and filter
 * (board 7). Read once; a matter that cannot be named is shown generically. */
const useMatterNames = () => {
    const [names, setNames] = useState(null);   // null = loading/unknown
    useEffect(() => {
        let live = true;
        (async () => {
            const read = await readAllMatters();
            if (!read.ok) return;
            const out = {};
            read.cases.forEach(c => { if (c) out[String(c._id || c.id)] = c.title || "Untitled case"; });
            if (live) setNames(out);
        })().catch(() => {});
        return () => { live = false; };
    }, []);
    return names;
};

// Fetch + map the user's real agreements; returns [items, loading, reload]
const AGREEMENTS_PAGE_SIZE = 25;

/* The caller's agreements, one page at a time.
 *
 * 3F: the response is a page, not a bare array -- an `Array.isArray(data)`
 * check silently renders an empty list for every successful response.
 *
 * `total` is returned alongside the rows because a list that stops at its
 * page size is indistinguishable from a complete one. Asking for 50 and
 * ignoring the total is how somebody's 51st agreement stops existing. */
const AGREEMENTS_RETRY_MS = 1500;   // one retry after "could not reach the server"
const NOT_LINKED = "__not_linked";   // the Matter filter's "Not linked to a case"
const useMyAgreements = (userId, status = null, archived = false, caseId = null) => {
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [error, setError] = useState(null);

    // THE FILTER GOES TO THE SERVER. Filtering the loaded page client-side
    // means "Signed" shows only the executed agreements that happen to be in
    // the first 25 rows, and the count beside the tab is the count of that
    // slice -- so an older executed agreement simply is not there, with no
    // indication anything was withheld. Changing the filter is a new query, so
    // the page resets with it.
    useEffect(() => { setPage(1); }, [status, archived, caseId]);

    // Only the LAST read may land: a live refresh and a filter change can
    // overlap, and an older answer must not replace a newer one.
    const readSeq = useRef(0);
    const pageRef = useRef(page);
    pageRef.current = page;
    const reload = useCallback(() => {
        setLoading(true);
        const token = ++readSeq.current;
        // The matter filter is the server's too (case_id), for the same reason.
        // NOT_LINKED asks the server for agreements on no matter.
        const slice = caseId === NOT_LINKED ? { unlinked: true } : { case_id: caseId };
        // ONE quiet retry when the server could not be reached at all (status
        // 0: a dropped connection, the backend restarting). A live notice can
        // ask for a re-read at exactly that moment, and the list then showed
        // "Network error" over data that was fine a second later.
        const run = (attempt) => listAgreements({ page, page_size: AGREEMENTS_PAGE_SIZE, status, archived, ...slice })
            .then(({ data, error: readError, status: httpStatus }) => {
                if (token !== readSeq.current) return;
                const rows = data?.items;
                if (readError || !Array.isArray(rows)) {
                    if (httpStatus === 0 && attempt === 0) {
                        setTimeout(() => { if (token === readSeq.current) run(1); }, AGREEMENTS_RETRY_MS);
                        return;
                    }
                    setError(readError?.message || "Could not load agreements.");
                    setLoading(false);
                    return;
                }
                const mapped = rows.map(a => mapAgreement(a, userId));
                // Page 1 replaces, later pages append.
                setItems(prev => (page === 1 ? mapped : [...prev, ...mapped]));
                setTotal(data.total ?? mapped.length);
                setError(null);
                setLoading(false);
            }).catch(() => { if (token !== readSeq.current) return; setError("Could not load agreements."); setLoading(false); });
        run(0);
    }, [userId, page, status, archived, caseId]);
    useEffect(() => { reload(); }, [reload]);

    // LIVE (2026-11-25): a lawyer signing or declining used to leave this page
    // saying "Pending" until a manual reload. Any agreement notice re-reads
    // from page 1 (re-reading a later page would append it a second time).
    const reloadRef = useRef(reload);
    reloadRef.current = reload;
    useEffect(() => onNotification(n => {
        if (!String(n?.type || "").startsWith("agreement_")) return;
        if (pageRef.current === 1) reloadRef.current();
        else setPage(1);
    }), []);

    const loadMore = useCallback(() => {
        setLoading(true);
        setPage(p => p + 1);
    }, []);

    return [items, loading, reload, { total, loadMore, hasMore: items.length < total, error }];
};

// ── STEP PROGRESS BAR ────────────────────────
/* SEGMENTED (option D, chosen 2026-11-25): one rounded bar per step --
 * finished in the brand colour, the current one in the brand gradient, the
 * rest muted -- with the label under it. In the theme's own tokens, so Light
 * and Dark both work. */
const StepBar = ({ steps, current }) => (
    <ol aria-label="Steps" data-step-bar style={{
        listStyle: "none", margin: "0 0 28px", padding: 0,
        display: "grid", gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`, gap: 10,
    }}>
        {steps.map((s, i) => {
            const done = i < current, active = i === current;
            return (
                <li key={s} data-step={done ? "done" : active ? "current" : "todo"} aria-current={active ? "step" : undefined}
                    style={{ display: "flex", flexDirection: "column", gap: 9, minWidth: 0 }}>
                    <span aria-hidden="true" style={{
                        height: 8, borderRadius: 8, transition: "background .3s",
                        background: active ? "var(--brand-solid, linear-gradient(90deg,#3EE0A1,#2EC4D6))"
                            : done ? "var(--brand-text, #5EE6B0)" : "var(--line-strong, rgba(150,215,220,.22))",
                    }} />
                    <span style={{
                        fontSize: 14.5, fontWeight: active ? 800 : 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                        color: active ? "var(--ink, #F1F5F6)" : done ? "var(--brand-text, #5EE6B0)" : "var(--muted, #BFCACC)",
                    }}>
                        {s}
                        {done && <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}> (completed)</span>}
                    </span>
                </li>
            );
        })}
    </ol>
);

// ── PAGE: DASHBOARD ──────────────────────────
/* The Agreements dashboard (2026-10-11), in the Overview's look: its own
 * scoped CSS on [data-ag-dash], fed the client tokens. Every number and row is
 * the client's real agreements; nothing here is sample data. */
const AG_DASH_CSS = `[data-ag-dash]{display:flex;flex-direction:column;gap:18px;color:var(--ink)}
[data-ag-dash] .ad-card{position:relative;border-radius:18px;border:1px solid color-mix(in srgb,var(--brand-text) 14%,var(--line));background:radial-gradient(120% 110% at 100% 0%,color-mix(in srgb,var(--c,var(--brand-text)) 9%,transparent) 0%,transparent 55%),linear-gradient(180deg,color-mix(in srgb,var(--surface) 88%,#fff 12%),var(--surface));box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 -3px 0 rgba(0,0,0,.2),0 14px 28px -16px rgba(0,0,0,.7)}
[data-ag-dash] .ad-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px}
[data-ag-dash] .ad-head h1{margin:0;font-size:28px;font-weight:800;font-family:inherit;color:var(--ink)}
[data-ag-dash] .ad-head p{margin:5px 0 0;font-size:14px;color:var(--muted)}
[data-ag-dash] .ad-new{display:inline-flex;align-items:center;gap:8px;height:42px;padding:0 20px;border:0;border-radius:999px;background:linear-gradient(135deg,#12897f,#1c9c66);color:#fff;font:inherit;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 8px 20px -10px rgba(28,156,102,.85);transition:filter .15s,transform .12s}
[data-ag-dash] .ad-new:hover{filter:brightness(1.08)}
[data-ag-dash] .ad-new:active{transform:scale(.96)}
[data-ag-dash] .ad-new svg{transition:transform .3s cubic-bezier(.3,1.4,.5,1)}
[data-ag-dash] .ad-new:hover svg{transform:rotate(90deg)}
[data-ag-dash] .ad-need{display:flex;align-items:center;gap:14px;padding:14px 18px;border-color:color-mix(in srgb,var(--gold) 45%,transparent);background:linear-gradient(90deg,color-mix(in srgb,var(--gold) 14%,var(--surface-2)),var(--surface-2) 65%)}
[data-ag-dash] .ad-badge{width:38px;height:38px;flex:none;border-radius:50%;display:grid;place-items:center;background:#fff;color:#12897f;font-weight:800;font-size:15px;box-shadow:0 6px 14px -8px rgba(0,0,0,.6)}
[data-ag-dash] .ad-need b{display:block;font-size:15px}
[data-ag-dash] .ad-need small{display:block;margin-top:2px;font-size:13px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-ag-dash] .ad-go{display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 18px;border:0;border-radius:999px;background:linear-gradient(135deg,#12897f,#1c9c66);color:#fff;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer;flex:none;box-shadow:0 8px 20px -10px rgba(28,156,102,.85)}
[data-ag-dash] .ad-go:hover{filter:brightness(1.08)}
[data-ag-dash] .ad-go .arr{display:inline-block;transition:transform .2s}
[data-ag-dash] .ad-go:hover .arr{transform:translateX(3px)}
[data-ag-dash] .ad-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
[data-ag-dash] .ad-stat{display:flex;flex-direction:column;gap:12px;padding:18px 20px;transition:transform .2s cubic-bezier(.22,1,.36,1),box-shadow .2s,border-color .2s}
[data-ag-dash] .ad-stat:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--c) 45%,var(--line))}
[data-ag-dash] .ad-stat .top{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
[data-ag-dash] .ad-stat .lbl{font-size:13px;font-weight:600;color:var(--muted)}
[data-ag-dash] .ad-stat .n{font-size:32px;font-weight:800;line-height:1;font-family:inherit}
[data-ag-dash] .ad-ic{width:42px;height:42px;flex:none;border-radius:12px;display:grid;place-items:center;color:var(--c);background:color-mix(in srgb,var(--c) 17%,transparent)}
[data-ag-dash] .ad-acts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
[data-ag-dash] .ad-act{display:flex;align-items:center;gap:16px;padding:18px 20px;text-align:left;font:inherit;color:var(--ink);cursor:pointer;transition:border-color .2s,transform .2s}
[data-ag-dash] .ad-act:hover{border-color:color-mix(in srgb,var(--c) 50%,var(--line));transform:translateY(-2px)}
[data-ag-dash] .ad-act b{display:block;font-size:15.5px}
[data-ag-dash] .ad-act small{display:block;margin-top:3px;font-size:13px;color:var(--muted)}
[data-ag-dash] .ad-act .ad-ic{width:48px;height:48px}
[data-ag-dash] .ad-arrow{margin-left:auto;width:40px;height:40px;flex:none;border-radius:50%;display:grid;place-items:center;color:#04212A;background:var(--g,var(--c));box-shadow:0 8px 18px -10px color-mix(in srgb,var(--c) 70%,transparent),inset 0 1px 0 rgba(255,255,255,.35);transition:filter .2s,transform .2s,box-shadow .2s}
[data-ag-dash] .ad-act:hover .ad-arrow{filter:brightness(1.08);transform:translateX(3px);box-shadow:0 10px 22px -10px color-mix(in srgb,var(--c) 85%,transparent),inset 0 1px 0 rgba(255,255,255,.4)}
[data-ag-dash] .ad-recent{padding:0;overflow:hidden}
[data-ag-dash] .ad-recent-head{display:flex;align-items:center;justify-content:space-between;padding:14px 20px}
[data-ag-dash] .ad-recent-head h2{margin:0;font-size:16px;font-weight:700;font-family:inherit}
[data-ag-dash] .ad-btn{--a:var(--brand-text);display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 14px;border-radius:999px;border:1px solid color-mix(in srgb,var(--a) 38%,transparent);background:color-mix(in srgb,var(--a) 13%,var(--surface));color:var(--a);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;white-space:nowrap;transition:background .2s,color .2s,border-color .2s,transform .12s}
[data-ag-dash] .ad-btn:hover{background:var(--a);border-color:transparent;color:#04262c}
[data-ag-dash] .ad-btn:active{transform:scale(.95);filter:brightness(.9)}
[data-ag-dash] .ad-btn.solid{background:var(--a);border-color:transparent;color:#04262c}
[data-ag-dash] .ad-row{display:grid;grid-template-columns:40px minmax(0,1fr) 170px 110px 120px;gap:14px;align-items:center;width:100%;padding:13px 20px;border:0;border-top:1px solid var(--line);background:transparent;text-align:left;font:inherit;color:var(--ink)}
[data-ag-dash] .ad-row .ad-ic{width:40px;height:40px;border-radius:11px}
[data-ag-dash] .ad-row b{display:block;font-size:14.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-ag-dash] .ad-row small{display:block;margin-top:2px;font-size:12.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-ag-dash] .ad-bar{height:6px;border-radius:6px;background:var(--line);overflow:hidden}
[data-ag-dash] .ad-bar i{display:block;height:100%;border-radius:6px;background:var(--c)}
[data-ag-dash] .ad-prog small{margin-top:5px;font-size:12px}
[data-ag-dash] .ad-chip{display:inline-flex;align-items:center;justify-content:center;height:26px;padding:0 11px;border-radius:999px;font-size:12px;font-weight:700;color:var(--c);background:color-mix(in srgb,var(--c) 15%,transparent);white-space:nowrap;width:max-content}
[data-ag-dash] .ad-empty{padding:26px 20px 30px;border-top:1px solid var(--line);text-align:center;font-size:13.5px;color:var(--muted);line-height:1.6}
@media (prefers-reduced-motion:reduce){[data-ag-dash] *{transition:none!important}}`;

// One colour per kind of thing, as on the Overview.
/* The All agreements list (2026-10-11), the same look as the dashboard. */
const AG_ALL_CSS = `[data-ag-all] .al-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:18px}
[data-ag-all] .al-head h1{margin:0;font-size:28px;font-weight:800;font-family:inherit;color:var(--ink)}
[data-ag-all] .al-head p{margin:5px 0 0;font-size:14px;color:var(--muted)}
[data-ag-all] .al-search{display:flex;align-items:center;gap:8px;width:280px;height:42px;padding:0 16px;box-sizing:border-box;border-radius:999px;background:var(--surface);border:1px solid var(--line);color:var(--faint);transition:border-color .15s,box-shadow .15s}
[data-ag-all] .al-search:focus-within{border-color:var(--focus);box-shadow:0 0 0 3px var(--brand-soft)}
[data-ag-all] .al-search input{flex:1;min-width:0;border:0;outline:none;background:transparent;color:var(--ink);font:inherit;font-size:13.5px}
[data-ag-all] .al-search input::placeholder{color:var(--faint)}
[data-ag-all] .al-new{display:inline-flex;align-items:center;gap:8px;height:42px;padding:0 20px;border:0;border-radius:999px;background:linear-gradient(135deg,#12897f,#1c9c66);color:#fff;font:inherit;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 8px 20px -10px rgba(28,156,102,.85)}
[data-ag-all] .al-new:hover{filter:brightness(1.08)}
[data-ag-all] .al-new svg{transition:transform .3s cubic-bezier(.3,1.4,.5,1)}
[data-ag-all] .al-new:hover svg{transform:rotate(90deg)}
[data-ag-all] .al-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px}
[data-ag-all] .al-seg{display:flex;gap:4px;padding:4px;border-radius:999px;background:var(--surface);border:1px solid var(--line)}
[data-ag-all] .al-seg button{height:34px;padding:0 16px;border:0;border-radius:999px;background:var(--chip-n);color:var(--ink);font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;transition:background .15s,color .15s}
[data-ag-all] .al-seg button:hover{color:var(--ink);background:var(--hover-tint)}
[data-ag-all] .al-seg button[aria-pressed="true"]{background:var(--brand-solid,linear-gradient(135deg,#3EE0A1,#2EC4D6));color:var(--on-brand,#04212A);font-weight:700}
[data-ag-all] .al-arch{display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 14px;border-radius:999px;border:1px solid var(--line-strong);background:var(--surface-2);color:var(--ink);font:inherit;font-size:13px;font-weight:600;cursor:pointer;transition:background .15s,color .15s,border-color .15s}
[data-ag-all] .al-arch:hover{color:var(--ink);border-color:var(--muted)}
[data-ag-all] .al-arch[aria-pressed="true"]{background:var(--brand-solid,linear-gradient(135deg,#3EE0A1,#2EC4D6));color:var(--on-brand,#04212A);border-color:transparent}
[data-ag-all] .al-table{border-radius:18px;border:1px solid color-mix(in srgb,var(--brand-text) 14%,var(--line));background:linear-gradient(180deg,color-mix(in srgb,var(--surface) 88%,#fff 12%),var(--surface));box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 14px 28px -16px rgba(0,0,0,.7)}
[data-ag-all] .al-grid{display:grid;grid-template-columns:minmax(0,2.3fr) minmax(0,1.5fr) 120px 150px 150px;gap:16px;align-items:center;min-width:820px}
[data-ag-all] .al-th{padding:11px 22px;font-size:11px;font-weight:700;letter-spacing:.1em;color:var(--faint);background:color-mix(in srgb,var(--surface-2) 70%,transparent);border-radius:18px 18px 0 0;border-bottom:1px solid var(--line)}
[data-ag-all] .al-tr{padding:14px 22px;border-bottom:1px solid var(--line);cursor:pointer;transition:background .15s}
[data-ag-all] .al-tr:hover{background:color-mix(in srgb,var(--c) 7%,transparent)}
[data-ag-all] .al-ic{width:40px;height:40px;flex:none;border-radius:11px;display:grid;place-items:center;color:var(--c);background:color-mix(in srgb,var(--c) 17%,transparent)}
[data-ag-all] .al-title{font-size:14.5px;font-weight:600;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-ag-all] .al-sub{margin-top:2px;font-size:12.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-ag-all] .al-avs{display:flex;align-items:center}
[data-ag-all] .al-av{width:30px;height:30px;flex:none;border-radius:50%;display:grid;place-items:center;font-size:10.5px;font-weight:800;color:var(--c);background:color-mix(in srgb,var(--c) 20%,var(--surface));border:2px solid var(--surface);box-sizing:border-box}
[data-ag-all] .al-av+.al-av{margin-left:-8px}
[data-ag-all] .al-chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 11px;border-radius:999px;font-size:12px;font-weight:700;color:var(--c);background:color-mix(in srgb,var(--c) 15%,transparent);white-space:nowrap;width:max-content}
[data-ag-all] .al-chip i{width:6px;height:6px;border-radius:50%;background:currentColor}
[data-ag-all] .al-pbar{height:6px;border-radius:6px;background:var(--line);overflow:hidden}
[data-ag-all] .al-pbar i{display:block;height:100%;border-radius:6px;background:var(--c)}
[data-ag-all] .al-acts{display:flex;align-items:center;justify-content:flex-end;gap:4px}
[data-ag-all] .al-btn{--a:var(--brand-text);display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 14px;border-radius:999px;border:1px solid color-mix(in srgb,var(--a) 38%,transparent);background:color-mix(in srgb,var(--a) 13%,var(--surface));color:var(--a);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;white-space:nowrap;transition:background .2s,color .2s,border-color .2s,transform .12s}
[data-ag-all] .al-btn:hover{background:var(--a);border-color:transparent;color:#04262c}
[data-ag-all] .al-btn:active{transform:scale(.95);filter:brightness(.9)}
[data-ag-all] .al-btn.solid{background:var(--a);border-color:transparent;color:#04262c}
[data-ag-all] .al-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 22px;flex-wrap:wrap;font-size:12.5px;color:var(--muted)}
[data-ag-all] .al-empty{padding:44px 20px;text-align:center;color:var(--muted);font-size:13.5px;line-height:1.6}
[data-ag-all] .al-empty b{display:block;margin-bottom:4px;font-size:15px;color:var(--ink)}
@media (prefers-reduced-motion:reduce){[data-ag-all] *{transition:none!important}}`;

const AD_MINT = "#3ee0a1", AD_GOLD = "#f2c35e", AD_CYAN = "#6addeb", AD_LAV = "#b9a6f2", AD_CORAL = "#f28b80";

const AdIcon = ({ d, s = 20, w = 2 }) => (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const AD_PATH = {
    file: "M14 2H6v20h12V8zM14 2v6h6",
    pen: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
    clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
    check: "M5 12l4 4 10-10",
    plus: "M12 5v14M5 12h14",
    scale: "M12 3v18M7 21h10M5 7h14M5 7l-3 7a3.2 3.2 0 0 0 6 0L5 7zM19 7l-3 7a3.2 3.2 0 0 0 6 0l-3-7z",
    x: "M6 6l12 12M18 6L6 18",
    arrow: "M5 12h14M13 6l6 6-6 6",
};

/* How a row reads: its colour, chip, icon and the one button that moves it on. */
const rowLook = (a) => {
    if (a.expired) return { c: "#9aa8a6", chip: "Expired", icon: "x", act: "open" };
    if (a.needsMySig) return { c: AD_GOLD, chip: "Needs you", icon: a.isEngagementLetter ? "scale" : "pen", act: "sign" };
    if (a.status === "Signed") return { c: AD_MINT, chip: "Signed", icon: "check", act: "pdf" };
    if (a.status === "Rejected") return { c: AD_CORAL, chip: "Rejected", icon: "x", act: "open" };
    if (a.status === "Draft") return { c: "#9aa8a6", chip: "Draft", icon: "file", act: "open" };
    return { c: AD_CYAN, chip: "Pending", icon: a.isEngagementLetter ? "scale" : "file", act: "open" };
};

const PageDashboard = ({ onNavigate }) => {
    const { user } = useAuth();
    const toast = useToast();
    const DIY_BUILDER_ENABLED = useAgreementBuilderOn() === true;   // the server's switch
    const [agmts, loading, , meta] = useMyAgreements(user?._id);
    const waitingMe = agmts.filter(a => a.needsMySig);
    // Counted from the rows loaded; "+" says there are more than were read
    // (2026-12-09), so the tiles never claim to be complete when they are not.
    const more = (meta?.total ?? agmts.length) > agmts.length ? "+" : "";
    const stats = [
        // The server's total, not the loaded page's length.
        { label: "All agreements", val: meta?.total ?? agmts.length, c: AD_MINT, icon: "file" },
        { label: "Waiting on me", val: `${waitingMe.length}${more}`, c: AD_GOLD, icon: "pen", hot: waitingMe.length > 0 },
        { label: "Waiting on others", val: `${agmts.filter(a => a.status === "Pending" && !a.needsMySig && !a.expired).length}${more}`, c: AD_CYAN, icon: "clock" },
        { label: "Signed by everyone", val: `${agmts.filter(a => a.status === "Signed").length}${more}`, c: AD_LAV, icon: "check" },
    ];
    const download = async (a) => {
        const { error } = await downloadExecutedAgreement(a.id, `${a.name}.pdf`);
        // `error` is the server's message as a string (2026-12-09).
        if (error) toast.show("\u274c " + (typeof error === "string" ? error : error.message || "Could not download it"), "danger");
        else toast.show("\u2b07 Downloaded", "success");
    };
    const recent = agmts.slice(0, 5);
    return (
        <div data-ag-dash="">
            <style>{AG_DASH_CSS}</style>
            <header className="ad-head">
                <div>
                    <h1>Agreements</h1>
                    <p>Agreements you are part of, and the ones waiting on you.</p>
                </div>
                {DIY_BUILDER_ENABLED && (
                    <button type="button" className="ad-new" onClick={() => onNavigate("templates")}>
                        <AdIcon d={AD_PATH.plus} s={16} w={2.6} /> New agreement
                    </button>
                )}
            </header>

            {waitingMe.length > 0 && (
                <section className="ad-card ad-need" aria-label="Waiting for your signature">
                    <span className="ad-badge">{waitingMe.length}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                        <b>{waitingMe.length === 1 ? "1 agreement needs your signature" : `${waitingMe.length} agreements need your signature`}</b>
                        <small>{waitingMe.slice(0, 3).map(a => a.name).join(" · ")}</small>
                    </div>
                    <button type="button" className="ad-go" onClick={() => onNavigate("all", { filter: "Pending" })}>
                        Review now <span className="arr" aria-hidden="true"><LIcon name="arrowRight" size={15} stroke={2.2} /></span>
                    </button>
                </section>
            )}

            <div className="ad-stats">
                {stats.map(s => (
                    <div key={s.label} className="ad-card ad-stat" style={{ "--c": s.c }}>
                        <div className="top">
                            <span className="lbl">{s.label}</span>
                            <span className="ad-ic"><AdIcon d={AD_PATH[s.icon]} /></span>
                        </div>
                        <span className="n" style={s.hot ? { color: s.c } : undefined}><CountUp value={s.val} loading={loading} /></span>
                    </div>
                ))}
            </div>

            <div className="ad-acts">
                {/* "Create" is dropped while the builder is parked rather than
                    shown and redirected: a card that advertises a feature and
                    then lands somewhere else is its own small lie. */}
                {DIY_BUILDER_ENABLED && (
                    <button type="button" className="ad-card ad-act" style={{ "--c": AD_MINT, "--g": "linear-gradient(135deg,#3EE0A1,#2EC4D6)" }} onClick={() => onNavigate("templates")}>
                        <span className="ad-ic"><AdIcon d={AD_PATH.plus} s={22} w={2.4} /></span>
                        <span><b>Create an agreement</b><small>Start from a template or a blank page</small></span>
                        <span className="ad-arrow"><AdIcon d={AD_PATH.arrow} s={17} /></span>
                    </button>
                )}
                <button type="button" className="ad-card ad-act" style={{ "--c": AD_GOLD, "--g": "linear-gradient(135deg,#F6D27A,#EEA24E)" }} onClick={() => onNavigate("all", { filter: "Pending" })}>
                    <span className="ad-ic"><AdIcon d={AD_PATH.pen} s={22} /></span>
                    <span><b>Sign what's waiting</b><small>Opens your agreements that are still pending</small></span>
                    <span className="ad-arrow"><AdIcon d={AD_PATH.arrow} s={17} /></span>
                </button>
            </div>

            <section className="ad-card ad-recent" aria-label="Recent agreements">
                <div className="ad-recent-head">
                    <h2>Recent agreements</h2>
                    <button type="button" className="ad-btn" style={{ "--a": AD_CYAN }} onClick={() => onNavigate("all")}>See all</button>
                </div>
                {loading ? (
                    <div className="ad-empty">Loading…</div>
                ) : recent.length === 0 ? (
                    <div className="ad-empty">
                        {DIY_BUILDER_ENABLED
                            ? "No agreements yet. When a lawyer sends you an engagement letter, it appears here, or create one yourself."
                            : "No agreements yet. Agreements shared with you appear here for you to read and sign."}
                    </div>
                ) : recent.map(a => {
                    const look = rowLook(a);
                    const pct = a.totalParties ? Math.round((a.signedCount / a.totalParties) * 100) : 0;
                    const progress = a.status === "Signed" ? "All signed"
                        : `${a.signedCount} of ${a.totalParties} signed`;
                    return (
                        <div key={a.id} className="ad-row" style={{ "--c": look.c }}>
                            <span className="ad-ic"><AdIcon d={AD_PATH[look.icon]} s={18} w={look.icon === "check" ? 2.4 : 2} /></span>
                            <div style={{ minWidth: 0 }}>
                                <b>{a.name}</b>
                                <small>{a.isEngagementLetter ? "Engagement letter" : "Agreement"}{a.date ? ` · ${a.date}` : ""}</small>
                            </div>
                            <div className="ad-prog">
                                <div className="ad-bar"><i style={{ width: `${pct}%` }} /></div>
                                <small>{progress}</small>
                            </div>
                            <span className="ad-chip">{look.chip}</span>
                            {look.act === "sign" ? (
                                <button type="button" className="ad-btn solid" style={{ "--a": AD_MINT }} onClick={() => onNavigate("all", { filter: "Pending", focus: a.id })}>Sign</button>
                            ) : look.act === "pdf" ? (
                                <button type="button" className="ad-btn" style={{ "--a": AD_LAV }} onClick={() => download(a)}>PDF ↓</button>
                            ) : (
                                <button type="button" className="ad-btn" style={{ "--a": AD_CYAN }} onClick={() => onNavigate("all")}>Open</button>
                            )}
                        </div>
                    );
                })}
            </section>
        </div>
    );
};

// ── PAGE: TEMPLATE GALLERY ───────────────────
/* The gallery (2026-10-11), in the dashboard's look. The withdrawal notice is
 * said ONCE, above the grid, instead of the same paragraph in every card; each
 * card still carries a short "Under review" mark, so no card reads as ready. */
const AG_TPL_CSS = `[data-ag-tpl] .tp-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:18px}
[data-ag-tpl] .tp-head h1{margin:0;font-size:28px;font-weight:800;font-family:inherit;color:var(--ink)}
[data-ag-tpl] .tp-head p{margin:5px 0 0;font-size:14px;color:var(--muted)}
[data-ag-tpl] .tp-search{display:flex;align-items:center;gap:8px;width:260px;height:42px;padding:0 16px;box-sizing:border-box;border-radius:999px;background:var(--surface);border:1px solid var(--line);color:var(--faint);transition:border-color .15s,box-shadow .15s}
[data-ag-tpl] .tp-search:focus-within{border-color:var(--focus);box-shadow:0 0 0 3px var(--brand-soft)}
[data-ag-tpl] .tp-search input{flex:1;min-width:0;border:0;outline:none;background:transparent;color:var(--ink);font:inherit;font-size:13.5px}
[data-ag-tpl] .tp-search input::placeholder{color:var(--faint)}
[data-ag-tpl] .tp-note{display:flex;gap:14px;align-items:center;padding:14px 18px;margin-bottom:18px;border-radius:14px;background:color-mix(in srgb,var(--gold) 10%,var(--surface));border:1px solid color-mix(in srgb,var(--gold) 40%,transparent);font-size:13.5px;line-height:1.5;color:var(--ink)}
[data-ag-tpl] .tp-note b{color:var(--gold)}
[data-ag-tpl] .tp-note .ic{width:34px;height:34px;flex:none;border-radius:50%;display:grid;place-items:center;color:var(--gold);background:color-mix(in srgb,var(--gold) 20%,transparent)}
[data-ag-tpl] .tp-cats{display:flex;gap:4px;padding:4px;margin-bottom:18px;border-radius:999px;background:var(--surface);border:1px solid var(--line);width:max-content;max-width:100%;flex-wrap:wrap}
[data-ag-tpl] .tp-cats button{height:34px;padding:0 16px;border:0;border-radius:999px;background:var(--chip-n);color:var(--ink);font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;transition:background .15s,color .15s}
[data-ag-tpl] .tp-cats button:hover{color:var(--ink);background:var(--hover-tint)}
[data-ag-tpl] .tp-cats button[aria-pressed="true"]{background:var(--brand-solid);color:var(--on-brand);font-weight:700}
[data-ag-tpl] .tp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px}
[data-ag-tpl] .tp-card{position:relative;display:flex;flex-direction:column;gap:8px;padding:20px;border-radius:18px;text-align:left;font:inherit;color:var(--ink);cursor:pointer;border:1px solid color-mix(in srgb,var(--brand-text) 14%,var(--line));background:radial-gradient(120% 110% at 100% 0%,color-mix(in srgb,var(--c) 10%,transparent) 0%,transparent 55%),linear-gradient(180deg,color-mix(in srgb,var(--surface) 88%,#fff 12%),var(--surface));box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 -3px 0 rgba(0,0,0,.2),0 14px 28px -16px rgba(0,0,0,.7);transition:transform .2s cubic-bezier(.22,1,.36,1),border-color .2s,box-shadow .2s}
[data-ag-tpl] .tp-card:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--c) 50%,var(--line));box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 18px 30px -16px color-mix(in srgb,var(--c) 60%,#000)}
[data-ag-tpl] .tp-card:focus-visible{outline:2px solid var(--c);outline-offset:2px}
[data-ag-tpl] .tp-card.blank{border:1.5px dashed color-mix(in srgb,var(--c) 60%,transparent);background:transparent;box-shadow:none}
[data-ag-tpl] .tp-top{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:6px}
[data-ag-tpl] .tp-ic{width:46px;height:46px;flex:none;border-radius:13px;display:grid;place-items:center;color:var(--c);background:color-mix(in srgb,var(--c) 17%,transparent);transition:transform .25s cubic-bezier(.3,1.4,.5,1)}
[data-ag-tpl] .tp-card:hover .tp-ic{transform:scale(1.08) rotate(-4deg)}
[data-ag-tpl] .tp-flag{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 9px;border-radius:999px;font-size:11px;font-weight:700;color:var(--gold);background:color-mix(in srgb,var(--gold) 14%,transparent);white-space:nowrap}
[data-ag-tpl] .tp-tag{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--c)}
[data-ag-tpl] .tp-card h3{margin:0;font-size:16.5px;font-weight:700;font-family:inherit}
[data-ag-tpl] .tp-card p{margin:0;flex:1;font-size:13px;line-height:1.55;color:var(--muted)}
[data-ag-tpl] .tp-use{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:38px;margin-top:10px;border-radius:999px;font-size:13.5px;font-weight:700;color:var(--c);background:color-mix(in srgb,var(--c) 14%,transparent);border:1px solid color-mix(in srgb,var(--c) 35%,transparent);transition:background .2s,color .2s}
[data-ag-tpl] .tp-use .arr{display:inline-block;transition:transform .2s}
[data-ag-tpl] .tp-card:hover .tp-use{background:var(--c);color:#04262c;border-color:transparent}
[data-ag-tpl] .tp-card:hover .tp-use .arr{transform:translateX(3px)}
[data-ag-tpl] .tp-empty{padding:40px 20px;text-align:center;color:var(--muted);font-size:13.5px}
@media (prefers-reduced-motion:reduce){[data-ag-tpl] *{transition:none!important}}`;

/* Each template's colour and icon, by name. */
const TPL_LOOK = {
    "Employment Contract": { c: "#f2c35e", d: "M3 7h18v13H3zM9 7V4h6v3" },
    "Non-Disclosure Agreement": { c: "#b9a6f2", d: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4" },
    "Lease Agreement": { c: "#6addeb", d: "M3 11l9-8 9 8v10H3zM9 21v-6h6v6" },
    "Service Agreement": { c: "#6addeb", d: "M14 2H6v20h12V8zM14 2v6h6M9 13h6M9 17h4" },
    "Partnership Agreement": { c: "#b9a6f2", d: "M8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3 2.5-5 5-5s5 2 5 5M11 20c0-3 2.5-5 5-5s5 2 5 5" },
    "Freelancer Contract": { c: "#f2c35e", d: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6" },
};

const PageTemplates = ({ onNavigate, onSelectTemplate }) => {
    const [cat, setCat] = useState("All");
    const [search, setSearch] = useState("");
    const cats = ["All", "Employment", "NDA", "Lease", "Service", "Partnership"];
    const filtered = TEMPLATES.filter(tmpl =>
        (cat === "All" || tmpl.cat === cat || tmpl.name.toLowerCase().includes(cat.toLowerCase())) &&
        tmpl.name.toLowerCase().includes(search.toLowerCase())
    );
    const start = (tmpl) => { onSelectTemplate(tmpl); onNavigate("create"); };
    return (
        <div data-ag-tpl="">
            <style>{AG_TPL_CSS}</style>
            <header className="tp-head">
                <div>
                    <h1>Agreement templates</h1>
                    <p>Pick a starting point. You can change every word before anyone signs.</p>
                </div>
                <label className="tp-search">
                    <AdIcon d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3" s={16} />
                    <input aria-label="Search templates" placeholder="Search templates" value={search} onChange={e => setSearch(e.target.value)} />
                </label>
            </header>

            {/* Said once: the wording is sample text nobody has reviewed. */}
            <div className="tp-note" role="note" data-tpl-sample-note>
                <span className="ic"><AdIcon d="M12 3l10 18H2zM12 10v5M12 18h.01" s={17} w={2.2} /></span>
                <span><b>Sample wording for Pakistan.</b> Fill in every [bracket] and have your lawyer check the agreement before you send it for signature.</span>
            </div>

            <div className="tp-cats" role="group" aria-label="Filter by category">
                {cats.map(c => (
                    <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)}>{c}</button>
                ))}
            </div>

            <div className="tp-grid">
                {cat === "All" && !search && (
                    <button type="button" className="tp-card blank" style={{ "--c": AD_MINT }} onClick={() => start(null)}>
                        <div className="tp-top"><span className="tp-ic"><AdIcon d={AD_PATH.plus} s={22} w={2.4} /></span></div>
                        <span className="tp-tag">Your own</span>
                        <h3>Blank agreement</h3>
                        <p>Start from an empty page and write your own terms.</p>
                        <span className="tp-use">Start blank <span className="arr" aria-hidden="true"><LIcon name="arrowRight" size={15} stroke={2.2} /></span></span>
                    </button>
                )}
                {filtered.map(tmpl => {
                    const look = TPL_LOOK[tmpl.name] || { c: AD_CYAN, d: AD_PATH.file };
                    return (
                        <button key={tmpl.name} type="button" className="tp-card" style={{ "--c": look.c }} onClick={() => start(tmpl)}>
                            <div className="tp-top">
                                <span className="tp-ic"><AdIcon d={look.d} s={22} /></span>
                            </div>
                            <span className="tp-tag">{tmpl.cat}</span>
                            <h3>{tmpl.name}</h3>
                            <p>{tmpl.desc}</p>
                            <span className="tp-use">Start from this <span className="arr" aria-hidden="true"><LIcon name="arrowRight" size={15} stroke={2.2} /></span></span>
                        </button>
                    );
                })}
            </div>
            {filtered.length === 0 && <div className="tp-empty">No template matches. Try another word or category.</div>}
        </div>
    );
};

// ── PAGE: CREATE AGREEMENT (4 steps) ─────────
/* TOOLBAR_ACTIONS lived here: 24 formatting buttons -- bold, italic, headings,
   alignment, lists, tables, undo, redo -- rendered above the editor. Not one of
   them had an onClick. They hovered and did nothing.

   They were also describing something the editor cannot do. The body is a plain
   <textarea> producing plain text, stored in a field called `body_html`, so the
   toolbar promised rich formatting in both directions and delivered it in
   neither. The interim was a plain text box that looked like one.

   2026-10-11: the real thing, on the owner's decision. Every control below
   has a handler, and the body is now a declared rich format (`html`) that
   the server sanitises and the PDF and every viewer render -- so the
   formatting is delivered in both directions. See AgreementEditor. */


/* Mirrors `_MAX_BODY` in backend/app/schemas/agreement.py. The server refuses
   a longer body with a 422; counting here means the writer sees it coming. */
const MAX_BODY_CHARS = 300_000;

/* Things a draft needs a gap for. Bracketed so an unfilled one is obvious in
   the finished text rather than reading as a real value. */
const INSERTABLES = [
    { label: "Today's date", build: () => new Date().toLocaleDateString("en-GB",
        { day: "numeric", month: "long", year: "numeric" }) },
    { label: "Divider", build: () => "\n────────────────────────────\n" },
    { label: "[PARTY NAME]", build: () => "[PARTY NAME]" },
    { label: "[DATE]", build: () => "[DATE]" },
    { label: "[AMOUNT IN PKR]", build: () => "[AMOUNT IN PKR]" },
    { label: "[ADDRESS]", build: () => "[ADDRESS]" },
    { label: "[CNIC]", build: () => "[CNIC]" },
];

/* THE RICH EDITOR (2026-10-11). The body is `body_format: "html"`: what the
 * toolbar can make -- paragraphs, headings, bold, italic, underline,
 * strikethrough, alignment, lists, a quote, a divider -- and nothing else. The
 * server sanitises to exactly that allowlist and refuses a body it would have
 * to change (backend agreement_html), so the Review step shows the server's
 * canonical form and that is what is sent, hashed and signed.
 *
 * It replaced a plain-text bar whose note said bold and alignment could not be
 * offered: they could not while the body was plain text. It is no longer.
 *
 * The look is the lawyer drafting toolbar's, as the client's own copy, scoped
 * by [data-ag-tb]; it sticks to the top while the page scrolls under it. */
const AG_TB_CSS = `[data-ag-tb]{position:sticky;top:0;z-index:6;display:flex;align-items:center;gap:6px;margin-bottom:12px;padding:6px;border-radius:16px;border:1px solid var(--line);background:var(--surface);box-shadow:0 12px 24px -16px rgba(0,0,0,.8)}
[data-ag-tb] .tb-scroll{flex:1;min-width:0;display:flex;align-items:center;gap:2px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;padding:2px}
[data-ag-tb] .tb-scroll::-webkit-scrollbar{display:none}
[data-ag-tb] .tb-sep{flex:none;width:1px;height:22px;background:var(--line);margin:0 5px}
[data-ag-tb] .tb-btn{flex:none;position:relative;width:34px;height:34px;padding:0;border:0;border-radius:9px;background:transparent;color:var(--muted);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:background .15s,color .15s,transform .12s}
[data-ag-tb] .tb-btn:hover:not(:disabled){background:var(--hover);color:var(--ink)}
[data-ag-tb] .tb-btn:active:not(:disabled){transform:scale(.92)}
[data-ag-tb] .tb-btn[data-on="true"]{background:#3fd0e0;color:#062a30}
[data-ag-tb] .tb-btn:disabled{opacity:.4;cursor:not-allowed}
[data-ag-tb] .tb-pk{flex:none;display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 6px 0 8px;border-radius:9px;border:1px solid var(--line);background:var(--surface-2);color:var(--ink);font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;transition:border-color .15s}
[data-ag-tb] .tb-pk:hover,[data-ag-tb] .tb-pk[aria-expanded="true"]{border-color:#3fd0e0}
[data-ag-tb] .tb-pk > svg:first-child{color:var(--muted)}
[data-ag-tb] .tb-pk .v{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left}
[data-ag-tb] .tb-pk .chev{display:inline-flex;color:var(--muted);transition:transform .2s}
[data-ag-tb] .tb-pk[aria-expanded="true"] .chev{transform:rotate(180deg)}
.tb-pk-menu{position:fixed;z-index:80;font-family:${CLIENT_BODY_FONT};max-height:260px;overflow-y:auto;padding:5px;border-radius:12px;background:var(--surface);border:1px solid var(--line);box-shadow:0 18px 36px -14px rgba(0,0,0,.75);scrollbar-width:thin}
.tb-pk-menu button{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:7px 10px;border:0;border-radius:8px;background:transparent;color:var(--ink);font-size:13px;text-align:left;cursor:pointer;white-space:nowrap}
.tb-pk-menu button:hover{background:var(--hover)}
.tb-pk-menu button[aria-selected="true"]{background:color-mix(in srgb,#3fd0e0 18%,transparent);color:#3fd0e0;font-weight:700}
.tb-pk-menu .hint{font-size:11px;color:var(--faint);font-family:${CLIENT_BODY_FONT};font-weight:500}
[data-ag-tb] .tb-color input{position:absolute;inset:0;opacity:0;cursor:pointer}
[data-ag-tb] .tb-color i{position:absolute;left:9px;right:9px;bottom:5px;height:3px;border-radius:2px}
[data-ag-tb] .tb-drop{position:relative;flex:none}
[data-ag-tb] .tb-pick{height:34px;padding:0 12px;border-radius:9px;border:1px solid var(--line);background:var(--surface-2);color:var(--ink);font:inherit;font-size:13px;font-weight:600;display:inline-flex;align-items:center;gap:7px;cursor:pointer;transition:border-color .15s}
[data-ag-tb] .tb-pick:hover,[data-ag-tb] .tb-pick[aria-expanded="true"]{border-color:#3fd0e0}
[data-ag-tb] .tb-pick .chev{color:var(--muted);transition:transform .2s}
[data-ag-tb] .tb-pick[aria-expanded="true"] .chev{transform:rotate(180deg)}
[data-ag-tb] .tb-menu{position:absolute;top:42px;right:0;z-index:50;min-width:200px;max-height:300px;overflow-y:auto;padding:6px;border-radius:12px;background:var(--surface);border:1px solid var(--line);box-shadow:0 18px 36px -14px rgba(0,0,0,.7)}
[data-ag-tb] .tb-menu button{display:block;width:100%;text-align:left;padding:8px 12px;border:0;border-radius:8px;background:transparent;color:var(--ink);font:inherit;font-size:13px;cursor:pointer}
[data-ag-tb] .tb-menu button:hover{background:var(--hover)}
[data-ag-page] .tb-count{font-size:12px;color:var(--muted);font-weight:500;white-space:nowrap}
[data-ag-page]{padding:10px 10px 8px;border-radius:16px;border:1px solid var(--line);background:var(--surface-2)}
[data-ag-page] [data-ag-paper]{min-height:520px;margin:0;padding:40px 52px;box-sizing:border-box;border-radius:6px;background:#fff;color:#202a2f;font-family:'Source Serif 4',Georgia,serif;font-size:16px;line-height:1.8;outline:none;box-shadow:0 8px 24px rgba(0,0,0,.18)}
[data-ag-page] [data-ag-paper]:focus{box-shadow:0 0 0 3px rgba(63,208,224,.45),0 8px 24px rgba(0,0,0,.18)}
[data-ag-paper] p,[data-ag-paper] div{margin:0 0 10px}
[data-ag-paper] h1{font-size:1.45em;margin:4px 0 12px}
[data-ag-paper] h2{font-size:1.2em;margin:14px 0 8px}
[data-ag-paper] h3{font-size:1.05em;margin:12px 0 6px}
[data-ag-paper] ul,[data-ag-paper] ol{margin:0 0 10px;padding-left:1.6em}
[data-ag-paper] blockquote{margin:0 0 10px;padding:4px 0 4px 14px;border-left:3px solid #9fb6b2;color:#4a5a5e}
[data-ag-paper] hr{border:0;border-top:1px solid #d9dfe0;margin:14px 0}
[data-ag-paper] a{color:#1a5fb4;text-decoration:underline}`;

/* The header's title field: reads as the page's subtitle until touched. */
/* The builder in the Documents module's typeface (Nunito Sans), as the
 * Documents screens apply it (DOCS_FONT_CSS): forced, because client-wide
 * heading styles would otherwise win. NOT on the agreement's own text -- the
 * editor's paper ([data-ag-paper]) and anything marked [data-keep-font] (the
 * Review copy of the agreement, the typed signature) keep their faces. */
/* MATCHED TO THE CLIENT OVERVIEW (2026-11-25), not to Documents: the
 * Overview reads in the client theme's body face (Hanken Grotesk,
 * clientTheme.js) with Nunito Sans only for its big page heading. This module
 * had been all Nunito Sans, so it read differently from the dashboard. Applied
 * once, at the module root, so the dashboard, list, builder and the open
 * agreement all agree. */
/* The builder's small actions (Change, Done, Invite by email): a soft brand
 * tint that stands apart from the dark cards, in the theme's own tokens so
 * Light and Dark both work (2026-11-25). */
const TINT_BTN = {
    display: "inline-flex", alignItems: "center", justifyContent: "center", border: 0, borderRadius: 999,
    background: "var(--brand-soft, rgba(62,224,161,.13))", color: "var(--brand-text, #5EE6B0)",
    fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
};
const AG_FONT_CSS = `[data-ag-font], [data-ag-font] *:not([data-ag-paper]):not([data-ag-paper] *):not([data-keep-font]):not([data-keep-font] *) { font-family: ${CLIENT_BODY_FONT} !important; }
[data-ag-font] h1, [data-ag-font] [data-ag-page-title] { font-family: ${AG_FONT} !important; }
[data-ag-font] select option { background: var(--surface, #183840); color: var(--ink, #F1F5F6); }
[data-ag-font] .ag-tint { transition: background .15s, color .15s, transform .12s, box-shadow .15s; }
[data-ag-font] .ag-tint:hover { background: color-mix(in srgb, var(--brand-text, #5EE6B0) 24%, transparent) !important; color: var(--hover-ink, var(--brand-text)) !important; box-shadow: 0 0 0 1px color-mix(in srgb, var(--brand-text, #5EE6B0) 40%, transparent); }
[data-ag-font] .ag-tint:active { transform: scale(.96); }
[data-ag-font] .ag-tint:focus-visible, [data-ag-font] .ag-danger:focus-visible { outline: 2px solid var(--focus, #5EE6B0); outline-offset: 2px; }
[data-ag-font] .ag-danger { transition: background .15s, border-color .15s, transform .12s; }
[data-ag-font] .ag-danger:hover { background: color-mix(in srgb, var(--danger, #FF8A80) 24%, transparent) !important; border-color: var(--danger, #FF8A80) !important; }
[data-ag-font] .ag-danger:active { transform: scale(.96); }
[data-ag-font] .ag-pick { transition: border-color .15s, background .15s; }
[data-ag-font] .ag-pick:hover { border-color: color-mix(in srgb, var(--brand-text, #5EE6B0) 55%, transparent) !important; background: var(--hover-tint, rgba(62,224,161,.10)) !important; }
[data-ag-font] .ag-add { display: inline-flex; align-items: center; height: 30px; padding: 0 12px; border-radius: 999px; transition: background .15s, color .15s; }
[data-ag-font] .ag-pick:hover .ag-add { background: var(--brand-soft, rgba(62,224,161,.13)); }
[data-ag-font] .ag-pick:active .ag-add { transform: scale(.96); }`;
/* ^ The native dropdown list (Windows) drew white with the light theme text on
 * it -- unreadable. Options take the theme's surface and ink, in both modes. */

const AG_TITLE_CSS = `.ag-nav{display:inline-flex;align-items:center;gap:8px;height:42px;padding:0 20px;border-radius:999px;font:inherit;font-size:14px;font-weight:700;cursor:pointer;transition:background .2s,border-color .2s,color .2s,filter .2s,transform .12s}
.ag-nav svg{transition:transform .2s}
.ag-nav:active{transform:scale(.96)}
.ag-nav:focus-visible{outline:2px solid #3fd0e0;outline-offset:2px}
.ag-nav.back{border:1px solid var(--line-strong);background:var(--surface-2);color:var(--ink)}
.ag-nav.back:hover{background:var(--surface);border-color:var(--muted)}
.ag-nav.back:hover svg{transform:translateX(-3px)}
.ag-nav.next{border:0;background:linear-gradient(135deg,#12897f,#1c9c66);color:#fff;box-shadow:0 8px 20px -10px rgba(28,156,102,.85)}
.ag-nav.next:hover{filter:brightness(1.08)}
.ag-nav.next:hover svg{transform:translateX(3px)}
.ag-back{width:40px;height:40px;flex:none;display:grid;place-items:center;border-radius:50%;border:1px solid color-mix(in srgb,var(--brand-text,#5EE6B0) 30%,transparent);background:var(--brand-soft,rgba(62,224,161,.13));color:var(--brand-text,#5EE6B0);cursor:pointer;transition:background .2s,border-color .2s,color .2s,transform .12s,box-shadow .2s}
.ag-back svg{transition:transform .2s}
.ag-back:hover{background:var(--brand-solid,linear-gradient(135deg,#3EE0A1,#2EC4D6));border-color:transparent;color:var(--on-brand,#04212A);box-shadow:0 8px 20px -10px color-mix(in srgb,var(--brand-text,#5EE6B0) 80%,transparent)}
.ag-back:hover svg{transform:translateX(-3px)}
.ag-back:active{transform:scale(.93)}
.ag-back:focus-visible{outline:2px solid #3fd0e0;outline-offset:2px}
.ag-title{display:block;field-sizing:content;width:auto;min-width:160px;max-width:min(560px,60vw);margin-top:2px;padding:3px 8px;margin-left:-8px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--muted);font:inherit;font-size:14px;font-weight:600;outline:none;transition:border-color .15s,background .15s,color .15s}
.ag-title:hover{border-color:var(--line);color:var(--ink)}
.ag-title:focus{border-color:var(--hover-line,#3fd0e0);background:var(--surface-2,var(--surface));color:var(--ink)}`;
/* ^ The title edits IN PLACE (2026-11-25): it stays the width of its text and
 * the same size focused or not -- it used to jump to a 560px box on focus. */

// [command, Lucide icon, title, the state that lights it]
const TB_MARKS = [
    ["bold", "bold", "Bold"], ["italic", "italic", "Italic"], ["underline", "underline", "Underline"],
    ["strikeThrough", "strike", "Strikethrough"],
    ["subscript", "subscript", "Subscript"], ["superscript", "superscript", "Superscript"],
];
// [name, kind]. Must match FONT_FAMILIES on the server (agreement_html).
const TB_FONTS = [["Georgia", "Serif"], ["Times New Roman", "Serif"], ["Garamond", "Serif"],
    ["Arial", "Sans"], ["Verdana", "Sans"], ["Tahoma", "Sans"], ["Trebuchet MS", "Sans"],
    ["Calibri", "Sans"], ["Courier New", "Mono"]];
const TB_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 48];
const TB_ALIGN = [
    ["justifyLeft", "alignLeft", "Align left"], ["justifyCenter", "alignCenter", "Centre"],
    ["justifyRight", "alignRight", "Align right"], ["justifyFull", "alignJustify", "Justify"],
];
const LIT_BY = ["bold", "italic", "underline", "strikeThrough", "subscript", "superscript", "justifyLeft", "justifyCenter",
    "justifyRight", "justifyFull", "insertUnorderedList", "insertOrderedList"];

/* A compact picker for the toolbar: a small button showing the current value,
 * and a menu of choices. The menu is position:fixed, so the sideways-scrolling
 * strip cannot clip it, and every press keeps the editor's selection (mousedown
 * is cancelled), so the choice lands on the words that were selected. */
const TbPicker = ({ label, icon, value, shown, width, options, onPick }) => {
    const [open, setOpen] = useState(null);   // {top, left} while open
    const btnRef = useRef(null);
    const menuRef = useRef(null);
    useEffect(() => {
        if (!open) return undefined;
        // Anything outside the menu closes it -- but NOT the menu's own list
        // scrolling, which would otherwise shut it the moment it is scrolled.
        const close = (e) => { if (!menuRef.current?.contains(e.target)) setOpen(null); };
        const shut = () => setOpen(null);
        document.addEventListener("mousedown", close);
        window.addEventListener("resize", shut);
        document.addEventListener("scroll", close, true);
        return () => {
            document.removeEventListener("mousedown", close);
            window.removeEventListener("resize", shut);
            document.removeEventListener("scroll", close, true);
        };
    }, [open]);
    const toggle = () => {
        if (open) { setOpen(null); return; }
        const r = btnRef.current?.getBoundingClientRect();
        setOpen(r ? { top: r.bottom + 6, left: r.left } : { top: 0, left: 0 });
    };
    return (
        <>
            <button ref={btnRef} type="button" className="tb-pk" title={label} aria-label={label}
                aria-haspopup="listbox" aria-expanded={!!open}
                onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }} onClick={toggle}>
                <LIcon name={icon} size={14} />
                <span className="v" style={{ width }}>{shown}</span>
                <span className="chev"><LIcon name="chevronDown" size={13} /></span>
            </button>
            {/* In <body>: a transformed ancestor would otherwise make
                position:fixed relative to it, not to the window. The client
                theme's colours are on <body> too, so it is themed there. */}
            {open && typeof document !== "undefined" && createPortal(
                <div ref={menuRef} role="listbox" aria-label={label} className="tb-pk-menu"
                    style={{ top: open.top, left: open.left }}
                    onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}>
                    {options.map(o => (
                        <button key={o.value} type="button" role="option" aria-selected={o.value === value}
                            style={o.style} onClick={() => { setOpen(null); onPick(o.value); }}>
                            <span>{o.label}</span>{o.hint && <span className="hint">{o.hint}</span>}
                        </button>
                    ))}
                </div>,
                document.body,
            )}
        </>
    );
};

const AgreementEditor = ({ html, onChange }) => {
    const ref = useRef(null);
    const [on, setOn] = useState({});
    const [menu, setMenu] = useState(false);
    const canEdit = typeof document !== "undefined" && typeof document.execCommand === "function";

    // The page is the source of truth while typing; it is written only when
    // the value changes from outside, so the caret never jumps.
    useEffect(() => {
        if (ref.current && ref.current.innerHTML !== html) ref.current.innerHTML = html || "";
    }, [html]);

    const lightUp = useCallback(() => {
        if (!canEdit || typeof document.queryCommandState !== "function") return;
        const next = {};
        for (const c of LIT_BY) { try { next[c] = document.queryCommandState(c); } catch { next[c] = false; } }
        try { next.block = String(document.queryCommandValue("formatBlock") || "").toLowerCase(); } catch { next.block = ""; }
        // The pickers show what the caret is in, not a placeholder.
        try {
            const sel = window.getSelection();
            let el = sel?.anchorNode;
            if (el && el.nodeType !== 1) el = el.parentElement;
            if (el && ref.current?.contains(el)) {
                const cs = window.getComputedStyle(el);
                const fam = (cs.fontFamily || "").split(",")[0].trim().replace(/^['"]|['"]$/g, "");
                next.font = (TB_FONTS.find(([f]) => f.toLowerCase() === fam.toLowerCase()) || [""])[0];
                next.size = String(Math.round(parseFloat(cs.fontSize) || 16));
            }
        } catch { /* no computed style: keep the pickers as they are */ }
        setOn(prev => ({ ...prev, ...next }));
    }, [canEdit]);

    useEffect(() => {
        const onSel = () => {
            const sel = typeof window !== "undefined" && window.getSelection ? window.getSelection() : null;
            if (sel && ref.current && sel.anchorNode && ref.current.contains(sel.anchorNode)) lightUp();
        };
        document.addEventListener("selectionchange", onSel);
        return () => document.removeEventListener("selectionchange", onSel);
    }, [lightUp]);

    useEffect(() => {
        if (!menu) return undefined;
        const close = () => setMenu(false);
        document.addEventListener("click", close);
        return () => document.removeEventListener("click", close);
    }, [menu]);

    const sync = () => { if (ref.current) onChange(ref.current.innerHTML); lightUp(); };
    const run = (command, value = null) => {
        ref.current?.focus();
        if (canEdit) { try { document.execCommand(command, false, value); } catch { /* unsupported: no-op */ } }
        sync();
    };
    // Text at the caret. Where the browser has no editing commands it is
    // appended as a paragraph, so the button never silently does nothing.
    const insertText = (text) => {
        ref.current?.focus();
        let done = false;
        if (canEdit) { try { done = document.execCommand("insertText", false, text); } catch { done = false; } }
        if (!done && ref.current) {
            const p = document.createElement("p");
            p.textContent = text;
            ref.current.appendChild(p);
        }
        sync();
    };

    /* The browser writes font, size and colour as legacy <font> tags. They are
       turned into <span style> here -- the only form the server keeps -- with
       the size taken from the picker, never from the browser's 1-7 scale. */
    const fontsToSpans = (px) => {
        if (!ref.current) return;
        const made = [];
        for (const f of [...ref.current.querySelectorAll("font")]) {
            const span = document.createElement("span");
            const st = [];
            if (f.getAttribute("face")) st.push(`font-family:${f.getAttribute("face")}`);
            if (px && f.getAttribute("size") === "7") st.push(`font-size:${px}px`);
            if (f.getAttribute("color")) st.push(`color:${f.getAttribute("color")}`);
            if (st.length) span.setAttribute("style", st.join(";"));
            while (f.firstChild) span.appendChild(f.firstChild);
            f.replaceWith(span);
            made.push(span);
        }
        // Replacing the elements drops the selection; put it back over the
        // same words, so a font, size and colour can be chosen one after
        // another on one selection.
        if (made.length && typeof window !== "undefined" && window.getSelection && document.createRange) {
            const range = document.createRange();
            range.setStartBefore(made[0]);
            range.setEndAfter(made[made.length - 1]);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
        }
    };
    /* Sub- and superscript at a bare caret: the browser nests a second one
       instead of turning it off, so the caret is stepped out of the element. */
    const script = (command) => {
        const tag = command === "subscript" ? "SUB" : "SUP";
        const sel = typeof window !== "undefined" && window.getSelection ? window.getSelection() : null;
        if (sel && sel.isCollapsed && sel.anchorNode && ref.current?.contains(sel.anchorNode)) {
            let el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
            while (el && el !== ref.current && el.tagName !== tag) el = el.parentElement;
            if (el && el !== ref.current) {
                const after = document.createTextNode("\u200b");
                el.after(after);
                const range = document.createRange();
                range.setStart(after, 1);
                range.collapse(true);
                sel.removeAllRanges();
                sel.addRange(range);
                sync();
                return;
            }
        }
        run(command);
    };
    const runFont = (command, value, px) => {
        ref.current?.focus();
        if (canEdit) {
            try { document.execCommand("styleWithCSS", false, false); } catch { /* not supported */ }
            try { document.execCommand(command, false, value); } catch { /* unsupported: no-op */ }
        }
        fontsToSpans(px);
        sync();
    };
    const heading = (h) => run("formatBlock", on.block === h ? "<p>" : `<${h}>`);
    const addLink = () => {
        const url = typeof window !== "undefined" && window.prompt
            ? (window.prompt("Link address (https://… or mailto:…)", "https://") || "").trim() : "";
        if (!url) return;
        if (!/^(https?:\/\/|mailto:)[^\s"'<>]+$/i.test(url)) {
            if (typeof window !== "undefined" && window.alert) window.alert("Use a web address starting https:// or http://, or mailto:");
            return;
        }
        const sel = typeof window !== "undefined" && window.getSelection ? window.getSelection() : null;
        if (sel && !sel.isCollapsed) run("createLink", url);
        else run("insertHTML", `<a href="${url.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">${url.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</a>`);
    };
    const [colour, setColour] = useState("#c0392b");

    const btn = (key, label, title, onClick, lit) => (
        <button key={key} type="button" className="tb-btn" title={title} aria-label={title}
            aria-pressed={lit === undefined ? undefined : !!lit} data-on={lit ? "true" : undefined}
            onMouseDown={e => e.preventDefault()} onClick={onClick}>{label}</button>
    );
    const sep = (k) => <span key={k} className="tb-sep" aria-hidden="true" />;
    const used = (html || "").length;
    const near = used > MAX_BODY_CHARS * 0.9;

    return (
        <>
            <style>{AG_TB_CSS}</style>
            <div data-ag-tb="">
                {/* Scrolls sideways with no visible bar; a mouse wheel over it
                    moves it along, since a plain wheel has no sideways axis. */}
                <div className="tb-scroll" role="toolbar" aria-label="Text formatting"
                    onWheel={e => {
                        const el = e.currentTarget;
                        if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
                    }}>
                    {btn("undo", <LIcon name="undo" size={18} />, "Undo", () => run("undo"))}
                    {btn("redo", <LIcon name="redo" size={18} />, "Redo", () => run("redo"))}
                    {sep("s1")}
                    <TbPicker label="Font" icon="type" width={64}
                        value={on.font || ""} shown={on.font || "Default"}
                        options={TB_FONTS.map(([f, kind]) => ({ value: f, label: f, hint: kind, style: { fontFamily: f } }))}
                        onPick={f => runFont("fontName", f)} />
                    <TbPicker label="Text size" icon="textSize" width={20}
                        value={String(on.size || "16")} shown={on.size || "16"}
                        options={TB_SIZES.map(px => ({ value: String(px), label: String(px), hint: px === 16 ? "Normal" : null }))}
                        onPick={px => runFont("fontSize", "7", +px)} />
                    <label className="tb-btn tb-color" title="Text colour" aria-label="Text colour">
                        <LIcon name="baseline" size={18} />
                        <i style={{ background: colour }} />
                        <input type="color" value={colour} aria-label="Pick a text colour"
                            onChange={e => { setColour(e.target.value); runFont("foreColor", e.target.value); }} />
                    </label>
                    {sep("s2")}
                    {TB_MARKS.map(([c, name, title]) => btn(c, <LIcon name={name} size={18} />, title,
                        () => (c === "subscript" || c === "superscript" ? script(c) : run(c)), on[c]))}
                    {sep("s3")}
                    {TB_ALIGN.map(([c, name, title]) => btn(c, <LIcon name={name} size={18} />, title, () => run(c), on[c]))}
                    {sep("s4")}
                    {btn("ul", <LIcon name="list" size={18} />, "Bulleted list", () => run("insertUnorderedList"), on.insertUnorderedList)}
                    {btn("ol", <LIcon name="listOrdered" size={18} />, "Numbered list", () => run("insertOrderedList"), on.insertOrderedList)}
                    {sep("s5")}
                    {["h1", "h2", "h3"].map(h => btn(h, <LIcon name={`heading${h[1]}`} size={19} />, `Heading ${h[1]}`, () => heading(h), on.block === h))}
                    {sep("s6")}
                    {btn("quote", <LIcon name="quote" size={17} />, "Quote", () => run("formatBlock", "<blockquote>"), on.block === "blockquote")}
                    {btn("link", <LIcon name="link" size={17} />, "Link", addLink)}
                    {btn("hr", <LIcon name="minus" size={18} />, "Divider", () => run("insertHorizontalRule"))}
                    {btn("clear", <LIcon name="removeFormatting" size={18} />, "Clear formatting", () => run("removeFormat"))}
                </div>
                {/* Outside the scrolling strip, so its menu is not clipped. */}
                <div className="tb-drop">
                    <button type="button" className="tb-pick" aria-haspopup="menu" aria-expanded={menu}
                        onMouseDown={e => e.preventDefault()}
                        onClick={e => { e.stopPropagation(); setMenu(m => !m); }}>
                        <LIcon name="plus" size={15} /><span>Insert</span>
                        <span className="chev" style={{ display: "inline-flex" }}><LIcon name="chevronDown" size={14} /></span>
                    </button>
                    {menu && (
                        <div role="menu" className="tb-menu" onClick={e => e.stopPropagation()}>
                            {INSERTABLES.filter(it => it.label !== "Divider").map(it => (
                                <button key={it.label} type="button" role="menuitem"
                                    onMouseDown={e => e.preventDefault()}
                                    onClick={() => { setMenu(false); insertText(it.build()); }}>{it.label}</button>
                            ))}
                        </div>
                    )}
                </div>
            </div>
            <div data-ag-page="">
                <div ref={ref} data-ag-paper="" role="textbox" aria-multiline="true" aria-label="Agreement text"
                    contentEditable suppressContentEditableWarning
                    onInput={sync} onKeyUp={lightUp} onMouseUp={lightUp} />
                <div style={{ margin: "6px 4px 0", textAlign: "right" }}>
                    <span className="tb-count" title={`The server accepts up to ${MAX_BODY_CHARS.toLocaleString()} characters, formatting included`}
                        style={near ? { color: "var(--gold)", fontWeight: 700 } : undefined}>
                        {used.toLocaleString()} / {MAX_BODY_CHARS.toLocaleString()}
                    </span>
                </div>
            </div>
        </>
    );
};

/* The matters an agreement can be FOR (board 4, 2026-11-25): the client's live
 * matters that have a lawyer. A matter without one cannot be offered -- the
 * server refuses a linked agreement without its lawyer -- and how many were
 * left out is said, so a missing matter is not a mystery. */
// Drafts and ended matters are left out through the ONE shared rule
// (lib/caseStatus.js), not a local copy of it (2026-12-02).
const matterIsOver = (c) => isDraftCase(c) || isEndedCase(c);
/* Every one of the client's matters, page by page to the END (the server's
 * page size is 50). The cap is only a runaway guard far beyond any real
 * client; reaching it is REPORTED (`truncated`), never silent. */
const MATTER_PAGE_GUARD = 200;
export async function readAllMatters() {
    const cases = [];
    let page = 1, pages = 1;
    do {
        const r = await listCases({ page, page_size: 50 });
        if (r?.error || !Array.isArray(r?.data?.items)) return { ok: false, cases, truncated: false };
        cases.push(...r.data.items);
        pages = Number.isInteger(r.data.pages) ? r.data.pages : 1;
        page += 1;
    } while (page <= pages && page <= MATTER_PAGE_GUARD);
    return { ok: true, cases, truncated: page <= pages };
}
/* A matter's title is often the client's whole intake question (several
 * lines, mixed scripts). In a dropdown or a dialog heading it is cut short;
 * the full title stays in the chip's tooltip. */
export const shortTitle = (s, n = 60) => shortMatterTitle(s, n);   // the shared rule (lib/matterTitle.js)
/* How many matters were left out (no lawyer), as a COUNT: listing their
 * titles printed whole intake questions under the select. */
const hiddenNote = (n) => (n ? ` ${n} case${n === 1 ? "" : "s"} without a lawyer ${n === 1 ? "isn't" : "aren't"} listed.` : "");

export async function loadMatterOptions() {
    const read = await readAllMatters();
    if (!read.ok) return { state: "error" };
    const cases = read.cases;
    const e = await listEngagements();
    const engs = Array.isArray(e?.data) ? e.data : [];
    const live = cases.filter(c => c && !matterIsOver(c));
    const options = live.filter(c => c.lawyer_id).map(c => {
        const id = String(c._id || c.id);
        const hired = engs.find(x => x && x.lawyer_id === c.lawyer_id && String(x.case_id || "") === id && x.lawyer_name)
            || engs.find(x => x && x.lawyer_id === c.lawyer_id && x.lawyer_name);
        return { caseId: id, title: c.title || "Untitled case", caseNumber: c.case_number || null,
            lawyerId: c.lawyer_id, lawyerName: hired?.lawyer_name || "Your lawyer" };
    });
    return { state: "ready", options, hidden: live.filter(c => !c.lawyer_id).map(c => c.title || "A case"), truncated: read.truncated };
}

/* `matter` (board 2, 2026-11-25): when the builder is opened from a matter
 * ({caseId, title, caseNumber, lawyerId, lawyerName}), the agreement is for
 * that matter from the start: its lawyer is already a REQUIRED signer and the
 * send carries `case_id`. Null = a standalone agreement, as before. */
const PageCreate = ({ template, onNavigate, onDone, matter: startMatter = null, onBackToMatter = null, followup = null }) => {
    const t = useTheme();
    const toast = useToast();
    const { user } = useAuth();
    const [step, setStep] = useState(0);
    // The matter is the builder's own state (board 4): set by where the client
    // came from, or chosen with "For:", and changeable before sending.
    const [matter, setMatter] = useState(startMatter);
    const cameFromMatter = !!startMatter;
    const [matterOptions, setMatterOptions] = useState(null);   // null = not loaded
    const [choosingMatter, setChoosingMatter] = useState(false);
    const [matterNote, setMatterNote] = useState(null);
    // Where a sent agreement goes next (board 6): its matter's Documents tab,
    // or the Agreements list. With no choice made, back where they started.
    const router = useClientRouter();
    // The agreement just sent, so the matter page can highlight it.
    const sentIdRef = useRef(null);
    const finish = (where = (cameFromMatter && matter ? "matter" : "list")) => {
        if (where === "matter" && matter?.caseId) router.push(matterHref(matter.caseId, { tab: "documents", agreement: sentIdRef.current }));
        else onDone();
    };
    useEffect(() => {
        let live = true;
        loadMatterOptions().then(r => { if (live) setMatterOptions(r); })
            .catch(() => { if (live) setMatterOptions({ state: "error" }); });
        return () => { live = false; };
    }, []);
    const [title, setTitle] = useState(followup?.title || template?.name || "New Agreement");
    // HTML from here on (the rich editor). A template's plain text becomes one
    // paragraph per line, every character escaped.
    const [body, setBody] = useState(() => (followup
        ? (followup.body_format === "html" ? followup.body_html : textToAgreementHtml(followup.body_html || ""))
        : textToAgreementHtml(template?.body || "")));
    // The Review step's copy: the SERVER's canonical form of `body`, which is
    // what is sent, hashed and signed. {loading, body, error}.
    const [review, setReview] = useState(null);
    useEffect(() => {
        if (step !== 3) return undefined;
        let live = true;
        setReview({ loading: true, body: null, error: null });
        // The caret helper's zero-width spaces are not part of the agreement.
        Promise.resolve(previewAgreementBody(body.replace(/\u200b/g, ""))).then(res => {
            if (!live) return;
            const clean = res?.data?.body_html;
            if (res?.error || typeof clean !== "string") {
                setReview({ loading: false, body: null, error: res?.error?.message || "The text could not be checked. Try again." });
            } else if (!res.data.has_text) {
                setReview({ loading: false, body: null, error: "The agreement has no text. Go back and write it." });
            } else {
                setReview({ loading: false, body: clean, error: null });
            }
        }).catch(() => { if (live) setReview({ loading: false, body: null, error: "The text could not be checked. Try again." }); });
        return () => { live = false; };
    }, [step, body]);

    // SIGNERS, not a single counterparty. The backend takes 2-3 parties
    // (MAX_PARTIES), each either a registered user or an invited email address,
    // so the wizard carries a list. The creator is implicit and is NOT in it.
    //
    // Restored from the original builder design, which offered "Add Signers"
    // with an email option before the backend could honour either; the step was
    // narrowed to one registered counterparty in the meantime.
    const [signers, setSigners] = useState(() => (followup
        // A revision or amendment goes to the same people as the original.
        // Fixed: the server sends a follow-up only to the original's parties.
        ? (followup.parties || []).slice(0, 2).map(p => (p.user_id
            ? { kind: "user", user_id: p.user_id, name: p.full_name || "Signer", spec: "On the original agreement", required: true }
            : { kind: "email", email: p.email || "", name: p.full_name || "", required: true }))
        : matter?.lawyerId
        ? [{ kind: "user", user_id: matter.lawyerId, name: matter.lawyerName || "Your lawyer",
             spec: "Your lawyer on this case", required: true }]
        : []));   // {kind:'user'|'email', ...}
    const [cpList, setCpList] = useState([]);
    const [cpLoading, setCpLoading] = useState(true);
    const [cpSearch, setCpSearch] = useState("");
    const [fullName, setFullName] = useState("");
    // ONE SIGNATURE, IN THE SERVER'S VOCABULARY. This was five pieces of
    // state (mode, drawn, typed, uploaded, hasSig) plus a canvas ref and four
    // drawing handlers -- a second copy of the pad that now lives in
    // components/shared/SignaturePad.jsx. The copies had already diverged: the
    // drawn-signature capture fix was here, the honest upload limit was there.
    const [sig, setSig] = useState({ method: "canvas", data: "" });
    const [submitting, setSubmitting] = useState(false);
    // What the builder opened with; anything beyond it is unsaved work.
    const opened = useRef(null);
    if (opened.current === null) opened.current = { title, body, signers: JSON.stringify(signers) };
    const unsaved = !sentIdRef.current && (title !== opened.current.title || body !== opened.current.body
        || JSON.stringify(signers) !== opened.current.signers || !!sig.data);
    useEffect(() => {
        builderUnsaved.current = unsaved;
        if (!unsaved) return undefined;
        const warn = e => { e.preventDefault(); e.returnValue = ""; };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [unsaved]);
    useEffect(() => () => { builderUnsaved.current = false; }, []);
    // A revision or amendment stays on the original's case (the server holds
    // it there): show that case, and do not offer another (2026-12-09).
    useEffect(() => {
        if (!followup?.case_id || matter || matterOptions?.state !== "ready") return;
        const found = (matterOptions.options || []).find(o => o.caseId === followup.case_id);
        setMatter(found || { caseId: followup.case_id, title: "The original agreement's case" });
    }, [followup?.case_id, matter, matterOptions]);
    // The one-time links for invited signers, shown ONCE after a successful
    // send. The server stores only each token's hash, so this is the only
    // moment they can be read — closing this panel without copying them means
    // issuing a fresh invitation.
    const [sentLinks, setSentLinks] = useState(null);
    // Addresses that turned out to have accounts, reported by the server.
    const [accountNotifs, setAccountNotifs] = useState([]);
    // SHOWN BESIDE THE BUTTON, not only as a toast. Toasts render at the top of
    // the page; this button is at the bottom of a long scrolled review step, so
    // a refusal could be reported and never seen.
    const [sendError, setSendError] = useState(null);
    // ONE key per send INTENT, minted when the wizard opens and kept across
    // retries. A key minted at click time would be new on every click, which is
    // exactly the case the server's idempotency receipt exists to stop: a
    // double-click or a retry after a timeout creating two signed agreements.
    const sendKeyRef = useRef(idempotencyKey());

    const STEPS = ["Edit Agreement", "Add Signers", "Your Signature", "Review & Send"];
    const followupBanner = followup ? (
        <div role="note" data-followup-banner style={{ marginBottom: 16, padding: "12px 16px", borderRadius: 14,
            background: `${t.accent || "#3EE0A1"}14`, border: `1px solid ${t.accent || "#3EE0A1"}45`, color: t.text, fontSize: 13.5, lineHeight: 1.55 }}>
            <b>{followup.mode === "amend" ? "Preparing an amendment" : "Revising after changes were requested"}</b>
            <div style={{ color: t.textMuted, marginTop: 2 }}>{followup.mode === "amend"
                ? "The signed agreement stays as it is. Change only what needs changing below; everyone signs this amendment."
                : "The declined agreement stays closed. Make the changes below and send the revised version."}</div>
            {(followup.changes || []).length > 0 && (
                <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                    {followup.changes.map((c, i) => <li key={i}>{c.clause ? <b>{c.clause}: </b> : null}{c.request}</li>)}
                </ul>
            )}
        </div>
    ) : null;

    // The creator plus this many others. Mirrors MAX_PARTIES on the server; the
    // server refuses beyond it either way, and the UI should not offer what
    // would be refused.
    const MAX_SIGNERS = 2;

    const addUserSigner = (l) => setSigners(prev =>
        prev.length >= MAX_SIGNERS || prev.some(x => x.user_id === l._id)
            ? prev
            : [...prev, { kind: "user", user_id: l._id, name: l.name, spec: l.spec }]);

    const addEmailSigner = () => setSigners(prev =>
        prev.length >= MAX_SIGNERS
            ? prev
            : [...prev, { kind: "email", email: "", name: "" }]);

    const updateSigner = (i, patch) => setSigners(prev =>
        prev.map((x, n) => (n === i ? { ...x, ...patch } : x)));

    // The matter's lawyer cannot be removed while the agreement is for that
    // matter: the server refuses a linked agreement without them.
    const removeSigner = (i) => setSigners(prev => (prev[i]?.required ? prev : prev.filter((_, n) => n !== i)));

    /* Choose what the agreement is FOR (board 4). The previous matter's lawyer
     * goes (signers added by hand stay); the new matter's lawyer comes in as
     * REQUIRED -- already in the list, they are marked required instead of
     * added twice. No room for them: nothing changes, and it is said. A change
     * of matter is a different request, so it gets a fresh idempotency key. */
    /* What choosing `next` does to the signers, worked out BEFORE anything
     * changes (board 5): who goes, who comes in as required, who stays. */
    const planMatter = (next) => {
        const required = signers.find(s => s.required) || null;
        const others = signers.filter(s => !s.required).map(s => ({ ...s, required: false }));
        const nameOf = s => s.name || s.email || "An invited signer";
        if (!next) return { ok: true, signers: others, removed: required ? [nameOf(required)] : [], added: null, kept: others.map(nameOf) };
        if (required && required.user_id === next.lawyerId) {
            // Same lawyer on both matters: they simply stay required.
            return { ok: true, signers: [{ ...required, name: next.lawyerName || required.name }, ...others], removed: [], added: null,
                kept: [`${nameOf(required)} (required)`, ...others.map(nameOf)] };
        }
        const already = others.find(s => s.kind === "user" && s.user_id === next.lawyerId);
        if (!already && others.length >= MAX_SIGNERS) {
            return { ok: false, note: `${next.lawyerName} must sign an agreement on "${next.title}". Remove a signer first to link it.` };
        }
        const rest = already ? others.filter(s => s !== already) : others;
        return {
            ok: true,
            signers: [{ ...(already || { kind: "user", user_id: next.lawyerId }), name: next.lawyerName, spec: "Your lawyer on this case", required: true }, ...rest],
            removed: required ? [nameOf(required)] : [], added: next.lawyerName, kept: rest.map(nameOf),
        };
    };
    // A change of a matter ALREADY chosen waits for a yes (board 5); the first
    // choice applies at once (nothing is taken away).
    const [pendingMatter, setPendingMatter] = useState(null);   // {next, plan}
    // The FOR select shows on step 1 (nothing chosen yet) or after "Change";
    // every other moment a compact chip says what it is for (2026-11-25).
    const showForSelect = choosingMatter || (step === 0 && !matter);
    // The one-line note under the FOR select: short, so it fits on one line.
    const forHelp = !matterOptions ? "Loading your cases…"
        : matterOptions.state !== "ready" ? "Couldn't load your cases. It can still be sent unlinked."
        : matterOptions.options.length
            ? `Its lawyer signs too.${hiddenNote(matterOptions.hidden.length)}`
            : "None of your cases has a lawyer yet.";
    const requestMatter = (next) => {
        setMatterNote(null);
        if ((matter?.caseId || null) === (next?.caseId || null)) { setChoosingMatter(false); return; }
        const plan = planMatter(next);
        if (!plan.ok) { setMatterNote(plan.note); return; }
        if (matter) { setPendingMatter({ next, plan }); return; }
        chooseMatter(next, plan);
    };
    const chooseMatter = (next, plan = planMatter(next)) => {
        setMatterNote(null);
        if (!plan.ok) { setMatterNote(plan.note); return false; }
        setSigners(plan.signers);
        if ((matter?.caseId || null) !== (next?.caseId || null)) sendKeyRef.current = idempotencyKey();
        setMatter(next);
        setChoosingMatter(false);
        return true;
    };

    // A party the server will accept: an email signer needs a plausible address.
    const signersReady = signers.length > 0 && signers.every(sg =>
        sg.kind === "user" ? !!sg.user_id : /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(sg.email || ""));

    // Verified lawyers are the counterparties available on the platform
    useEffect(() => {
        searchLawyers({ page_size: 50 }).then(({ data }) => {
            const items = Array.isArray(data) ? data : (data?.items || []);
            setCpList(items.map(l => ({
                _id: l._id,
                name: l.full_name || "Lawyer",
                spec: ((l.lawyer_profile?.specializations || [])[0] || "General Practice").replace(/_/g, " "),
                avatar: (l.full_name || "L").split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase(),
            })));
            setCpLoading(false);
        }).catch(() => setCpLoading(false));
    }, []);

    // Canvas drawing
    // One definition of "there is a signature", used by the step guard and by
    // the submit handler, so the two cannot disagree about whether the wizard
    // is complete.
    const signatureReady = !!sig.data;

    const nav = (n) => {
        if (n > step && step === 0 && !title.trim()) {
            toast.show("⚠️ Give the agreement a title (at the top)", "warn");
            return;
        }
        if (n > step && step === 0 && !agreementPlainText(body)) {
            toast.show("⚠️ Write the agreement before adding signers", "warn");
            return;
        }
        if (n > 1 && step === 1 && !signersReady) {
            toast.show(signers.length
                ? "⚠️ Give every invited signer a valid email address"
                : "⚠️ Add at least one other signer", "warn");
            return;
        }
        // CAUGHT AT THE STEP BOUNDARY, not at the final click. Reaching Review
        // with no signature meant the only feedback came from "Sign & Send"
        // doing nothing visible -- at the bottom of a long scrolled page, where
        // a toast at the top is easy to miss entirely.
        if (n > 2 && step === 2 && !signatureReady) {
            toast.show("⚠️ Add your signature before reviewing", "warn");
            return;
        }
        setStep(Math.max(0, Math.min(3, n)));
    };

    return (
        <div>
            {followupBanner}
            {/* Header */}
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 24, marginBottom: 24 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                    <button type="button" className="ag-back" onClick={() => (cameFromMatter && onBackToMatter ? onBackToMatter() : onNavigate("templates"))}
                        aria-label={cameFromMatter ? "Back to the case" : "Back to templates"} title={cameFromMatter ? "Back to the case" : "Back to templates"}>
                        <LIcon name="back" size={18} stroke={2} />
                    </button>
                    <div>
                        <h2 data-ag-page-title="" style={{ fontSize: 21, fontWeight: 800, color: t.text, margin: 0, letterSpacing: "-.01em" }}>Create Agreement</h2>
                        {/* The agreement's title, edited in place: the separate
                            title box above the editor was removed (2026-10-11)
                            so the editor's toolbar sits where it was. */}
                        <style>{AG_TITLE_CSS}</style>
                        <input className="ag-title" aria-label="Agreement title" placeholder="Agreement title"
                            value={title} maxLength={300} onChange={e => setTitle(e.target.value)} />
                    </div>
                </div>
                {/* "Save Draft" was here and it saved nothing -- it showed
                    alert("Draft saved!") and the user then navigated away and
                    lost the work. Worse than a dead button: it confirmed a
                    persistence that does not exist. Removed rather than made
                    inert, because a disabled Save Draft still promises the
                    feature. Real draft persistence is Phase 3 (§3.4). */}
                {/* FOR (boards 2/4, moved to the header 2026-11-25 so the editor
                    keeps its width). The select is shown on step 1, or when
                    "Change" is pressed; every other step shows a compact chip. */}
                <div data-agreement-for-slot style={{ width: 360, maxWidth: "42%", flexShrink: 0, display: "flex", justifyContent: "flex-end" }}>
                    {showForSelect ? (
                        <section aria-label="What this agreement is for" data-agreement-for style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, maxWidth: "100%" }}>
                            {/* THE SAME PILL as the chip (2026-11-25): one rounded
                                container, the select and Done inside it, so the
                                two states keep one shape. */}
                            <div data-agreement-for-pill style={{
                                display: "inline-flex", alignItems: "center", gap: 6, maxWidth: "100%", height: 42, padding: "0 6px 0 4px",
                                borderRadius: 999, background: t.inputBg, border: `1px solid ${t.border}`,
                            }}>
                                <select id="ag-for" aria-label="Which case this agreement is for" data-agreement-for-select value={matter?.caseId || ""}
                                    disabled={!matterOptions || matterOptions.state !== "ready" || !!followup}
                                    title={followup ? "A revision or amendment stays on the original agreement's case" : undefined}
                                    onChange={e => {
                                        const id = e.target.value;
                                        requestMatter(id ? (matterOptions?.options || []).find(o => o.caseId === id) || null : null);
                                    }}
                                    style={{ fieldSizing: "content", minWidth: 0, maxWidth: 300, height: 34, padding: "0 10px", borderRadius: 999, border: 0, background: "transparent", color: t.text, fontSize: 13.5, fontWeight: 700, fontFamily: "inherit", outline: "none", cursor: "pointer" }}>
                                    <option value="">Not linked to a case</option>
                                    {(matterOptions?.options || []).map(o => (
                                        <option key={o.caseId} value={o.caseId}>{shortTitle(o.title)}{o.caseNumber ? ` · ${o.caseNumber}` : ""} — {o.lawyerName} signs too</option>
                                    ))}
                                </select>
                                {choosingMatter && (
                                    <button type="button" onClick={() => { setMatterNote(null); setChoosingMatter(false); }}
                                        className="ag-tint" style={{ ...TINT_BTN, height: 30, padding: "0 14px", flexShrink: 0 }}>Done</button>
                                )}
                            </div>
                            {/* ONE line (2026-11-25): short wording, cut with an
                                ellipsis if it must be; the whole sentence is the tooltip. */}
                            <span data-agreement-for-help title={forHelp} style={{ fontSize: 12, color: t.textMuted, lineHeight: 1.5, maxWidth: "100%",
                                whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{forHelp}</span>
                            {matterOptions?.truncated && (
                                <span data-agreement-for-truncated style={{ fontSize: 12, color: t.warn, fontWeight: 600, paddingLeft: 14 }}>
                                    Only your first {MATTER_PAGE_GUARD * 50} cases could be listed here.
                                </span>
                            )}
                            {matterNote && <span role="alert" data-agreement-for-note style={{ fontSize: 12.5, color: t.warn, fontWeight: 600 }}>{matterNote}</span>}
                        </section>
                    ) : (
                        <section aria-label={matter ? "Linked case" : "Not linked to a case"}
                            {...(matter ? { "data-agreement-matter": matter.caseId } : { "data-agreement-unlinked": "" })}
                            title={matter ? `${fullMatterTitle(matter.title)} — ${matter.lawyerName || "Your lawyer"}, your lawyer on this case, signs it too.` : "A standalone agreement"}
                            style={{
                                display: "inline-flex", alignItems: "center", gap: 10, maxWidth: "100%", height: 42, padding: "0 6px 0 14px",
                                borderRadius: 999, background: matter ? t.primaryGlow : t.inputBg, border: `1px solid ${matter ? `${t.primary}59` : t.border}`,
                            }}>
                            <b style={{ minWidth: 0, fontSize: 13.5, color: t.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {matter ? shortTitle(matter.title, 36) : "Not linked to a case"}{matter?.caseNumber ? <span style={{ fontWeight: 500, color: t.textMuted }}> · {matter.caseNumber}</span> : null}
                            </b>
                            <button type="button" className="ag-tint" data-agreement-matter-change onClick={() => setChoosingMatter(true)}
                                style={{ ...TINT_BTN, height: 30, padding: "0 12px", gap: 6, flexShrink: 0 }}>
                                <LIcon name="pencil" size={13} stroke={2.2} />Change</button>
                        </section>
                    )}
                </div>
            </div>

            {pendingMatter && typeof document !== "undefined" && createPortal(
                <div onClick={() => setPendingMatter(null)} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.6)", display: "grid", placeItems: "center", padding: 20 }}>
                    <section role="dialog" aria-modal="true" aria-labelledby="ag-change-matter" data-change-matter
                        onClick={e => e.stopPropagation()}
                        style={{ width: "100%", maxWidth: 520, borderRadius: 18, background: t.card, border: `1px solid ${t.border}`, boxShadow: "0 24px 64px rgba(0,0,0,0.4)", padding: "22px 24px", display: "flex", flexDirection: "column", gap: 14, fontFamily: CLIENT_BODY_FONT, color: t.text }}>
                        <h3 id="ag-change-matter" style={{ margin: 0, fontSize: 18, fontWeight: 800, lineHeight: 1.3 }}>
                            {pendingMatter.next ? `Link it to "${shortTitle(pendingMatter.next.title)}" instead?` : "Send it without a case?"}
                        </h3>
                        <p style={{ margin: 0, fontSize: 13.5, color: t.textMuted }}>
                            {pendingMatter.next ? "The lawyer on the new case has to sign, so the signers change:" : "It will no longer be on any case's page, and the signers change:"}
                        </p>
                        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8, fontSize: 14 }}>
                            {pendingMatter.plan.removed.map(n => (
                                <li key={`r-${n}`} data-change-removed style={{ display: "flex", gap: 10, alignItems: "center" }}>
                                    <b aria-hidden="true" style={{ width: 22, height: 22, flexShrink: 0, borderRadius: "50%", display: "grid", placeItems: "center", background: `${t.danger}22`, color: t.danger }}>−</b>
                                    <span><b>{n}</b> is removed</span></li>
                            ))}
                            {pendingMatter.plan.added && (
                                <li data-change-added style={{ display: "flex", gap: 10, alignItems: "center" }}>
                                    <b aria-hidden="true" style={{ width: 22, height: 22, flexShrink: 0, borderRadius: "50%", display: "grid", placeItems: "center", background: `${t.primary}26`, color: t.primary }}>+</b>
                                    <span><b>{pendingMatter.plan.added}</b> is added as a required signer</span></li>
                            )}
                            {pendingMatter.plan.kept.map(n => (
                                <li key={`k-${n}`} data-change-kept style={{ display: "flex", gap: 10, alignItems: "center" }}>
                                    <b aria-hidden="true" style={{ width: 22, height: 22, flexShrink: 0, borderRadius: "50%", display: "grid", placeItems: "center", background: t.inputBg, color: t.textMuted }}>=</b>
                                    <span><b>{n}</b> stays</span></li>
                            ))}
                        </ul>
                        <p style={{ margin: 0, fontSize: 12.5, color: t.textMuted }}>Your wording is kept. Nothing has been sent yet.</p>
                        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
                            <button type="button" data-change-keep onClick={() => setPendingMatter(null)}
                                style={{ height: 40, padding: "0 18px", borderRadius: 999, border: `1px solid ${t.border}`, background: t.inputBg, color: t.text, fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                                Keep {matter?.title ? `"${shortTitle(matter.title, 32)}"` : "it as it is"}</button>
                            <button type="button" data-change-confirm onClick={() => { const p = pendingMatter; setPendingMatter(null); chooseMatter(p.next, p.plan); }}
                                style={{ height: 40, padding: "0 20px", borderRadius: 999, border: 0, background: "var(--brand-solid, linear-gradient(135deg,#3EE0A1,#2EC4D6))", color: "var(--on-brand, #04212A)", fontSize: 13.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>
                                {pendingMatter.next ? "Change case" : "Remove the link"}</button>
                        </div>
                    </section>
                </div>,
                document.body,
            )}
            {/* Steps */}
            <StepBar steps={STEPS} current={step} />

            {/* ── STEP 0: Edit Agreement ── */}
            {step === 0 && (
                <div>
                    {/* The editor brings its own toolbar bar and page; no card
                        around them, which would also stop the bar sticking. */}
                    <AgreementEditor html={body} onChange={setBody} />
                </div>
            )}

            {/* ── STEP 1: Add Signers ── */}
            {step === 1 && (
                <div>
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 16 }}>
                        <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 15, fontWeight: 700, color: t.text }}>Signers</div>
                            <div style={{ fontSize: 12, color: t.textMuted }}>
                                Add the people who need to sign, besides you. Up to {MAX_SIGNERS}.
                            </div>
                        </div>
                        {/* Soft brand tint, no border: an "add" action, in the
                            same colour as each lawyer's "+ Add" (2026-11-25). */}
                        {followup ? (
                            <div data-signers-locked style={{ fontSize: 12.5, color: t.textMuted, maxWidth: 260, textAlign: "right" }}>
                                A revision or amendment goes to the same people as the original.
                            </div>
                        ) : (
                        <Btn onClick={addEmailSigner} disabled={signers.length >= MAX_SIGNERS} data-invite-email className="ag-tint"
                            style={{ height: 38, padding: "0 18px", borderRadius: 999, gap: 8, fontSize: 13, fontWeight: 700, border: 0,
                                background: "var(--brand-soft, rgba(62,224,161,.13))", color: "var(--brand-text, #5EE6B0)",
                                opacity: signers.length >= MAX_SIGNERS ? 0.5 : 1 }}>
                            <LIcon name="mail" size={16} stroke={2} /> Invite by email
                        </Btn>
                        )}
                    </div>

                    {/* Chosen signers */}
                    {signers.map((sg, i) => (
                        <div key={i} style={{
                            padding: "12px 16px", borderRadius: 12, marginBottom: 10,
                            background: t.primaryGlow, border: `1.5px solid ${t.primary}`,
                        }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                <div style={{
                                    width: 36, height: 36, borderRadius: "50%",
                                    background: sg.kind === "user" ? `${t.primary}26` : `${t.warn}26`,
                                    color: sg.kind === "user" ? t.primary : t.warn,
                                    display: "flex", alignItems: "center", justifyContent: "center",
                                    fontSize: 12.5, fontWeight: 800, flexShrink: 0,
                                }} aria-hidden="true">
                                    {sg.kind === "user"
                                        ? (sg.name || "?").replace(/^(adv\.?|advocate)\s+/i, "").split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase()
                                        : <LIcon name="mail" size={16} stroke={2} />}
                                </div>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontSize: 13, fontWeight: 700, color: t.text }}>
                                        {sg.kind === "user" ? sg.name : (sg.name || "Invited signer")}
                                    </div>
                                    <div style={{ fontSize: 12.5, color: sg.kind === "user" ? t.primary : t.warn }}>
                                        {sg.kind === "user"
                                            ? `${sg.spec} · signs from their account`
                                            : "Invited by email · gets a one-time signing link"}
                                    </div>
                                </div>
                                {sg.required ? (
                                    <span data-signer-required title="Required while the agreement is for this case" style={{
                                        display: "inline-flex", alignItems: "center", height: 30, borderRadius: 999, padding: "0 14px", fontSize: 12.5, fontWeight: 800,
                                        color: t.primary, background: `${t.primary}1F`, border: `1px solid ${t.primary}55`,
                                    }}>Required</span>
                                ) : (
                                    <button type="button" className="ag-danger" onClick={() => removeSigner(i)} data-remove-signer
                                        /* Destructive, so it reads as one: the theme's danger
                                           colour on a soft danger tint (2026-11-25). */
                                        style={{
                                        display: "inline-flex", alignItems: "center", gap: 6, height: 34, padding: "0 16px",
                                        background: "var(--danger-soft, rgba(255,138,128,.14))", border: "1px solid color-mix(in srgb, var(--danger, #FF8A80) 35%, transparent)", borderRadius: 999,
                                        color: "var(--danger, #FF8A80)", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                                    }}><LIcon name="x" size={14} stroke={2.2} />Remove</button>
                                )}
                            </div>

                            {sg.kind === "email" && (
                                <div className="rgrid-2" style={{
                                    display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 12,
                                }}>
                                    <div>
                                        <div style={{ fontSize: 11.5, fontWeight: 700, color: t.textMuted, textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: 4 }}>Full name</div>
                                        <Input value={sg.name} maxLength={200} placeholder="Their name" readOnly={!!followup}
                                            onChange={e => updateSigner(i, { name: e.target.value })} />
                                    </div>
                                    <div>
                                        <div style={{ fontSize: 11.5, fontWeight: 700, color: t.textMuted, textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: 4 }}>Email address</div>
                                        <Input value={sg.email} placeholder="signer@example.com" readOnly={!!followup}
                                            onChange={e => updateSigner(i, { email: e.target.value })} />
                                    </div>
                                </div>
                            )}
                        </div>
                    ))}

                    {/* WHAT AN INVITATION IS AND IS NOT, said where the
                        invitation is created rather than buried.

                        THIS TEXT USED TO CLAIM DELIVERY. It read "an invited
                        signer receives a one-time link" and "we can show the
                        invitation was sent to that address" -- neither of which
                        happens. Nothing in this product emails an invitation:
                        `utils/email.py` sends password resets and KYC results
                        and has no agreement sender at all. A user who read that
                        sentence had every reason to wait for an email that was
                        never coming, and to believe a delivery record existed
                        that does not. */}
                    {signers.some(sg => sg.kind === "email") && (
                        <div style={{
                            display: "flex", gap: 10, padding: "11px 14px", borderRadius: 10,
                            background: t.warn + "14", border: `1px solid ${t.warn}40`,
                            marginBottom: 14, fontSize: 11.5, color: t.textMuted, lineHeight: 1.6,
                        }}>
                            <span style={{ fontSize: 14 }}>ℹ️</span>
                            <span>
                                We email each invited signer a one-time link, and show you
                                every link afterwards in case a message does not go out. They
                                sign without an account, and{" "}
                                <strong style={{ color: t.text }}>we do not verify who
                                signs</strong>. Links expire after 7 days.
                            </span>
                        </div>
                    )}

                    {!followup && signers.length < MAX_SIGNERS && (
                        <>
                            <div style={{ fontSize: 12, fontWeight: 700, color: t.textMuted, textTransform: "uppercase", letterSpacing: "0.7px", margin: "18px 0 8px" }}>
                                Or choose a registered lawyer
                            </div>
                            <div style={{ position: "relative", marginBottom: 12 }}>
                                <span aria-hidden="true" style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", color: t.textMuted, display: "flex" }}><LIcon name="search" size={16} stroke={2} /></span>
                                <Input placeholder="Search lawyers…" value={cpSearch} onChange={e => setCpSearch(e.target.value)} style={{ paddingLeft: 38 }} />
                            </div>
                            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 300, overflowY: "auto" }}>
                                {cpLoading ? (
                                    <div style={{ padding: "28px 0", textAlign: "center", color: t.textMuted, fontSize: 13 }}>Loading lawyers…</div>
                                ) : cpList
                                    .filter(l => l.name.toLowerCase().includes(cpSearch.toLowerCase()))
                                    .filter(l => !signers.some(sg => sg.user_id === l._id))
                                    .map(l => (
                                        <div key={l._id} className="ag-pick" onClick={() => addUserSigner(l)} style={{
                                            display: "flex", alignItems: "center", gap: 12, padding: "12px 16px",
                                            borderRadius: 12, background: t.card, border: `1.5px solid ${t.border}`,
                                            cursor: "pointer",
                                        }}>
                                            <div style={{
                                                width: 36, height: 36, borderRadius: "50%", background: t.primaryGlow,
                                                border: `1px solid ${t.primary}50`, display: "flex", alignItems: "center",
                                                justifyContent: "center", fontSize: 12, fontWeight: 800, color: t.primary,
                                            }}>{l.avatar}</div>
                                            <div style={{ flex: 1, minWidth: 0 }}>
                                                <div style={{ fontSize: 13, fontWeight: 700, color: t.text }}>{l.name}</div>
                                                <div style={{ fontSize: 12.5, color: t.textMuted, textTransform: "capitalize" }}>{l.spec}</div>
                                            </div>
                                            <span className="ag-add" style={{ fontSize: 13, color: "var(--brand-text, #5EE6B0)", fontWeight: 700 }}>+ Add</span>
                                        </div>
                                    ))}
                                {!cpLoading && !cpList.length && (
                                    <div style={{ padding: "22px 0", textAlign: "center", color: t.textMuted, fontSize: 12.5, lineHeight: 1.6 }}>
                                        No registered lawyers available yet.<br />
                                        Use <strong style={{ color: t.text }}>Invite by email</strong> to send this to someone without an account.
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* ── STEP 2: Your Signature ── */}
            {step === 2 && (
                /* Two columns that use the width (2026-10-11): the pad, which is
                   the work, on the left; who signs and what is recorded on the
                   right. It was one 780px column with dead space beside it. */
                <div className="rgrid-2" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 340px", gap: 18, alignItems: "start" }}>
                  <div style={{ minWidth: 0 }}>
                    {/* ── Signature card ── */}
                    <div style={{
                        borderRadius: 18, overflow: "hidden",
                        border: `1.5px solid ${sig.data ? t.primary : t.border}`,
                        background: t.card,
                        boxShadow: sig.data ? `0 0 0 3px ${t.primaryGlow2}` : "none",
                        transition: "all 0.3s",
                    }}>

                        {/* Card header */}
                        <div style={{
                            display: "flex", alignItems: "center", justifyContent: "space-between",
                            padding: "14px 18px", borderBottom: `1px solid ${t.border}`,
                            background: t.surface,
                        }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                <div style={{
                                    width: 32, height: 32, borderRadius: 9, background: t.primaryGlow,
                                    display: "flex", alignItems: "center", justifyContent: "center", color: t.primary,
                                }}><LIcon name="pencil" size={16} /></div>
                                <div>
                                    <div style={{ fontSize: 13, fontWeight: 700, color: t.text }}>Your Signature</div>
                                    <div style={{ fontSize: 12, color: t.textMuted }}>
                                        {sig.data ? "✓ Signature captured" : "Draw, type or upload below"}
                                    </div>
                                </div>
                            </div>

                        </div>

                        {/* The typed signature keeps its script face. */}
                        <div data-keep-font="" style={{ padding: "16px 18px" }}>
                            <SignaturePad height={260} onChange={setSig} />
                        </div>

                        {/* Footer strip */}
                        <div style={{
                            padding: "10px 18px",
                            borderTop: `1px solid ${t.border}`,
                            display: "flex", alignItems: "center", justifyContent: "space-between",
                            background: t.surface,
                        }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: t.textMuted }}>
                                <LIcon name="shield" size={14} />
                                <span>Signature encrypted at rest with AES-256-GCM · timestamped on submission</span>
                            </div>
                            {sig.data && (
                                <div style={{
                                    display: "flex", alignItems: "center", gap: 6,
                                    fontSize: 12.5, fontWeight: 700, color: t.success,
                                }}>
                                    <LIcon name="checkCircle" size={14} stroke={2} /> Signature ready
                                </div>
                            )}
                        </div>
                    </div>
                  </div>

                  <aside style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    {/* ── Full name ── */}
                    <div style={{ padding: "14px 16px", borderRadius: 16, background: t.card, border: `1px solid ${t.border}` }}>
                        <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: t.textMuted, textTransform: "uppercase", letterSpacing: "0.8px", marginBottom: 8 }}>
                            Your full name
                        </label>
                        <div style={{ position: "relative" }}>
                            <span style={{ position: "absolute", left: 13, top: "50%", transform: "translateY(-50%)", color: t.textMuted, display: "flex", pointerEvents: "none" }}>
                                <LIcon name="type" size={15} />
                            </span>
                            <Input
                                placeholder="As it should appear"
                                value={fullName}
                                onChange={e => setFullName(e.target.value)}
                                style={{ fontSize: 14, padding: "11px 14px 11px 38px" }}
                            />
                        </div>
                    </div>

                    {/* ── Who signs, in order ── */}
                    <div style={{ padding: "14px 16px", borderRadius: 16, background: t.card, border: `1px solid ${t.border}` }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: t.text, marginBottom: 4 }}>Sign as creator</div>
                        <div style={{ fontSize: 12, color: t.textMuted, lineHeight: 1.55, marginBottom: 12 }}>
                            Your signature is applied first, then the others are asked to counter-sign.
                        </div>
                        {[{ name: fullName || "You", note: "Signs now", you: true },
                          ...signers.map(sg => ({ name: sg.name || sg.email || "Your signer", note: sg.kind === "email" ? "Invited by email" : "Signs in the app" }))
                        ].map((p, i, all) => (
                            <div key={i} style={{ display: "flex", gap: 10, position: "relative", paddingBottom: i < all.length - 1 ? 12 : 0 }}>
                                {i < all.length - 1 && <i style={{ position: "absolute", left: 13, top: 28, bottom: 0, width: 2, background: t.border }} />}
                                <span style={{
                                    width: 28, height: 28, flexShrink: 0, borderRadius: "50%", zIndex: 1,
                                    display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 800,
                                    background: p.you ? t.primary : t.surface, color: p.you ? "#06261c" : t.textMuted,
                                    border: p.you ? "none" : `1.5px solid ${t.border}`,
                                }}>{i + 1}</span>
                                <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: 13, fontWeight: 600, color: t.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                                    <div style={{ fontSize: 11.5, color: t.textMuted }}>{p.note}</div>
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* ── What is recorded ── */}
                    <div style={{ display: "flex", gap: 12, padding: "14px 16px", borderRadius: 16, background: `${t.success}0D`, border: `1px solid ${t.success}30` }}>
                        <span style={{ color: t.success, display: "flex", marginTop: 1 }}><LIcon name="shield" size={18} /></span>
                        <div>
                            {/* Two claims used to sit here, both unsupported:
                                "AES-256 encrypted" and "Compliant with
                                e-signature laws". Whether an instrument complies
                                with ETO 2002 is a legal conclusion no lawyer has
                                reviewed, and this panel is the worst place in
                                the product to be wrong. What is left is true. */}
                            <div style={{ fontSize: 13, fontWeight: 700, color: t.text, marginBottom: 4 }}>What we record</div>
                            <div style={{ fontSize: 12, color: t.textMuted, lineHeight: 1.55 }}>
                                On submission, we record your account, timestamp, IP address,
                                and the agreement content hash.
                            </div>
                        </div>
                    </div>
                  </aside>
                </div>
            )}

            {/* ── STEP 3: Review & Send ── */}
            {step === 3 && (
                <div>
                    {/* The last place to see, and change, what it is for (board 6). */}
                    {matter && (
                        <div data-review-linked style={{
                            display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", marginBottom: 16,
                            borderRadius: 14, background: t.primaryGlow, border: `1px solid ${t.primary}59`,
                        }}>
                            <span style={{ flex: 1, minWidth: 0 }}>
                                <span style={{ display: "block", fontSize: 11, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", color: t.primary }}>Linked to</span>
                                <b title={matter.title} style={{ fontSize: 14, color: t.text }}>{shortTitle(matter.title, 80)}</b>
                                {matter.caseNumber && <span style={{ fontSize: 12.5, color: t.textMuted }}> · {matter.caseNumber}</span>}
                            </span>
                            <button type="button" data-review-change onClick={() => { setChoosingMatter(true); window.scrollTo?.({ top: 0, behavior: "smooth" }); }}
                                style={{ height: 34, padding: "0 16px", borderRadius: 999, border: `1px solid ${t.border}`, background: t.inputBg, color: t.text, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Change</button>
                        </div>
                    )}
                    <Card style={{ padding: 0, overflow: "hidden", marginBottom: 16 }}>
                        <div style={{
                            display: "flex", alignItems: "center", gap: 10, padding: "14px 20px",
                            borderBottom: `1px solid ${t.border}`, background: t.surface
                        }}>
                            <LIcon name="fileText" size={18} stroke={2} style={{ color: t.primary }} />
                            <span style={{ fontSize: 14, fontWeight: 700, color: t.text }}>{title}</span>
                        </div>
                        {/* The server's canonical form: exactly what will be
                            hashed and signed, not the editor's raw markup. */}
                        {/* The agreement itself keeps its document (serif) face. */}
                        <div data-keep-font="" style={{ padding: "20px 24px", maxHeight: 420, overflowY: "auto" }}>
                            {review?.loading ? (
                                <div style={{ fontSize: 13, color: t.textMuted }}>Checking the text…</div>
                            ) : review?.error ? (
                                <div style={{ fontSize: 13, color: t.danger }}>{review.error}</div>
                            ) : (
                                <AgreementBody body={review?.body} format="html" empty="(No content)"
                                    style={{ fontSize: 13.5, lineHeight: 1.85, color: t.text, fontFamily: "Georgia, 'Times New Roman', serif" }} />
                            )}
                        </div>
                    </Card>

                    {/* Signing order */}
                    <Card style={{ marginBottom: 16 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
                            <LIcon name="users" size={18} stroke={2} style={{ color: t.primary }} />
                            <span style={{ fontSize: 14, fontWeight: 700, color: t.text }}>Signing Order</span>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
                            {/* NOTHING HAS BEEN SIGNED YET on this screen.
                                This list used to show the creator with a green
                                SIGNED badge and "Signed just now" before any
                                request had been made — so a failed send left
                                the user believing they had signed. The order
                                below is what WILL happen when Sign & Send
                                succeeds. */}
                            <div style={{ display: "flex", gap: 16, paddingBottom: 16 }}>
                                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 0 }}>
                                    <div style={{
                                        width: 28, height: 28, borderRadius: "50%",
                                        background: t.primaryGlow, border: `2px solid ${t.primary}`,
                                        display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12,
                                        color: t.primary, fontWeight: 700, flexShrink: 0
                                    }}>1</div>
                                    <div style={{ width: 2, flex: 1, background: t.border, marginTop: 4 }} />
                                </div>
                                <div style={{ flex: 1 }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                                        <span style={{ fontSize: 13, fontWeight: 600, color: t.text }}>{fullName || "You"}</span>
                                        <span style={{
                                            fontSize: 11.5, fontWeight: 700, color: t.primary, background: t.primaryGlow,
                                            border: `1px solid ${t.primary}40`, borderRadius: 6, padding: "3px 9px"
                                        }}>SIGNS ON SEND</span>
                                    </div>
                                    <div style={{ fontSize: 12.5, color: t.textMuted, marginBottom: 8 }}>
                                        Creator · your signature is applied when this is sent
                                    </div>
                                    {/* Rendered from the captured signature. The
                                        canvas that produced it belongs to step 2
                                        and is unmounted by the time this renders. */}
                                    {sig.data && (
                                        <div style={{
                                            width: 140, height: 56, borderRadius: 8, background: t.inputBg,
                                            border: `1px solid ${t.border}`, display: "flex", alignItems: "center",
                                            justifyContent: "center", overflow: "hidden",
                                        }}>
                                            {sig.method === "typed" ? (
                                                <span data-keep-font="" style={{
                                                    fontFamily: "'Brush Script MT','Segoe Script',cursive",
                                                    fontSize: 20, color: t.primary,
                                                }}>{sig.data}</span>
                                            ) : (
                                                <img src={sig.data} alt="Your signature"
                                                     style={{ maxWidth: 140, maxHeight: 56, objectFit: "contain" }} />
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {signers.map((sg, i) => (
                                <div key={i} style={{ display: "flex", gap: 16, paddingBottom: i === signers.length - 1 ? 0 : 16 }}>
                                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 0 }}>
                                        <div style={{
                                            width: 28, height: 28, borderRadius: "50%", background: t.warn + "30",
                                            border: `2px solid ${t.warn}`, display: "flex", alignItems: "center",
                                            justifyContent: "center", fontSize: 12, color: t.warn, flexShrink: 0
                                        }}>{i + 2}</div>
                                        {i < signers.length - 1 && (
                                            <div style={{ width: 2, flex: 1, background: t.border, marginTop: 4 }} />
                                        )}
                                    </div>
                                    <div style={{ flex: 1, paddingTop: 4 }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                                            <span style={{ fontSize: 13, fontWeight: 600, color: t.text }}>
                                                {sg.name || sg.email || "Signer"}
                                            </span>
                                            <span style={{
                                                fontSize: 11.5, fontWeight: 700,
                                                color: sg.kind === "user" ? t.info : t.warn,
                                                background: sg.kind === "user" ? "rgba(90,179,255,0.12)" : t.warn + "1F",
                                                border: `1px solid ${sg.kind === "user" ? "rgba(90,179,255,0.25)" : t.warn + "40"}`,
                                                borderRadius: 5, padding: "2px 7px"
                                            }}>{sg.kind === "user" ? "IN-APP" : "EMAIL LINK"}</span>
                                        </div>
                                        <div style={{ fontSize: 12.5, color: t.textMuted }}>
                                            {sg.kind === "user"
                                                ? "Notified on send · counter-signs from their Agreements page"
                                                : `One-time link for ${sg.email} · identity not verified by us`}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </Card>

                    {/* Security notice */}
                    <Card style={{ background: t.primaryGlow2, borderColor: `${t.primary}30`, marginBottom: 16 }}>
                        <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                            <LIcon name="shield" size={20} stroke={2} style={{ color: t.primary, marginTop: 1 }} />
                            <div>
                                {/* Same two unsupported claims as the signature
                                    panel above. See the note there. */}
                                <div style={{ fontSize: 13, fontWeight: 700, color: t.text }}>What we record</div>
                                <div style={{ fontSize: 12, color: t.textMuted, marginTop: 2 }}>
                                    On submission, we record your account, timestamp, IP address,
                                    and the agreement content hash.
                                </div>
                            </div>
                        </div>
                    </Card>
                </div>
            )}

            {sendError && (
                <div style={{
                    display: "flex", gap: 10, alignItems: "flex-start",
                    padding: "13px 16px", borderRadius: 12, marginTop: 20,
                    background: `${t.danger}14`, border: `1.5px solid ${t.danger}55`,
                }}>
                    <LIcon name="alertTriangle" size={18} stroke={2} style={{ color: t.danger, marginTop: 1 }} />
                    <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: t.danger, marginBottom: 3 }}>
                            The agreement was not sent
                        </div>
                        <div style={{ fontSize: 12.5, color: t.text, lineHeight: 1.6 }}>{sendError}</div>
                    </div>
                </div>
            )}

            {/* Bottom nav */}
            <div style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                marginTop: 24, paddingTop: 20, borderTop: `1px solid ${t.border}`
            }}>
                <button type="button" className="ag-nav back" onClick={() => step > 0 ? nav(step - 1) : onNavigate("templates")}>
                    <LIcon name="back" size={16} stroke={2.2} /><span>Back</span>
                </button>
                <span style={{ fontSize: 12, color: t.textMuted }}>Step {step + 1} of {STEPS.length}</span>
                {step < 3
                    ? <button type="button" className="ag-nav next" onClick={() => nav(step + 1)}>
                        <span>Next</span><LIcon name="arrowRight" size={16} stroke={2.2} />
                    </button>
                    : <Btn primary disabled={submitting} onClick={async () => {
                        if (!user?._id) { toast.show("⚠️ Please log in first", "warn"); return; }
                        if (!signersReady) {
                            toast.show("⚠️ Add at least one other signer (Step 2)", "warn"); return;
                        }
                        if (!sig.data) { toast.show("⚠️ Please add your signature first", "warn"); return; }
                        if (!review?.body) { toast.show("⚠️ " + (review?.error || "The text is still being checked"), "warn"); return; }
                        setSendError(null);
                        setSubmitting(true);
                        try {
                            // ONE request. The old flow created the agreement,
                            // which notified the counterparties, and only then
                            // signed it in a second call — so a failure between
                            // the two left an unsigned agreement that everyone
                            // had already been told about. The server now
                            // creates, signs and sends in one transaction, and
                            // the Idempotency-Key makes a retry return the same
                            // agreement instead of a second one.
                            const res = await createAgreement({
                                title,
                                // What Review showed, not the editor's markup.
                                body_html: review.body,
                                body_format: "html",
                                party_ids: signers.map(sg => sg.kind === "user"
                                    ? { user_id: sg.user_id }
                                    : { email: sg.email.trim(), full_name: sg.name?.trim() || null }),
                                // The matter it is for (board 2); absent = standalone.
                                ...(matter?.caseId ? { case_id: matter.caseId }
                                    : followup?.case_id ? { case_id: followup.case_id } : {}),
                                // A revision / amendment links back to its source (2026-12-08).
                                ...(followup ? { derived_from: { agreement_id: followup.source_id, kind: followup.mode } } : {}),
                                method: sig.method,
                                signature_data: sig.data,
                                consent: true,
                                idempotency_key: sendKeyRef.current,
                            });
                            if (res.error) {
                                // `.message` FIRST. formatResponseError puts the
                                // server's own words there; `.detail` is set only
                                // when the response body used that key, which this
                                // API's envelope ({error, status_code}) does not.
                                // Reading detail first meant every refusal reached
                                // the user as "Failed to send agreement" -- including
                                // "this still contains the unreviewed-sample notice",
                                // which tells them exactly what to fix.
                                const why = res.error?.message || res.error?.detail
                                    || "Failed to send agreement";
                                setSendError(why);
                                toast.show("❌ " + why, "danger", 6000);
                                setSubmitting(false); return;
                            }
                            sentIdRef.current = res.data?._id || res.data?.id || null;
                            builderUnsaved.current = false;   // sent: nothing to lose
                            // A replay of an earlier send that DID go through
                            // carries no links (2026-12-09): say where they are.
                            if (res.data?.replayed && signers.some(sg => sg.kind === "email")) {
                                toast.show("This agreement was already sent by your earlier attempt. Signing links are shown only once \u2014 open it and use Resend link for an invited signer.", "warn", 9000);
                                finish();
                                return;
                            }
                            const waiting = signers.map(sg => sg.name || sg.email).join(" and ");
                            toast.show(`✅ Signed & sent — awaiting ${waiting}`, "success", 4000);

                            // THE LINKS ARE SHOWN WHETHER OR NOT THE EMAIL WENT.
                            // Delivery is best effort, so the sender needs to
                            // see which invitations actually left and to be
                            // handed the rest — and the token cannot be shown
                            // again, so "we emailed it, you may close this" is
                            // only safe for the ones that really were emailed.
                            const tokens = res.data?.invitation_tokens_do_not_store;
                            const delivery = res.data?.invitation_delivery || {};
                            const byId = Object.fromEntries(
                                (res.data?.parties || []).map(p => [p.party_id, p]));
                            const links = Object.entries(tokens || {}).map(([pid, tok]) => ({
                                email: byId[pid]?.email || "",
                                name: byId[pid]?.full_name || "",
                                emailed: !!delivery[pid]?.emailed,
                                reason: delivery[pid]?.reason || null,
                                url: `${window.location.origin}/sign#token=${encodeURIComponent(tok)}`,
                            }));
                            // The server converts an invited address that has an
                            // account into a registered party and notifies them in
                            // the app. That is right, but the sender asked for an
                            // email -- if nothing says so, they wait for one that
                            // was never going to be sent.
                            // Every registered party besides you, and how each
                            // was told. Both channels are reported separately: a
                            // failed email must not read as "never notified", and
                            // a delivered one must not hide that the in-app
                            // notification is the actual record.
                            const accounts = res.data?.account_notifications || [];
                            if (links.length || accounts.length) {
                                setSentLinks(links);
                                setAccountNotifs(accounts);
                                return;
                            }
                            finish();
                        } catch {
                            toast.show("❌ Network error — check backend", "danger");
                        } finally {
                            setSubmitting(false);
                        }
                    }} style={{ padding: "11px 24px" }}>
                        {submitting ? "Sending…" : <><LIcon name="send" size={15} stroke={2} />{" "}Sign & Send</>}
                    </Btn>
                }
            </div>

            {/* ── Invitation links, shown once ── */}
            {(sentLinks || accountNotifs.length > 0) && (
                <div style={{
                    position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 1000,
                    display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
                }}>
                    <Card style={{ maxWidth: 560, width: "100%", maxHeight: "86vh", overflowY: "auto" }}>
                        <div data-sent-title style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 17, fontWeight: 800, color: t.text, marginBottom: 6 }}>
                            <LIcon name="checkCircle" size={22} stroke={2.2} style={{ color: t.success }} />
                            {(sentLinks || []).every(l => l.emailed)
                                ? "Sent — invitations emailed"
                                : (sentLinks || []).some(l => l.emailed)
                                    ? "Sent — some invitations need sending by hand"
                                    : "Sent — share these signing links"}
                        </div>
                        <div style={{ fontSize: 12.5, color: t.textMuted, lineHeight: 1.7, marginBottom: 16 }}>
                            {(sentLinks || []).every(l => l.emailed)
                                ? "Each signer has been emailed their own one-time link."
                                : "Copy the links below to the people they name."}
                            {" "}<strong style={{ color: t.warn }}>This is the only time these
                            links can be shown</strong> — only their hashes are stored, so a
                            lost link means issuing a new invitation.
                        </div>

                        {accountNotifs.length > 0 && (
                            <div style={{
                                padding: "12px 14px", borderRadius: 12, marginBottom: 12,
                                background: `${t.info}12`, border: `1px solid ${t.info}45`,
                            }}>
                                <div style={{ fontSize: 12.5, fontWeight: 700, color: t.info, marginBottom: 6 }}>
                                    Signers with an account
                                </div>
                                {accountNotifs.map((u, i) => (
                                    <div key={u.user_id || i} style={{ fontSize: 12, color: t.textMuted, lineHeight: 1.7 }}>
                                        <strong style={{ color: t.text }}>{u.full_name || u.email}</strong>
                                        {" \u2014 "}
                                        {u.emailed
                                            ? "notified in the app and emailed"
                                            : `notified in the app; ${deliveryReason(u.reason)}`}
                                        {u.was_invited_by_email && (
                                            <span style={{ display: "block", color: t.warn, fontSize: 12.5 }}>
                                                You entered this address as an email invite, but it
                                                belongs to an account \u2014 so they sign by logging in,
                                                and no one-time link was issued.
                                            </span>
                                        )}
                                    </div>
                                ))}
                                <div style={{ fontSize: 12, color: t.textMuted, marginTop: 7, lineHeight: 1.6 }}>
                                    Account holders sign from their own Agreements page. Their
                                    email carries no signing link, so forwarding it gives nobody
                                    access.
                                </div>
                            </div>
                        )}

                        {(sentLinks || []).map((l, i) => (
                            <div key={i} style={{
                                padding: "12px 14px", borderRadius: 12, marginBottom: 10,
                                background: t.inputBg, border: `1px solid ${t.border}`,
                            }}>
                                <div style={{ fontSize: 12.5, fontWeight: 700, color: t.text, marginBottom: 6 }}>
                                    {l.name || l.email || "Invited signer"}
                                    {l.name && l.email && (
                                        <span style={{ fontWeight: 400, color: t.textMuted }}> · {l.email}</span>
                                    )}
                                </div>
                                {/* STATED PER RECIPIENT, from the server's own
                                    result. Delivery is best effort, and a blanket
                                    "emailed" over a failed send is the exact class
                                    of false claim this screen exists to avoid. */}
                                <div style={{
                                    fontSize: 12.5, marginBottom: 8, lineHeight: 1.6,
                                    color: l.emailed ? t.success : t.warn,
                                }}>
                                    {l.emailed
                                        ? <><LIcon name="mail" size={14} stroke={2} style={{ verticalAlign: "-2px", marginRight: 6 }} />Emailed to this address — no action needed unless it does not arrive.</>
                                        : <><LIcon name="alertTriangle" size={14} stroke={2} style={{ verticalAlign: "-2px", marginRight: 6 }} />{`Not emailed — ${deliveryReason(l.reason)}. Send this link yourself.`}</>}
                                </div>
                                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                    <input readOnly value={l.url} onFocus={e => e.target.select()} style={{
                                        flex: 1, minWidth: 0, padding: "8px 11px", borderRadius: 9,
                                        background: t.card, border: `1px solid ${t.border}`,
                                        color: t.textMuted, fontSize: 12.5, fontFamily: "monospace",
                                    }} />
                                    <Btn onClick={() => {
                                        navigator.clipboard?.writeText(l.url)
                                            .then(() => toast.show("📋 Link copied", "success"))
                                            .catch(() => toast.show("⚠️ Copy failed — select the text and copy it", "warn"));
                                    }} style={{ padding: "8px 16px", fontSize: 13, fontWeight: 700 }}>Copy</Btn>
                                </div>
                            </div>
                        ))}

                        {/* Back where they started (board 6): a matter they came from
                            gets the primary button; a matter chosen here is one
                            click away; a standalone agreement goes to the list. */}
                        {(() => {
                            const copied = (sentLinks || []).every(l => l.emailed) ? "" : "I have copied the links — ";
                            const close = () => { setSentLinks(null); setAccountNotifs([]); };
                            const second = { flex: 1, padding: "11px 20px", marginTop: 6 };
                            if (matter && cameFromMatter) return (
                                <div style={{ display: "flex", gap: 10 }}>
                                    <Btn primary data-sent-back-to-matter onClick={() => { close(); finish("matter"); }} style={second}>{copied}Back to case</Btn>
                                    <Btn data-sent-back-to-agreements onClick={() => { close(); finish("list"); }} style={second}>Back to Agreements</Btn>
                                </div>
                            );
                            if (matter) return (
                                <div style={{ display: "flex", gap: 10 }}>
                                    <Btn primary data-sent-done onClick={() => { close(); finish("list"); }} style={second}>{copied ? "I have copied the links — done" : "Done"}</Btn>
                                    <Btn data-sent-open-matter onClick={() => { close(); finish("matter"); }} style={second}>Open case</Btn>
                                </div>
                            );
                            return (
                                <Btn primary data-sent-done onClick={() => { close(); finish("list"); }}
                                    style={{ width: "100%", padding: "11px 20px", marginTop: 6 }}>
                                    {copied ? "I have copied the links — done" : "Done"}
                                </Btn>
                            );
                        })()}
                    </Card>
                </div>
            )}
        </div>
    );
};

// ── PAGE: ALL AGREEMENTS ─────────────────────
/* Header and rows share one definition; two copies drift and the
   columns stop lining up. */
const GRID = "2.4fr 1.9fr 132px 104px 52px";

/* The row's action menu.
 *
 * Its items are the two things you cannot already do by clicking the row:
 * download the finished document, and take it off your list. Everything else
 * lives in the detail view, where declining has the two-step confirm it needs.
 *
 * "Remove from my list" is NOT a delete, and the wording is the point. A sent
 * agreement is a record the other parties hold too -- `delete_draft` on the
 * server refuses anything except an unsent draft for exactly that reason. This
 * hides it for the caller alone, and the Archived filter puts it back.
 */
const RowMenu = ({ agreement, archivedView, onOpen, onDownload, onArchive, onUnarchive }) => {
    const t = useTheme();
    const [open, setOpen] = useState(false);

    // Close on any outside click. Without this the menu survives scrolling and
    // opening a second row, and two can be open at once.
    useEffect(() => {
        if (!open) return;
        const close = () => setOpen(false);
        document.addEventListener("click", close);
        return () => document.removeEventListener("click", close);
    }, [open]);

    const item = (label, onClick, tone) => (
        <button type="button"
            onClick={e => { e.stopPropagation(); setOpen(false); onClick(); }}
            style={{
                display: "block", width: "100%", textAlign: "left",
                padding: "9px 14px", background: "transparent", border: "none",
                color: tone || t.text, fontSize: 12.5, cursor: "pointer",
                fontFamily: "inherit", whiteSpace: "nowrap",
            }}
            onMouseEnter={e => e.currentTarget.style.background = t.inputBg}
            onMouseLeave={e => e.currentTarget.style.background = "transparent"}
        >{label}</button>
    );

    return (
        <div style={{ position: "relative", display: "flex", justifyContent: "flex-end" }}>
            <button
                type="button"
                title="More actions"
                aria-label="More actions"
                onClick={e => { e.stopPropagation(); setOpen(v => !v); }}
                style={{
                    width: 32, height: 32, borderRadius: 9,
                    border: `1px solid ${open ? t.primary : t.border}`,
                    background: open ? t.primaryGlow : t.inputBg,
                    color: open ? t.primary : t.text,
                    cursor: "pointer", fontSize: 20, fontWeight: 800, lineHeight: 1,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    letterSpacing: "1px",
                }}
                onMouseEnter={e => { if (!open) e.currentTarget.style.background = t.inputBg; }}
                onMouseLeave={e => { if (!open) e.currentTarget.style.background = t.inputBg; }}
            >⋮</button>

            {open && (
                <div onClick={e => e.stopPropagation()} style={{
                    position: "absolute", top: 36, right: 0, zIndex: 40, minWidth: 196,
                    background: t.card, border: `1px solid ${t.border}`,
                    borderRadius: 12, boxShadow: t.shadowCard, padding: "5px 0",
                }}>
                    {item("Open", onOpen)}
                    {/* Only once EXECUTED. The server refuses a PDF before every
                        party has signed, so offering it earlier would be an
                        action that always fails. */}
                    {agreement.rawStatus === "executed" &&
                        item("Download PDF", onDownload)}
                    <div style={{ height: 1, background: t.border, margin: "5px 0" }} />
                    {archivedView
                        ? item("Restore to my list", onUnarchive)
                        // Not while it waits for YOUR signature (2026-12-09):
                        // removed, nothing reminded you of it again. Sign or
                        // decline it first.
                        : agreement.needsMySig ? null
                        : item("Remove from my list", onArchive, t.danger)}
                </div>
            )}
        </div>
    );
};

const PageAllAgreements = ({ onNavigate, initialFilter = "All", focusAgreementId = null, onFollowup = null, onFocusClear = null }) => {
    const t = useTheme();
    const toast = useToast();
    const { user } = useAuth();
    const DIY_BUILDER_ENABLED = useAgreementBuilderOn() === true;   // the server's switch
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState(initialFilter);
    // "Archived" is a VIEW, not a status: it crosses the four real ones, so
    // it cannot be another pill in the same group without implying an
    // agreement is either pending or archived rather than both.
    const archivedView = filter === "Archived";
    // Matter filter (board 7): "" = all matters; otherwise one case_id.
    const [matterFilter, setMatterFilter] = useState("");
    const matterNames = useMatterNames();
    const [agmts, loading, reload, paging] = useMyAgreements(
        user?._id, AG_FILTER_STATUS[filter] || null, archivedView, matterFilter || null);
    const [viewing, setViewing] = useState(null);       // mapped agreement being viewed
    // {method, data} from SignaturePad, in the server's own vocabulary.
    // This was a typed name only; the person RECEIVING an agreement could
    // not draw or upload, while the person sending one always could.
    const [signSig, setSignSig] = useState({ method: "canvas", data: "" });
    const [signConsent, setSignConsent] = useState(false);
    const [signBusy, setSignBusy] = useState(false);
    // The lawyer-style window (2026-11-27): "Sign here" on the paper opens the
    // pad, the chosen signature is shown on the paper, Finish signs.
    const [signOpen, setSignOpen] = useState(false);
    const [adopted, setAdopted] = useState(null);
    const [menuOpen, setMenuOpen] = useState(false);
    const [doneInfo, setDoneInfo] = useState(null);
    // Declining ends the agreement for everyone and cannot be undone, so it is
    // deliberately two steps: reveal, then confirm. A single button beside
    // "Sign" is one mis-click away from cancelling a contract.
    const [declineOpen, setDeclineOpen] = useState(false);
    const [declineReason, setDeclineReason] = useState("");
    const [declineBusy, setDeclineBusy] = useState(false);
    const [downloading, setDownloading] = useState(false);
    // The reissued link, shown ONCE. Same contract as the original send: only
    // the hash is stored, so closing this without copying means reissuing
    // again. Keyed by party so two invited signers cannot be confused.
    const [reissued, setReissued] = useState(null);   // {party_id, url, emailed, email}
    const [reissuing, setReissuing] = useState(null); // party_id in flight
    // The DOCUMENT behind the open row: { loading, body, error }. Separate
    // from `viewing` (the list row) so one can never be mistaken for the other.
    const [doc, setDoc] = useState(null);
    const openSeq = useRef(0);
    const focusDone = useRef(null);
    // Request amendment (2026-12-08): a signer asks the author to amend an
    // executed agreement. The author prepares it in the builder.
    const [amendOpen, setAmendOpen] = useState(false);
    const [amendRows, setAmendRows] = useState([{ clause: "", request: "" }]);
    const [amendNote, setAmendNote] = useState("");
    const [followBusy, setFollowBusy] = useState(false);
    const startFollowup = async (mode) => {
        if (!viewing || followBusy) return;
        setFollowBusy(true);
        const { data, error } = await getAgreementPrefill(viewing.id, mode);
        setFollowBusy(false);
        if (error || !data) { toast.show("\u274c " + (error?.message || "Could not open the builder"), "danger"); return; }
        if (onFollowup) onFollowup(data);
    };
    const sendAmendRequest = async () => {
        // A row with a clause but a blank or very short request used to be
        // dropped without a word; the request went out without it.
        const typed = amendRows.map(r => ({ clause: r.clause.trim() || null, request: r.request.trim() })).filter(r => r.clause || r.request);
        if (typed.some(r => r.request.length < 3)) { toast.show("\u26a0\ufe0f Each change needs a request of 3 characters or more. Finish or remove the empty one.", "warn"); return; }
        const rows = typed;
        if (!rows.length) { toast.show("\u26a0\ufe0f Write at least one change", "warn"); return; }
        setFollowBusy(true);
        const { data, error } = await requestAgreementAmendment(viewing.id, rows, amendNote);
        setFollowBusy(false);
        if (error) { toast.show("\u274c " + (error.message || "Could not send the request"), "danger"); return; }
        toast.show("Amendment requested \u2014 the author has been notified", "success");
        setDoc(d => (d ? { ...d, amendments: data?.amendment_requests || d.amendments } : d));
        setAmendOpen(false);
    };

    // The OPEN agreement follows live changes too (2026-11-25): the list
    // refreshes itself, but the open view is a copy of the row it was opened
    // from, and the row may not even be in the current filter any more. A
    // notice about the agreement on screen re-reads it by id.
    const viewingRef = useRef(null);
    viewingRef.current = viewing;
    // Only the LAST re-read may land: two notices in quick succession must not
    // let the older answer replace the newer status.
    const liveSeq = useRef(0);
    useEffect(() => onNotification(async (n) => {
        const id = n?.payload?.agreement_id;
        if (!String(n?.type || "").startsWith("agreement_") || !id || viewingRef.current?.id !== id) return;
        const token = ++liveSeq.current;
        const { data } = await getAgreement(id);
        if (token !== liveSeq.current) return;
        if (data && viewingRef.current?.id === id) { setViewing(mapAgreement(data, user?._id)); applyDoc(data); }
    }), [user?._id]);
    // The open document's follow-ups, decline and expiry, from a fresh read
    // (2026-12-09): a new amendment request or a decline by another party only
    // showed after reopening.
    const applyDoc = (data) => setDoc(d => (d ? { ...d, followups: data.followups || [], amendments: data.amendment_requests || [],
        declined: data.declined || null, expiresAt: data.expires_at || null } : d));
    const refreshOpen = async (id) => {
        const { data } = await getAgreement(id);
        if (data && viewingRef.current?.id === id) { setViewing(mapAgreement(data, user?._id)); applyDoc(data); }
        reload?.();
    };
    // #12: the sender withdraws an agreement still waiting (2026-12-09).
    const [withdrawBusy, setWithdrawBusy] = useState(false);
    const doWithdraw = async () => {
        if (!viewing || withdrawBusy) return;
        if (typeof window !== "undefined" && !window.confirm("Withdraw this agreement? Nobody will be able to sign it. You can revise it and send it again.")) return;
        setWithdrawBusy(true);
        const { error } = await withdrawAgreement(viewing.id);
        setWithdrawBusy(false);
        if (error) toast.show("❌ " + (error.message || "Could not withdraw the agreement"), "danger");
        else toast.show("Agreement withdrawn.", "success");
        await refreshOpen(viewing.id);
    };

    /* Open a row: fetch the document, never trust the row. Sign and decline
       are gated on this having succeeded, so a failed load cannot leave
       somebody able to sign text they were never shown. */
    const openAgreement = async (row) => {
        setViewing(row);
        setSignSig({ method: "canvas", data: "" });
        setSignConsent(false);
        setSignOpen(false); setAdopted(null); setMenuOpen(false); setDoneInfo(null);
        setDeclineOpen(false); setDeclineReason("");
        setDoc({ loading: true, body: null, error: null });

        // Only the latest open counts -- a late reply for a previously opened
        // agreement must not land under the heading of the current one. See
        // the same guard on the lawyer screen.
        const token = ++openSeq.current;
        const { data, error } = await getAgreement(row.id);
        if (token !== openSeq.current) return;

        if (error || !data) {
            setDoc({ loading: false, body: null,
                     error: error?.message || "This agreement could not be loaded." });
            return;
        }
        setDoc({ loading: false, body: data.body_html ?? "", format: data.body_format,
                 eto: data.eto_classification,
                 expiresAt: data.expires_at || null, error: null,
                 derivedFrom: data.derived_from || null, followups: data.followups || [],
                 amendments: data.amendment_requests || [], declined: data.declined || null,
                 authorIsLawyer: !!data.author_is_lawyer });
    };
    useEffect(() => {
        if (!focusAgreementId || focusDone.current === focusAgreementId || loading || paging.error) return;
        const row = agmts.find(a => String(a.id) === String(focusAgreementId));
        if (!row && paging.hasMore) { paging.loadMore(); return; }
        if (!row) return;
        focusDone.current = focusAgreementId;
        openAgreement(row);
    // `openAgreement` intentionally reads the row that was just loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusAgreementId, loading, agmts, paging.hasMore, paging.loadMore, paging.error]);
    const notInList = !!focusAgreementId && !loading && !paging.error && !paging.hasMore
        && !agmts.some(a => String(a.id) === String(focusAgreementId));
    // Not in this list (archived, or another filter): opened by id instead
    // (2026-12-09); "no longer available" only when the server says so.
    const [focusGone, setFocusGone] = useState(false);
    useEffect(() => {
        if (!notInList || focusDone.current === focusAgreementId) return undefined;
        let live = true;
        focusDone.current = focusAgreementId;
        getAgreement(focusAgreementId).then(({ data, error }) => {
            if (!live) return;
            if (error || !data) { setFocusGone(true); return; }
            openAgreement(mapAgreement(data, user?._id));
        }).catch(() => { if (live) setFocusGone(true); });
        return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [notInList, focusAgreementId]);
    const focusAgreementMissing = notInList && focusGone;

    const doArchive = async (a) => {
        const { error } = await archiveAgreement(a.id);
        if (error) {
            toast.show("\u274c " + (error.message || "Could not remove it"), "danger");
            return;
        }
        // Says what happened and how to undo it. "Removed" on its own reads as
        // a delete, which is the one thing this is not.
        toast.show("Removed from your list \u2014 find it under Archived", "info", 5000);
        reload();
    };

    const doUnarchive = async (a) => {
        const { error } = await unarchiveAgreement(a.id);
        if (error) {
            toast.show("\u274c " + (error.message || "Could not restore it"), "danger");
            return;
        }
        toast.show("\u21a9\ufe0f Restored to your list", "success");
        reload();
    };

    const doDownloadRow = async (a) => {
        const { error } = await downloadExecutedAgreement(a.id, `${a.name}.pdf`);
        if (error) {
            toast.show("\u274c " + (typeof error === "string" ? error : error.message || "Could not download it"), "danger");
            return;
        }
        toast.show("\u2b07 Downloaded", "success");
    };

    const doReissue = async (party) => {
        if (viewing?.createdBy !== user?._id) {
            toast.show("❌ Only the agreement creator can resend an invitation", "danger", 6000);
            return;
        }
        setReissuing(party.party_id);
        setReissued(null);
        const { data, error } = await reissueAgreementInvitation(viewing.id, party.party_id);
        setReissuing(null);
        if (error) {
            // `.message` first: the API envelope is {error, status_code}, and
            // reading `.detail` first reduced every refusal to a generic string.
            toast.show("\u274c " + (error.message || error.detail || "Could not reissue the invitation"), "danger", 6000);
            return;
        }
        const token = (data?.invitation_tokens_do_not_store || {})[party.party_id];
        const delivery = (data?.invitation_delivery || {})[party.party_id] || {};
        if (!token) { toast.show("\u26a0\ufe0f No link came back \u2014 try again", "warn"); return; }
        setReissued({
            party_id: party.party_id,
            email: party.email,
            emailed: !!delivery.emailed,
            reason: delivery.reason || null,
            url: `${window.location.origin}/sign#token=${encodeURIComponent(token)}`,
        });
        toast.show(delivery.emailed
            ? "\u2709\ufe0f New link emailed"
            : "\u26a0\ufe0f New link ready \u2014 email did not go out",
            delivery.emailed ? "success" : "warn", 5000);
        reload();
    };

    const doDownload = async () => {
        setDownloading(true);
        const { error } = await downloadExecutedAgreement(
            viewing.id, `${viewing.name || "agreement"}.pdf`);
        setDownloading(false);
        if (error) { toast.show("❌ " + error, "danger"); return; }
        toast.show("⬇ Downloaded", "success");
    };
    // No "Draft" tab. A draft belongs to the lawyer who is writing it and is
    // invisible to the client until it is sent, so this tab could only ever be
    // empty for a client -- and before the server started filtering drafts out
    // of `GET /agreements`, it would have shown the client the lawyer's unsent
    // wording. Only a verified lawyer can create a draft (`create_draft`);
    // every agreement a client can reach starts at `pending`.
    const filters = ["All", "Signed", "Pending", "Rejected", "Archived"];
    // The status is applied by the server (see useMyAgreements); only the
    // free-text search is local, and it says so rather than looking like a
    // second status filter that might disagree with the first.
    const filtered = agmts.filter(a =>
        a.name.toLowerCase().includes(search.toLowerCase())
    );
    const needMine = agmts.filter(a => a.needsMySig).length;

    const closeView = () => {
        onFocusClear?.();
        openSeq.current += 1; setViewing(null); setDoc(null);
        setSignOpen(false); setAdopted(null); setMenuOpen(false); setDoneInfo(null);
        setDeclineOpen(false); setDeclineReason(""); setSignConsent(false);
    };

    const doSign = async () => {
        // What goes is what the paper shows (2026-12-09): the ADOPTED
        // signature, never the pad's live state -- reopening the pad to
        // change it and cancelling used to send the half-drawn one.
        if (!adopted?.data) {
            toast.show("⚠️ Add your signature first — draw, type or upload", "warn");
            return;
        }
        if (!signConsent) {
            toast.show("⚠️ Confirm that you intend to sign this agreement", "warn");
            return;
        }
        setSignBusy(true);
        const { data, error } = await signAgreement(
            viewing.id, adopted.method, adopted.data, true);
        setSignBusy(false);
        if (error) { toast.show("❌ " + (error.message || "Failed to sign"), "danger"); await refreshOpen(viewing.id); return; }
        // The window stays open and says so (like the lawyer side): the
        // header behind it takes the server's answer, not the old Pending.
        setDoneInfo({ executed: data?.status === "executed" });
        if (data && Array.isArray(data.parties)) setViewing(mapAgreement(data, user?._id));
        if (data && "eto_classification" in data) setDoc(d => (d ? { ...d, eto: data.eto_classification } : d));
        reload();
    };

    // "Request changes" (2026-12-09): the server and the lawyer page had it;
    // the client could only decline outright.
    const [changeMode, setChangeMode] = useState(false);
    const [changeRows, setChangeRows] = useState([{ clause: "", request: "" }]);
    const doDecline = async () => {
        let changes = null;
        if (changeMode) {
            changes = changeRows.map(r => ({ clause: r.clause.trim() || null, request: r.request.trim() }))
                .filter(r => r.clause || r.request);
            if (!changes.length || changes.some(r => r.request.length < 3)) {
                toast.show("⚠️ Write each change you need (3 characters or more), or remove the empty one.", "warn");
                return;
            }
        }
        setDeclineBusy(true);
        const { error } = await declineAgreement(viewing.id, declineReason, changes);
        setDeclineBusy(false);
        if (error) { toast.show("❌ " + (error.message || "Failed to decline"), "danger"); return; }
        toast.show(changes ? "Changes requested — the sender has been notified" : "Agreement declined — the other party has been notified", "info", 4000);
        setChangeMode(false); setChangeRows([{ clause: "", request: "" }]);
        closeView();
        reload();
    };
    return (
        <div data-ag-all="">
            <style>{AG_ALL_CSS}</style>
            {/* ── Header: title and how many, search + primary action ── */}
            <header className="al-head">
                <div>
                    <h1>All agreements</h1>
                    <p>
                        {loading && agmts.length === 0 ? "Loading…"
                            : `${paging.total} ${archivedView ? "archived " : ""}agreement${paging.total === 1 ? "" : "s"}`
                              + (!archivedView && needMine > 0 ? ` · ${needMine} need${needMine === 1 ? "s" : ""} your signature` : "")}
                    </p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <label className="al-search">
                        <AdIcon d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3" s={16} />
                        <input aria-label="Search agreements" placeholder="Search by title" value={search} onChange={e => setSearch(e.target.value)} />
                    </label>
                    {/* NOT "Upload New". There is no upload-an-agreement endpoint,
                        so that button would offer a feature that does not exist.
                        This opens the builder, and only when the builder is
                        actually enabled -- otherwise the server refuses the send
                        with a 403 and the button would be a second lie. */}
                    {DIY_BUILDER_ENABLED && (
                        <button type="button" className="al-new" onClick={() => onNavigate("templates")}>
                            <AdIcon d={AD_PATH.plus} s={16} w={2.6} /> New agreement
                        </button>
                    )}
                </div>
            </header>

            {paging.error && (
                <div role="alert" data-agreements-error style={{ marginBottom: 14, padding: "13px 16px", borderRadius: 12, border: `1px solid ${t.warn}66`, background: t.card, color: t.text, fontSize: 13.5 }}>
                    {paging.error} {agmts.length ? "The agreements shown may be incomplete." : "An agreement may still need your signature."}{" "}
                    <button type="button" onClick={reload} style={{ border: 0, background: "none", padding: 0, color: t.primary, fontWeight: 700, cursor: "pointer" }}>Try again</button>
                </div>
            )}
            {focusAgreementMissing && (
                <div role="status" data-agreement-missing style={{ marginBottom: 14, padding: "13px 16px", borderRadius: 12, border: `1px solid ${t.border}`, background: t.card, color: t.textMuted, fontSize: 13.5 }}>
                    The agreement this link points to is no longer available in your list.
                </div>
            )}

            {/* Status filters in one group; Archived apart, because it is a
                view across all four statuses, not a fifth one. */}
            <div className="al-bar">
                <div className="al-seg" role="group" aria-label="Filter by status">
                    {filters.filter(f => f !== "Archived").map(f => (
                        <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>
                    ))}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    {matterNames && Object.keys(matterNames).length > 0 && (
                        <select aria-label="Filter by case" data-matter-filter value={matterFilter}
                            onChange={e => setMatterFilter(e.target.value)} className="al-arch"
                            style={{ appearance: "auto", paddingRight: 10, color: matterFilter ? "var(--ink)" : undefined, maxWidth: 260 }}>
                            <option value="">All cases</option>
                            <option value={NOT_LINKED}>Not linked to a case</option>
                            {Object.entries(matterNames).sort((x, y) => x[1].localeCompare(y[1])).map(([id, name]) => (
                                <option key={id} value={id}>{shortTitle(name)}</option>
                            ))}
                        </select>
                    )}
                    <button type="button" className="al-arch" aria-pressed={archivedView}
                        onClick={() => setFilter(archivedView ? "All" : "Archived")}>
                        <AdIcon d="M3 5h18v4H3zM5 9v10h14V9M10 13h4" s={15} />Archived
                    </button>
                </div>
            </div>

            {/* ── Table ── */}
            {/* Desktop layout (the client UI targets desktop). No scroll box: it
                would clip the row menu that opens below each row. */}
            <div className="al-table">
                <div className="al-grid al-th">
                    {["DOCUMENT", "PARTIES", "STATUS", "PROGRESS", "ACTIONS"].map(h => (
                        <div key={h} style={h === "ACTIONS" ? { textAlign: "right" } : undefined}>{h}</div>
                    ))}
                </div>

                {filtered.map(a => {
                    const look = rowLook(a);
                    const others = (a.parties || []).filter(p => p.user_id !== a.createdBy);
                    const sender = (a.parties || []).find(p => p.user_id === a.createdBy);
                    const senderName = sender?.full_name || "You";
                    const pct = a.totalParties ? Math.round((a.signedCount / a.totalParties) * 100) : 0;
                    const ini = n => (n || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";
                    return (
                        <div key={a.id} data-agreement={a.id} data-focused={String(a.id) === String(focusAgreementId) ? "" : undefined}
                            className="al-grid al-tr" style={{ "--c": look.c, outline: String(a.id) === String(focusAgreementId) ? `2px solid ${t.primary}` : "none", outlineOffset: -2 }} onClick={() => openAgreement(a)}>
                            {/* DOCUMENT — the icon is tinted by state, so the
                                column reads at a glance without the chip. */}
                            <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                                <span className="al-ic"><AdIcon d={AD_PATH[look.icon]} s={18} w={look.icon === "check" ? 2.4 : 2} /></span>
                                <div style={{ minWidth: 0 }}>
                                    <div className="al-title">{a.name}</div>
                                    <div className="al-sub">{a.isEngagementLetter ? "Engagement letter" : "Agreement"}{a.date ? ` · ${a.date}` : ""}</div>
                                    {/* The matter chip (board 7): its NAME from the
                                        client's own matters, never a raw id. */}
                                    <span data-matter-chip={a.caseId || "none"} style={{
                                        display: "inline-flex", alignItems: "center", marginTop: 5, height: 22, padding: "0 9px", borderRadius: 999,
                                        fontSize: 11.5, fontWeight: 700, whiteSpace: "nowrap", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis",
                                        background: a.caseId ? "var(--brand-soft, rgba(62,224,161,.13))" : "var(--chip-n, rgba(255,255,255,.08))",
                                        color: a.caseId ? "var(--brand-text, #5EE6B0)" : "var(--muted)",
                                    }}>
                                        {a.caseId ? shortTitle(matterNames?.[String(a.caseId)] || "On a case", 40) : "Not linked"}
                                    </span>
                                </div>
                            </div>

                            {/* PARTIES — the sender is labelled; the rest are
                                COUNTED rather than assumed to be one. An
                                agreement may have three parties, and a fixed
                                Sender/Recipient pair would silently drop the
                                third. A recipient's ring is green once signed. */}
                            <div style={{ minWidth: 0 }}>
                                <div className="al-avs">
                                    <span className="al-av" style={{ "--c": "#9aa8a6" }} title={`Sender — ${senderName}`}>{ini(senderName)}</span>
                                    {others.slice(0, 3).map((p, n) => (
                                        <span key={n} className="al-av" style={{ "--c": p.signed ? AD_MINT : AD_GOLD }}
                                            title={`${p.full_name || p.email || "Invited signer"} — ${p.signed ? "signed" : "not signed yet"}`}>
                                            {ini(p.full_name || p.email || "Invited")}
                                        </span>
                                    ))}
                                    {others.length > 3 && <span style={{ marginLeft: 6, fontSize: 11.5, color: "var(--muted)" }}>+{others.length - 3}</span>}
                                </div>
                                <div className="al-sub" style={{ marginTop: 5 }}>
                                    Sender {senderName} · {others.length > 1 ? `Recipients (${others.length})` : `Recipient ${others[0]?.full_name || others[0]?.email || "—"}`}
                                </div>
                            </div>

                            {/* STATUS */}
                            <span className="al-chip"><i />{a.expired ? "Expired" : a.needsMySig ? "Needs you" : a.status}</span>

                            {/* PROGRESS */}
                            <div>
                                <div className="al-pbar"><i style={{ width: `${pct}%` }} /></div>
                                <div className="al-sub" style={{ marginTop: 5 }}>{a.signedCount}/{a.totalParties} signed</div>
                            </div>

                            {/* ACTIONS — the one step that moves it on, then the menu. */}
                            <div className="al-acts" onClick={e => e.stopPropagation()}>
                                {a.needsMySig ? (
                                    <button type="button" className="al-btn solid" style={{ "--a": AD_MINT }} onClick={() => openAgreement(a)}>Sign</button>
                                ) : a.rawStatus === "executed" ? (
                                    <button type="button" className="al-btn" style={{ "--a": AD_LAV }} onClick={() => doDownloadRow(a)}>PDF ↓</button>
                                ) : (
                                    <button type="button" className="al-btn" style={{ "--a": AD_CYAN }} onClick={() => openAgreement(a)}>Open</button>
                                )}
                                <RowMenu
                                    agreement={a}
                                    archivedView={archivedView}
                                    onOpen={() => openAgreement(a)}
                                    onDownload={() => doDownloadRow(a)}
                                    onArchive={() => doArchive(a)}
                                    onUnarchive={() => doUnarchive(a)}
                                />
                            </div>
                        </div>
                    );
                })}

                {/* HOW MANY THERE ARE. Without the total, a list that stops at
                    its page size looks exactly like a complete one. The counts
                    stay honest about loaded-vs-total rather than printing a
                    tidy range the data does not support. */}
                {!loading && agmts.length > 0 && (
                    <div className="al-foot">
                        <span>
                            {filtered.length === agmts.length
                                ? `Showing ${agmts.length} of ${paging.total}`
                                : `Showing ${filtered.length} of ${agmts.length} loaded (${paging.total} total)`}
                        </span>
                        {paging.hasMore && (
                            <button type="button" className="al-btn" style={{ "--a": AD_CYAN }} onClick={paging.loadMore} disabled={loading}>
                                Load more
                            </button>
                        )}
                    </div>
                )}
                {loading && agmts.length === 0 ? (
                    <div className="al-empty">Loading agreements…</div>
                ) : filtered.length === 0 && !loading && (
                    <div className="al-empty">
                        <b>{search ? "Nothing matches your search" : archivedView ? "Nothing archived" : filter === "All" ? "No agreements yet" : `No ${filter.toLowerCase()} agreements`}</b>
                        {search ? "Try another title."
                            : archivedView ? "Agreements you remove from your list appear here."
                                : filter === "All" ? "Agreements shared with you appear here for you to read and sign." : "Try another filter."}
                    </div>
                )}
            </div>

            {/* View / Sign window — the same layout as the lawyer side
                (2026-11-27): one top bar, the agreement as a paper, "Sign
                here" on the paper, a signature popup, Finish in the top bar. */}
            {viewing && (() => {
                const myId = user?._id;
                const names = list => list.map(p => p.full_name || p.email || "Invited signer").join(", ");
                const others = (viewing.parties || []).filter(p => p.user_id !== myId);
                const waitingFor = others.filter(p => !p.signed);
                const statusLine = viewing.rawStatus === "executed" ? "Signed by everyone"
                    : viewing.rawStatus === "cancelled" ? (viewing.declined?.kind === "withdrawn" ? "Withdrawn — this agreement has ended"
                        : viewing.declined?.kind === "cancelled" ? "Cancelled — this agreement has ended" : "Declined — this agreement has ended")
                    : viewing.expired ? "Expired — it can no longer be signed. Ask the sender for a new one if you still need it."
                    : viewing.needsMySig ? `From ${names(others) || "the other party"} — waiting for your signature`
                    : waitingFor.length ? `You signed — waiting for ${names(waitingFor)}` : "Waiting for the other signatures";
                // GATED ON THE BODY: no signing text nobody saw.
                const signing = !!(viewing.needsMySig && doc && !doc.loading && !doc.error);
                const reading = signing && !doneInfo;
                const signedOn = iso => iso ? new Date(iso).toLocaleDateString("en-GB", AG_PKT_DAY) : "";
                const chipBtn = { height: 40, padding: "0 16px", borderRadius: 10, border: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 700,
                    display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, whiteSpace: "nowrap" };
                const mint = { ...chipBtn, background: "linear-gradient(135deg,#3EE0A1,#2EC4D6)", color: "#04212A" };
                const neutral = { ...chipBtn, background: `${t.text}1A`, color: t.text, border: `1px solid ${t.text}24` };
                const overlay = { position: "fixed", inset: 0, zIndex: 10001, background: "rgba(5,15,18,.55)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "56px 20px 20px", overflowY: "auto" };
                const dialog = { width: "min(740px, 100%)", borderRadius: 20, background: t.surface, border: `1px solid ${t.border}`, padding: "22px 24px", boxShadow: "0 30px 60px -20px rgba(0,0,0,.85)" };
                // The pad draws in the theme colour; on the paper it reads as dark ink.
                const sigMark = sig => sig?.method === "typed"
                    ? <span style={{ fontFamily: "'Brush Script MT', 'Segoe Script', cursive", fontStyle: "italic", fontSize: 30, color: "#1A3E8C" }}>{sig.data}</span>
                    : <img src={sig?.data} alt="Your signature" style={{ height: 50, maxWidth: 280, objectFit: "contain", objectPosition: "left bottom",
                        filter: sig?.method === "canvas" ? "brightness(0.3) saturate(1.6)" : "none" }} />;

                return (
                <div onClick={closeView} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "stretch" }}>
                    <div data-agreement-window onClick={e => { e.stopPropagation(); if (menuOpen) setMenuOpen(false); }} style={{
                        background: t.card, width: "100%", height: "100%", display: "flex", flexDirection: "column", overflowY: "auto", position: "relative",
                    }}>
                        {/* ONE TOP BAR: title and where it stands, the actions right. */}
                        <div data-agreement-topbar style={{ position: "sticky", top: 0, zIndex: 2, display: "flex", alignItems: "center", gap: 12, padding: "12px 22px", borderBottom: `1px solid ${t.border}`, background: t.surface }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 16, fontWeight: 700, color: t.text, fontFamily: "Literata, Georgia, serif", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{viewing.name}</div>
                                <div data-agreement-subtitle style={{ fontSize: 12.5, color: t.textMuted }}>
                                    {[statusLine, doc?.eto ? `Signing method: ${doc.eto}` : null].filter(Boolean).join(" · ")}
                                </div>
                            </div>
                            <div data-topbar-actions style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                {reading ? (<>
                                    <button type="button" data-finish disabled={!adopted || signBusy} onClick={doSign}
                                        title={adopted ? "Sign the agreement" : "Add your signature on the agreement first"}
                                        style={{ ...mint, height: 32, minWidth: 84, padding: "0 16px", fontSize: 13, opacity: !adopted || signBusy ? 0.5 : 1, cursor: !adopted || signBusy ? "not-allowed" : "pointer",
                                            boxShadow: adopted ? "0 0 0 3px rgba(94,230,176,.25)" : "none" }}>{signBusy ? "Signing…" : "Finish"}</button>
                                    <div style={{ position: "relative" }}>
                                        <button type="button" data-more-actions aria-label="More actions" aria-expanded={menuOpen}
                                            onClick={e => { e.stopPropagation(); setMenuOpen(v => !v); }} style={{ ...neutral, height: 32, width: 32, padding: 0, fontSize: 16, lineHeight: 1 }}>⋯</button>
                                        {menuOpen && (
                                            <div role="menu" onClick={e => e.stopPropagation()} style={{ position: "absolute", right: 0, top: 38, zIndex: 4, width: 230, padding: 6, borderRadius: 12,
                                                background: t.surface, border: `1px solid ${t.border}`, boxShadow: "0 20px 40px -16px rgba(0,0,0,.8)" }}>
                                                <button type="button" role="menuitem" data-request-changes onClick={() => { setMenuOpen(false); setChangeMode(true); setDeclineOpen(true); }}
                                                    style={{ width: "100%", height: 40, marginBottom: 4, padding: "0 12px", borderRadius: 8, border: 0, background: `${t.warn}1A`, textAlign: "left", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 600, color: t.text }}>
                                                    Request changes…
                                                </button>
                                                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setChangeMode(false); setDeclineOpen(true); }}
                                                    style={{ width: "100%", height: 40, padding: "0 12px", borderRadius: 8, border: 0, background: `${t.danger}14`, textAlign: "left", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 600, color: t.danger }}>
                                                    Decline to sign…
                                                </button>
                                                <button type="button" role="menuitem" onClick={closeView}
                                                    style={{ width: "100%", height: 40, marginTop: 4, padding: "0 12px", borderRadius: 8, border: 0, background: `${t.text}0F`, textAlign: "left", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 600, color: t.text }}>
                                                    Finish later
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </>) : (
                                    <StatusBadge status={viewing.status} />
                                )}
                                <span aria-hidden="true" style={{ width: 1, height: 20, background: t.border, margin: "0 2px" }} />
                                <button type="button" aria-label="Close" onClick={closeView} style={{ background: `${t.text}12`, border: `1px solid ${t.border}`, borderRadius: 7, width: 26, height: 26, padding: 0, cursor: "pointer", color: t.textMuted, display: "grid", placeItems: "center" }}><LIcon name="x" size={13} stroke={2.2} /></button>
                            </div>
                        </div>

                        <div data-agreement-doc style={{ flex: "1 0 auto", padding: "24px", background: "rgba(0,0,0,.16)" }}>
                            <div style={{ maxWidth: 1120, margin: "0 auto" }}>
                                {viewing.declined && (
                                    <div role="note" data-agreement-declined style={{
                                        padding: "12px 14px", borderRadius: 12, marginBottom: 14,
                                        background: `${t.danger || "#FF6B7A"}14`, border: `1px solid ${t.danger || "#FF6B7A"}45`,
                                    }}>
                                        <div style={{ fontSize: 13, fontWeight: 700, color: t.text }}>
                                            {viewing.declined.kind === "cancelled" ? "Cancelled because the engagement or case ended"
                                                : viewing.declined.kind === "withdrawn"
                                                ? (viewing.declined.by_user_id === user?._id ? "You withdrew this agreement" : `Withdrawn by ${viewing.declined.by_name || "the sender"}`)
                                                : viewing.declined.by_user_id && viewing.declined.by_user_id === user?._id
                                                ? "You declined this agreement"
                                                : `Declined by ${viewing.declined.by_name || "a party"}`}
                                            {viewing.declined.at ? ` on ${new Date(viewing.declined.at).toLocaleDateString("en-GB", AG_PKT_DAY)}` : ""}
                                        </div>
                                        <div data-decline-reason style={{ fontSize: 12.5, color: t.textMuted, marginTop: 4, whiteSpace: "pre-wrap" }}>
                                            {viewing.declined.reason ? `${viewing.declined.kind === "changes_requested" ? "Note" : "Reason"}: ${viewing.declined.reason}`
                                                : viewing.declined.kind === "changes_requested" ? "" : "No reason was given."}
                                        </div>
                                        {viewing.declined.kind === "changes_requested" && (viewing.declined.changes || []).length > 0 && (
                                            <div data-requested-changes style={{ marginTop: 8, fontSize: 13, color: t.text }}>
                                                <b>Changes asked for:</b>
                                                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                                                    {viewing.declined.changes.map((c, i) => <li key={i}>{c.clause ? <b>{c.clause}: </b> : null}{c.request}</li>)}
                                                </ul>
                                            </div>
                                        )}
                                        {/* The author revises after ANY decline (an invited
                                            signer's decline is a plain one); a lawyer cannot
                                            write in the app, so on theirs the party may
                                            (2026-12-09). */}
                                        {(viewing.createdBy === user?._id || doc?.authorIsLawyer) && DIY_BUILDER_ENABLED
                                            && viewing.declined.kind !== "cancelled"
                                            && !(doc?.followups || []).length && (
                                            <button type="button" data-revise-resend disabled={followBusy} onClick={() => startFollowup("revise")}
                                                style={{ ...mint, height: 36, fontSize: 13, marginTop: 10 }}>
                                                {followBusy ? "Opening…" : "Revise & resend"}
                                            </button>
                                        )}
                                    </div>
                                )}

                                {/* The sender's own exits (2026-12-09): withdraw one still
                                    waiting, send an expired one again. */}
                                {viewing.createdBy === user?._id && viewing.rawStatus === "pending" && (
                                    <div data-sender-actions style={{ marginBottom: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13, color: t.textMuted }}>
                                        {viewing.expired ? (<>
                                            <span style={{ flex: 1, minWidth: 200 }}>It expired before everyone signed. You can send it again.</span>
                                            {DIY_BUILDER_ENABLED && !(doc?.followups || []).length && (
                                                <button type="button" data-resend-expired disabled={followBusy} onClick={() => startFollowup("revise")}
                                                    style={{ ...mint, height: 36, fontSize: 13 }}>{followBusy ? "Opening…" : "Send it again"}</button>
                                            )}
                                        </>) : (<>
                                            <span style={{ flex: 1, minWidth: 200 }}>Sent to the wrong person, or a mistake in it? You can withdraw it.</span>
                                            <button type="button" data-withdraw-agreement disabled={withdrawBusy} onClick={doWithdraw}
                                                style={{ ...chipBtn, height: 36, fontSize: 13, background: t.danger || "#E5484D", color: "#fff" }}>
                                                {withdrawBusy ? "Withdrawing…" : "Withdraw"}
                                            </button>
                                        </>)}
                                    </div>
                                )}

                                {/* Where it came from and what followed it (2026-12-08). */}
                                {(doc?.derivedFrom || (doc?.followups || []).length > 0 || (doc?.amendments || []).length > 0) && (
                                    <div data-followup-strip style={{ marginBottom: 14, padding: "12px 14px", borderRadius: 12, background: t.surface,
                                        border: `1px solid ${t.border}`, fontSize: 13, color: t.text, lineHeight: 1.55, display: "flex", flexDirection: "column", gap: 8 }}>
                                        {doc.derivedFrom && <div data-derived-from>{doc.derivedFrom.kind === "amend" ? "Amends " : "Revised version of "}<b>{doc.derivedFrom.title || "an earlier agreement"}</b></div>}
                                        {(doc.amendments || []).map(r => (
                                            <div key={r.id} data-amendment-request={r.status}>
                                                <b>Amendment requested by {r.by_name || "a party"}</b> · {r.status === "answered" ? "answered" : "waiting for the author"}{r.note ? ` \u2014 ${r.note}` : ""}
                                                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                                                    {(r.changes || []).map((c, i) => <li key={i}>{c.clause ? <b>{c.clause}: </b> : null}{c.request}</li>)}
                                                </ul>
                                            </div>
                                        ))}
                                        {(doc.followups || []).map(f => (
                                            <div key={f.agreement_id} data-followup={f.kind}>{f.kind === "amend" ? "Amended by " : "Replaced by a revised version: "}<b>{f.title || "a newer agreement"}</b></div>
                                        ))}
                                    </div>
                                )}

                                {/* FROM THE FETCHED DOCUMENT, not the list row; only
                                    while it still matters. */}
                                {viewing.rawStatus === "pending" && doc?.expiresAt && (
                                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14, padding: "9px 13px", borderRadius: 10,
                                        background: t.warn + "12", border: `1px solid ${t.warn}35`, fontSize: 12.5, color: t.textMuted }}>
                                        <LIcon name="clock" size={15} stroke={2} style={{ color: t.warn }} />
                                        <span>
                                            Signatures can be added until{" "}
                                            <strong style={{ color: t.text }}>{signedOn(doc.expiresAt)}</strong>. After that a new agreement has to be sent.
                                        </span>
                                    </div>
                                )}

                                {/* Resend: ONLY for an invited signer who has not signed,
                                    and only by the agreement's creator. */}
                                {viewing.rawStatus === "pending" && viewing.createdBy === user?._id && viewing.parties.some(p => p.external && !p.signed) && (
                                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
                                        {viewing.parties.filter(p => p.external && !p.signed).map((p, i) => (
                                            <button key={p.party_id || p.email || i} type="button" disabled={reissuing === p.party_id} onClick={() => doReissue(p)}
                                                title="Send this person a new one-time link. The old link stops working."
                                                style={{ ...neutral, height: 34, fontSize: 13 }}>
                                                <LIcon name="mail" size={14} stroke={2} />
                                                {reissuing === p.party_id ? "Sending…" : `Resend link to ${p.email || p.full_name || "invited signer"}`}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                {/* Shown ONCE, right where the button was pressed. */}
                                {reissued && (
                                    <div style={{ padding: "12px 14px", borderRadius: 12, marginBottom: 14, background: t.primaryGlow2, border: `1.5px solid ${t.primary}55` }}>
                                        <div style={{ fontSize: 12, fontWeight: 700, color: t.text, marginBottom: 4 }}>New link for {reissued.email}</div>
                                        <div style={{ fontSize: 12.5, marginBottom: 8, lineHeight: 1.6, color: reissued.emailed ? t.success : t.warn }}>
                                            {reissued.emailed
                                                ? "Emailed again. The previous link no longer works."
                                                : `Not emailed — ${deliveryReason(reissued.reason)}. Send this link yourself. The previous link no longer works.`}
                                        </div>
                                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                            <input readOnly value={reissued.url} onFocus={e => e.target.select()} style={{
                                                flex: 1, minWidth: 0, padding: "7px 10px", borderRadius: 8,
                                                background: t.card, border: `1px solid ${t.border}`, color: t.textMuted, fontSize: 12, fontFamily: "monospace",
                                            }} />
                                            <Btn onClick={() => {
                                                navigator.clipboard?.writeText(reissued.url)
                                                    .then(() => toast.show("📋 Link copied", "success"))
                                                    .catch(() => toast.show("⚠️ Copy failed — select the text", "warn"));
                                            }} style={{ padding: "8px 16px", fontSize: 13, fontWeight: 700 }}>Copy</Btn>
                                        </div>
                                        <div style={{ fontSize: 12, color: t.textMuted, marginTop: 7 }}>
                                            Shown once — only its hash is stored, so it cannot be displayed again.
                                        </div>
                                    </div>
                                )}

                                {/* THE DOCUMENT, fetched by id. "No content." is only
                                    ever a body the server really returned empty. */}
                                {doc?.loading ? (
                                    <div style={{ background: t.inputBg, border: `1px solid ${t.border}`, borderRadius: 12, padding: "22px 20px", fontSize: 13, color: t.textMuted, textAlign: "center" }}>
                                        Loading the agreement…
                                    </div>
                                ) : doc?.error ? (
                                    <div style={{ background: `${t.danger}12`, border: `1px solid ${t.danger}40`, borderRadius: 12, padding: "18px 20px", fontSize: 13, lineHeight: 1.7, color: t.danger }}>
                                        {doc.error}
                                        <div style={{ color: t.textMuted, marginTop: 6, fontSize: 12 }}>
                                            Nothing can be signed until the wording is on screen.
                                        </div>
                                    </div>
                                ) : (
                                    <article data-agreement-paper data-keep-font="" style={{ padding: "56px 72px", borderRadius: 4,
                                        background: "#FBFAF6", color: "#1E1C21", fontFamily: "Literata, Georgia, serif", boxShadow: "0 1px 3px rgba(0,0,0,.4), 0 24px 50px -24px rgba(0,0,0,.7)" }}>
                                        <div style={{ textAlign: "center", fontFamily: "'Hanken Grotesk', system-ui, sans-serif", fontSize: 11.5, fontWeight: 700, letterSpacing: ".18em", color: "#7F7B85" }}>
                                            {viewing.isEngagementLetter ? "ENGAGEMENT LETTER" : "AGREEMENT"}
                                        </div>
                                        <h2 style={{ margin: "8px 0 18px", textAlign: "center", fontSize: 22, fontWeight: 600, lineHeight: 1.3, color: "#1E1C21" }}>{viewing.name}</h2>
                                        {viewing.parties.length > 0 && (
                                            <p style={{ margin: "0 0 16px", fontSize: 14.5, color: "#5A5660" }}>
                                                Between {viewing.parties.map((p, i) => (
                                                    <span key={p.user_id || p.party_id || p.email || i}>{i > 0 && (i === viewing.parties.length - 1 ? " and " : ", ")}<b style={{ color: "#1E1C21" }}>{p.full_name || p.email || "Invited signer"}</b></span>
                                                ))}.
                                            </p>
                                        )}
                                        <AgreementBody body={doc?.body} format={doc?.format}
                                            style={{ background: "transparent", border: 0, padding: 0, fontSize: 17, lineHeight: 1.85, color: "#1E1C21", fontFamily: "Literata, Georgia, serif" }} />
                                        {/* The signature lines. KEYED BY WHATEVER IDENTIFIES THE
                                            PARTY: an external signer has no user_id. */}
                                        <div data-signature-lines style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(3, Math.max(1, viewing.parties.length))}, minmax(0, 1fr))`, gap: 28, marginTop: 30 }}>
                                            {viewing.parties.map((p, i) => {
                                                const mine = !!myId && p.user_id === myId;
                                                return (
                                                    <div key={p.user_id || p.party_id || p.email || i} data-party-line={p.signed ? "signed" : mine ? "you" : "waiting"}
                                                        style={{ display: "flex", flexDirection: "column", gap: 6, fontFamily: "'Hanken Grotesk', system-ui, sans-serif" }}>
                                                        <div style={{ height: 50, display: "flex", alignItems: "flex-end" }}>
                                                            {p.signed ? (
                                                                <span style={{ fontFamily: "'Brush Script MT', 'Segoe Script', cursive", fontStyle: "italic", fontSize: 26, color: "#1A3E8C" }}>{p.full_name || "Signed"}</span>
                                                            ) : mine && reading && adopted ? (
                                                                <button type="button" data-adopted-signature onClick={() => setSignOpen(true)} title="Change your signature"
                                                                    style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }}>{sigMark(adopted)}</button>
                                                            ) : mine && reading ? (
                                                                <button type="button" data-sign-here onClick={() => setSignOpen(true)}
                                                                    style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 8, height: 44, padding: "0 18px", borderRadius: 6,
                                                                        background: "#FFF3B8", border: "2px solid #E0B400", color: "#3A2A00", fontSize: 14, fontWeight: 700, fontFamily: "inherit",
                                                                        cursor: "pointer", boxShadow: "0 6px 14px -6px rgba(180,130,0,.6)" }}>
                                                                    <LIcon name="squarePen" size={15} stroke={2} /> Sign here<span aria-hidden="true" style={{ position: "absolute", top: -10, right: -7, color: "#D92D20", fontSize: 18 }}>*</span>
                                                                </button>
                                                            ) : null}
                                                        </div>
                                                        <div style={{ borderTop: "1px solid #C9C5CE", paddingTop: 6, fontSize: 13, color: "#1E1C21" }}>
                                                            <b>{p.full_name || p.email || "Invited signer"}</b>{mine ? " (you)" : ""}
                                                            {p.external && (
                                                                /* Said on the party itself: this is where someone
                                                                   decides how much to trust the signature. */
                                                                <span title="Invited by email — identity not verified by us" style={{ marginLeft: 6, fontSize: 10, fontWeight: 700, color: "#92650B", background: "#F6E7C1", borderRadius: 5, padding: "1px 5px" }}>
                                                                    EMAIL{p.invitation_status === "revoked" ? " · REVOKED" : p.invitation_status === "expired" ? " · EXPIRED" : ""}</span>
                                                            )}
                                                        </div>
                                                        <span style={{ fontSize: 12, fontWeight: 700, color: p.signed || (mine && adopted) ? "#0E7A55" : mine && viewing.needsMySig ? "#92650B" : "#7F7B85" }}>
                                                            {p.signed ? `✓ Signed${p.signed_at ? ` ${signedOn(p.signed_at)}` : ""}`
                                                                : mine && adopted ? "✓ Your signature — click Finish to complete"
                                                                : mine && viewing.needsMySig ? "Waiting for you" : "Waiting"}
                                                        </span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </article>
                                )}

                                {/* Only once EXECUTED: the server refuses a PDF before. */}
                                {viewing.rawStatus === "executed" && doc && !doc.loading && !doc.error && (
                                    <div style={{ marginTop: 16 }}>
                                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                                        <button type="button" disabled={downloading} onClick={doDownload} style={{ ...mint, cursor: downloading ? "not-allowed" : "pointer" }}>
                                            <LIcon name="download" size={15} stroke={2} />{downloading ? "Preparing…" : "Download signed copy"}
                                        </button>
                                        {(viewing.createdBy === user?._id || doc?.authorIsLawyer) && DIY_BUILDER_ENABLED && (
                                            <button type="button" data-prepare-amendment disabled={followBusy} onClick={() => startFollowup("amend")}
                                                title="Write an amendment. This agreement stays exactly as signed." style={neutral}>
                                                {followBusy ? "Opening…" : "Prepare amendment"}
                                            </button>
                                        )}
                                        {viewing.createdBy !== user?._id && !doc?.authorIsLawyer && (
                                            <button type="button" data-request-amendment onClick={() => { setAmendRows([{ clause: "", request: "" }]); setAmendNote(""); setAmendOpen(true); }}
                                                title="Ask the author to send an amendment. This agreement stays as signed." style={neutral}>
                                                Request amendment
                                            </button>
                                        )}
                                        </div>
                                        <div style={{ fontSize: 12, color: t.textFaint, marginTop: 7, lineHeight: 1.5 }}>
                                            Includes the signature record: who signed, how, when the
                                            server recorded it, and the digest of the signed text.
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {amendOpen && (
                            <div style={overlay} onClick={() => setAmendOpen(false)}>
                                <div data-amend-dialog onClick={e => e.stopPropagation()} style={dialog}>
                                    <div style={{ fontSize: 20, fontWeight: 800, color: t.text }}>Request an amendment</div>
                                    <div style={{ fontSize: 13.5, color: t.textMuted, marginTop: 4, lineHeight: 1.5 }}>
                                        This agreement stays exactly as signed. The author is asked to send an &ldquo;Amendment to &hellip;&rdquo; agreement, which everyone signs again.
                                    </div>
                                    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 16 }}>
                                        {amendRows.map((r, i) => (
                                            <div key={i} style={{ display: "grid", gridTemplateColumns: "150px 1fr auto", gap: 8, alignItems: "start" }}>
                                                <Input value={r.clause} maxLength={120} placeholder="Clause (optional)" aria-label={`Clause ${i + 1}`}
                                                    onChange={e => setAmendRows(rs => rs.map((x, j) => j === i ? { ...x, clause: e.target.value } : x))} />
                                                <textarea value={r.request} maxLength={600} rows={2} placeholder="What should change?" aria-label={`Change ${i + 1}`}
                                                    onChange={e => setAmendRows(rs => rs.map((x, j) => j === i ? { ...x, request: e.target.value } : x))}
                                                    style={{ boxSizing: "border-box", border: `1px solid ${t.border}`, borderRadius: 10, background: t.inputBg, color: t.text, fontSize: 13.5, padding: "9px 10px", outline: "none", fontFamily: "inherit", resize: "vertical" }} />
                                                <button type="button" aria-label="Remove this change" disabled={amendRows.length === 1}
                                                    onClick={() => setAmendRows(rs => rs.filter((_, j) => j !== i))} style={{ ...neutral, width: 40, padding: 0 }}>\u2715</button>
                                            </div>
                                        ))}
                                        {amendRows.length < 10 && (
                                            <button type="button" onClick={() => setAmendRows(rs => [...rs, { clause: "", request: "" }])} style={{ ...neutral, alignSelf: "flex-start", height: 34, fontSize: 13 }}>+ Add another change</button>
                                        )}
                                        <Input value={amendNote} maxLength={1000} placeholder="Note for the author (optional)" onChange={e => setAmendNote(e.target.value)} />
                                    </div>
                                    <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 16 }}>
                                        <button type="button" disabled={followBusy} onClick={() => setAmendOpen(false)} style={neutral}>Cancel</button>
                                        <button type="button" data-send-amend disabled={followBusy} onClick={sendAmendRequest} style={mint}>{followBusy ? "Sending…" : "Send amendment request"}</button>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* The signature popup, from "Sign here". */}
                        {reading && signOpen && (
                            <div style={overlay} onClick={() => setSignOpen(false)}>
                                <div data-agreement-sign onClick={e => e.stopPropagation()} style={dialog}>
                                    <div style={{ display: "flex", alignItems: "center", marginBottom: 12 }}>
                                        <div>
                                            <div style={{ fontSize: 20, fontWeight: 800, color: t.text, lineHeight: 1.25 }}>Add your signature</div>
                                            <div style={{ fontSize: 13.5, color: t.textMuted, marginTop: 2, lineHeight: 1.4 }}>It goes on the agreement in dark ink</div>
                                        </div>
                                        <button type="button" aria-label="Cancel" onClick={() => setSignOpen(false)}
                                            style={{ marginLeft: "auto", width: 30, height: 30, borderRadius: 8, border: `1px solid ${t.border}`, background: `${t.text}12`, color: t.textMuted, cursor: "pointer", display: "grid", placeItems: "center" }}>
                                            <LIcon name="x" size={14} stroke={2.2} />
                                        </button>
                                    </div>
                                    <div data-keep-font=""><SignaturePad height={200} onChange={setSignSig} /></div>
                                    <label data-sign-consent style={{ display: "flex", gap: 12, alignItems: "flex-start", marginTop: 14, padding: "12px 14px", borderRadius: 12,
                                        background: signConsent ? `${t.success}14` : `${t.text}0D`, border: `1px solid ${signConsent ? `${t.success}66` : t.border}`,
                                        fontSize: 14, color: t.text, lineHeight: 1.5, cursor: "pointer" }}>
                                        <input type="checkbox" checked={signConsent} onChange={e => setSignConsent(e.target.checked)}
                                            style={{ width: 18, height: 18, marginTop: 2, accentColor: "#3EE0A1", flexShrink: 0 }} />
                                        <span>I have read this agreement and intend the signature above to be my signature on it.</span>
                                    </label>
                                    <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 16 }}>
                                        {/* WHAT IS RECORDED, not what it amounts to in law. */}
                                        <span title="We record your account, the time, your IP address where it can be determined, and a digest of the text you signed."
                                            style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: t.textMuted, maxWidth: 300, lineHeight: 1.4 }}>
                                            <LIcon name="shield" size={14} stroke={2} /> Time, method and a digest of the text are recorded
                                        </span>
                                        <span style={{ flex: 1 }} />
                                        <button type="button" onClick={() => setSignOpen(false)} style={neutral}>Cancel</button>
                                        <button type="button" data-use-signature disabled={!signSig.data || !signConsent}
                                            onClick={() => { setAdopted({ ...signSig }); setSignOpen(false); }}
                                            style={{ ...mint, opacity: !signSig.data || !signConsent ? 0.45 : 1, cursor: !signSig.data || !signConsent ? "not-allowed" : "pointer" }}>
                                            Use this signature
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Decline, from the ⋯ menu: still two deliberate steps. */}
                        {reading && declineOpen && (
                            <div style={overlay} onClick={() => { setDeclineOpen(false); setDeclineReason(""); }}>
                                <div data-decline-dialog onClick={e => e.stopPropagation()} style={dialog}>
                                    <div style={{ fontSize: 12, fontWeight: 700, color: t.danger, textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: 10 }}>
                                        {changeMode ? "Request changes — this agreement ends, and the sender can send a revised one"
                                            : "Decline — this ends the agreement and cannot be undone"}
                                    </div>
                                    {changeMode && (
                                        <div data-change-rows style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 10 }}>
                                            {changeRows.map((r, i) => (
                                                <div key={i} style={{ display: "flex", gap: 8 }}>
                                                    <Input placeholder="Clause (optional)" value={r.clause} maxLength={120}
                                                        onChange={e => setChangeRows(rows => rows.map((x, j) => j === i ? { ...x, clause: e.target.value } : x))} style={{ width: 160 }} />
                                                    <Input placeholder="What should change" value={r.request} maxLength={600}
                                                        onChange={e => setChangeRows(rows => rows.map((x, j) => j === i ? { ...x, request: e.target.value } : x))} style={{ flex: 1 }} />
                                                    {changeRows.length > 1 && (
                                                        <button type="button" aria-label="Remove this change" onClick={() => setChangeRows(rows => rows.filter((_, j) => j !== i))} style={neutral}>✕</button>
                                                    )}
                                                </div>
                                            ))}
                                            {changeRows.length < 10 && (
                                                <button type="button" onClick={() => setChangeRows(rows => [...rows, { clause: "", request: "" }])} style={{ ...neutral, alignSelf: "flex-start" }}>+ Add another change</button>
                                            )}
                                        </div>
                                    )}
                                    <Input placeholder={changeMode ? "Note (optional)" : "Reason (optional — the other party will see this)"} value={declineReason} maxLength={2000}
                                        onChange={e => setDeclineReason(e.target.value)} style={{ width: "100%" }} />
                                    <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 14 }}>
                                        <button type="button" disabled={declineBusy} onClick={() => { setDeclineOpen(false); setDeclineReason(""); }} style={neutral}>Keep reviewing</button>
                                        <button type="button" disabled={declineBusy} onClick={doDecline}
                                            style={{ ...chipBtn, background: t.danger, color: "#fff" }}>{declineBusy ? "Sending…" : changeMode ? "Send changes & close" : "Confirm decline"}</button>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Done. */}
                        {doneInfo && (
                            <div style={overlay}>
                                <div data-sign-done style={{ ...dialog, width: "min(520px, 100%)", display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center", padding: 30 }}>
                                    <span aria-hidden="true" style={{ width: 64, height: 64, borderRadius: "50%", display: "grid", placeItems: "center", background: "linear-gradient(135deg,#3EE0A1,#2EC4D6)", color: "#04212A" }}>
                                        <LIcon name="check" size={30} stroke={2.4} />
                                    </span>
                                    <div style={{ fontFamily: "Literata, Georgia, serif", fontSize: 24, fontWeight: 600, color: t.text }}>
                                        {doneInfo.executed ? "You’re all set" : "Signed"}
                                    </div>
                                    <div style={{ fontSize: 14.5, color: t.textMuted }}>
                                        {doneInfo.executed
                                            ? `Everyone has signed. The agreement is final and ${names(others) || "the other party"} has been told.`
                                            : `Your signature is recorded. Waiting for ${names(waitingFor) || "the other signatures"}.`}
                                    </div>
                                    <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
                                        {doneInfo.executed && <button type="button" disabled={downloading} onClick={doDownload} style={mint}><LIcon name="download" size={15} stroke={2} /> Download signed copy</button>}
                                        <button type="button" onClick={closeView} style={neutral}>Back to agreements</button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
                );
            })()}
        </div>
    );
};

// ── SIDEBAR NAV ICONS ────────────────────────
const AgmtIc = ({ name, s = 18, c = "currentColor" }) => {
    const icons = {
        dashboard: <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>,
        templates: <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" /><polyline points="14,2 14,8 20,8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="13" y2="17" /></svg>,
        create: <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4z" /></svg>,
        all: <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z" /></svg>,
    };
    return icons[name] || null;
};

/* THE DIY CONTRACT BUILDER IS PARKED. Mirrors the backend's
   `agreements_diy_builder_enabled`, which is the real enforcement -- this only
   decides whether to show a door that the server would slam.

   The templates now carry Pakistani sample wording (2026-12-07; not reviewed
   by a lawyer, and the gallery says so). The server still refuses any body
   carrying the old withdrawal notice, at create AND at sign.

   WHAT STAYS VISIBLE, ALWAYS: Dashboard and All Agreements. Engagement letters
   from a lawyer the client hired live in this same list, and an agreement
   somebody is already a party to must never become unreachable because a
   different feature was parked. */
/* The switch is the SERVER's (agreements_diy_builder_enabled), read at run
   time with useAgreementBuilderOn() in each screen -- there is no frontend
   copy that could disagree with it (2026-11-25). */

/* Page navigation lives in the client sidebar, under "Agreements"
   (2026-10-11), the way Documents' sections do: lib/agreementsNav.js. The
   module's own inner sidebar and its collapse bar were removed with it. */

// ── ModAgreements ─────────────────────────────
/* The matter a new agreement is for (board 2): the case, and its lawyer's name
 * from the hire request. Only a matter WITH a lawyer can be used -- the server
 * refuses a linked agreement without its lawyer as a signer. */
export async function loadAgreementMatter(caseId) {
    const c = await getCase(caseId);
    const row = c?.data;
    if (c?.error || !row) return { state: "error", message: c?.error?.message || "This case could not be opened." };
    const lawyerId = row.lawyer_id || null;
    if (!lawyerId) return { state: "no_lawyer", title: row.title || "This case" };
    const e = await listEngagements({ caseId });
    const hired = (Array.isArray(e?.data) ? e.data : []).find(x => x && x.lawyer_id === lawyerId && x.lawyer_name);
    return { state: "ready", matter: { caseId: String(row._id || row.id || caseId), title: row.title || "This case",
        caseNumber: row.case_number || null, lawyerId, lawyerName: hired?.lawyer_name || "Your lawyer" } };
}

function ModAgreements() {
    const t = useTheme();
    const searchParams = useSearchParams();
    const agreementParam = searchParams?.get("agreement") || null;
    // The server's builder switch: null while asking, then true/false.
    const builderOn = useAgreementBuilderOn();
    const DIY_BUILDER_ENABLED = builderOn === true;
    const builderRef = useRef(builderOn);
    builderRef.current = builderOn;
    // Started from a matter: /agreements?case=… opens the builder FOR it.
    const caseParam = builderOn === false ? null : (searchParams?.get("case") || null);
    const router = useClientRouter();
    const [matterState, setMatterState] = useState(caseParam ? { state: "loading" } : null);
    useEffect(() => {
        if (!caseParam) { setMatterState(null); return undefined; }
        let live = true;
        setMatterState({ state: "loading" });
        loadAgreementMatter(caseParam).then(r => { if (live) setMatterState(r); })
            .catch(() => { if (live) setMatterState({ state: "error", message: "This case could not be opened." }); });
        return () => { live = false; };
    }, [caseParam]);
    const backToMatter = () => router.push(matterHref(caseParam, { tab: "documents" }));
    const [page, setPage] = useState(() => {
        if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("agreement")) return "all";
        // The builder pages are allowed here; once the server answers "off",
        // the effect below moves off them (it cannot be known synchronously).
        if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("case")) return "create";
        const p = takePendingAgreementsView();
        return p || "dashboard";
    });
    useEffect(() => {
        if (builderOn === false && (page === "create" || page === "templates")) setPage("dashboard");
    }, [builderOn, page]);
    const pageRef = useRef(page);
    pageRef.current = page;
    // A notification link while the module is already open (2026-12-09): the
    // page was chosen once at mount, so a new ?agreement= opened nothing.
    useEffect(() => {
        if (!agreementParam || pageRef.current === "all") return;
        if (pageRef.current === "create" && !leaveBuilderOk()) return;
        builderUnsaved.current = false;
        setAllFilter("All");
        setPage("all");
    }, [agreementParam]);
    const [selectedTemplate, setSelectedTemplate] = useState(null);
    // A revision / amendment prefill (2026-12-08), handed to the builder.
    const [followup, setFollowup] = useState(null);

    /* Parked pages are unreachable by ROUTE, not merely unlinked. Removing the
       sidebar entries alone would leave `create` reachable from the dashboard's
       own call-to-action and from any stale state, landing the user in a wizard
       whose last click the server refuses. */
    const [allFilter, setAllFilter] = useState("All");   // the list's opening filter
    const [focusId, setFocusId] = useState(null);
    const navigate = (p, opts) => {
        if (pageRef.current === "create" && p !== "create" && !leaveBuilderOk()) return;
        builderUnsaved.current = false;
        setFocusId(opts?.focus || null);
        setAllFilter(opts?.filter || "All");
        if (p !== "create") setFollowup(null);
        // A ref, not the render's value: the sidebar listener below is set once.
        setPage(builderRef.current === false && (p === "create" || p === "templates")
            ? "all" : p);
    };

    // The sidebar asks for a page; the module says which page it is on.
    useEffect(() => {
        const on = e => { if (e?.detail?.view) { takePendingAgreementsView(); navigate(e.detail.view); } };
        window.addEventListener(AGREEMENTS_VIEW_EVENT, on);
        return () => window.removeEventListener(AGREEMENTS_VIEW_EVENT, on);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => { announceAgreementsView(page); }, [page]);

    return (
        <div data-ag-font="" style={{
            display: "flex", height: "100%", background: t.bg, fontFamily: CLIENT_BODY_FONT,
            color: t.text, overflow: "hidden",
        }}>
            {/* The Overview's typefaces, for the whole module (2026-11-25). */}
            <style>{AG_FONT_CSS}</style>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
                {/* Page content */}
                <div style={{ flex: 1, overflowY: "auto", padding: 24 }}>
                    {page === "dashboard" && <PageDashboard onNavigate={navigate} />}
                    {builderOn === null && (page === "create" || page === "templates") && (
                        <div role="status" data-agreement-builder-checking style={{ fontSize: 14, color: t.textMuted }}>Checking the agreement builder…</div>
                    )}
                    {DIY_BUILDER_ENABLED && page === "templates" && (
                        <PageTemplates onNavigate={navigate} onSelectTemplate={t => setSelectedTemplate(t)} />
                    )}
                    {DIY_BUILDER_ENABLED && page === "create" && caseParam && matterState?.state !== "ready" && (
                        <div role={matterState?.state === "loading" ? "status" : "alert"} data-agreement-matter-state={matterState?.state || "loading"} style={{
                            maxWidth: 640, borderRadius: 16, background: t.card, border: `1px solid ${t.border}`, padding: "18px 20px",
                            display: "flex", flexDirection: "column", gap: 10, color: t.text, fontSize: 14,
                        }}>
                            {matterState?.state === "no_lawyer" ? (<>
                                <b>{matterState.title} has no lawyer yet</b>
                                <span style={{ color: t.textMuted }}>Agreements on a case need a lawyer on it. You can still write a standalone agreement.</span>
                            </>) : matterState?.state === "error" ? (<>
                                <b>Couldn&rsquo;t open this case</b>
                                <span style={{ color: t.textMuted }}>{matterState.message}</span>
                            </>) : <span style={{ color: t.textMuted }}>Opening the agreement for this matter…</span>}
                            {matterState?.state !== "loading" && (
                                <div style={{ display: "flex", gap: 10 }}>
                                    <button type="button" onClick={backToMatter} style={{ height: 36, padding: "0 16px", borderRadius: 999, border: `1px solid ${t.border}`, background: t.inputBg, color: t.text, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Back to the matter</button>
                                </div>
                            )}
                        </div>
                    )}
                    {DIY_BUILDER_ENABLED && page === "create" && (!caseParam || matterState?.state === "ready") && (
                        <PageCreate key={followup ? `fu-${followup.source_id}-${followup.mode}` : (matterState?.matter?.caseId || "standalone")}
                            template={followup ? null : selectedTemplate} followup={followup}
                            onNavigate={navigate} onDone={() => navigate("all")}
                            matter={caseParam ? matterState.matter : null} onBackToMatter={backToMatter} />
                    )}
                    {page === "all" && <PageAllAgreements key={allFilter} onNavigate={navigate} initialFilter={allFilter} focusAgreementId={focusId || agreementParam}
                        onFocusClear={() => {
                            // Opened from a link once (2026-12-09): it kept reopening
                            // on every visit to the list, and after Revise & resend.
                            setFocusId(null);
                            if (typeof window !== "undefined") {
                                const u = new URL(window.location.href);
                                if (u.searchParams.has("agreement")) {
                                    u.searchParams.delete("agreement");
                                    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
                                }
                            }
                        }}
                        onFollowup={(pre) => { setFollowup(pre); setPage("create"); }} />}
                </div>
            </div>
        </div>
    );
}

export default ModAgreements;
