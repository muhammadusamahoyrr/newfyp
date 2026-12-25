'use client';
/* Clients (2026-10-19, APPOINTMENT_FLOW_PLAN.md, Marhala 4; Batch C 2026-10-20).
 *
 * An INDEX, not a record of its own: everything comes from the server
 * (/lawyer-clients), which groups the SAME predicates the Dashboard and the
 * Appointments tabs count with (lawyer_actions). Nothing is guessed here.
 *
 * Each card shows the relationship (`stage`) and, apart from it, the ONE next
 * step (`next_action`, with its exact target) as its main button:
 *   Send terms > Record outcome > Answer request > View next appointment > Open case
 * Every other piece of waiting work stays visible as a chip (and opens it).
 * Terms already sent read "Waiting for client" -- the client owes that answer.
 * Message opens an engaged client's case on Messages, a prospective client's
 * appointment chat.
 *
 * "Suggest a meeting" only PROPOSES times on the client's case; the client
 * chooses, and only then is anything booked. A prospective client has no
 * case, so they have no such button: their meeting is the request itself. */
import { useState, useEffect, useCallback, useRef } from "react";
import { useTheme } from "./theme.js";
import { useCase } from "./theme.js";
import { Icon, I } from "./icons.jsx";
import { DRAFTING_TOKENS_CSS, draftingMode } from "./draftingTheme.js";
import { avatarBg } from "./utils.js";
import { listMyClients, listEngagements } from "@/lib/api.js";
import { formatPkt } from "@/lib/bookingTime.js";
import { ColumnsChecklist } from "./ColumnsChecklist.jsx";
import { ProposeMeetingModal, useEngagementActions, NewCaseModal } from "./CasesPage.jsx";

const STAGES = ["Engaged", "Hire request", "Consultation scheduled", "Appointment requested", "Closed", "Consultation completed"];
// Each stage's colour, from the drafting/Cases tokens (2026-10-20).
const STAGE_TONE = {
    "Engaged": "var(--brand-text)",
    "Hire request": "var(--gold)",
    "Consultation scheduled": "var(--teal-ink)",
    "Appointment requested": "var(--gold)",
    "Closed": "var(--muted)",
    "Consultation completed": "var(--c-petition, var(--teal-ink))",
};

/* The Cases page's look (CASES_HOME_CSS), for this page: the same tokens,
 * serif title, segmented filter, search box, cards and buttons. Scoped by
 * [data-clients-home] so it reaches nothing else. */
const CLIENTS_CSS = `[data-clients-home]{color:var(--ink);font:15px/1.5 "Hanken Grotesk",system-ui,sans-serif;-webkit-font-smoothing:antialiased;background:radial-gradient(900px 360px at 25% -80px,var(--glow),transparent 70%) no-repeat,var(--bg)}
[data-clients-home] *{box-sizing:border-box}
[data-clients-home] :focus-visible{outline:2px solid var(--focus);outline-offset:2px}
[data-clients-home] .cl-wrap{max-width:1320px;margin:0 auto;padding:22px clamp(16px,3vw,36px) 56px;display:grid;gap:18px}
[data-clients-home] .cl-crumbs{font-size:13px;color:var(--muted)}
[data-clients-home] .cl-crumbs b{color:var(--ink);font-weight:600}
[data-clients-home] .cl-head{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;flex-wrap:wrap}
[data-clients-home] .cl-head h1{margin:2px 0 0;font:600 30px/1.1 "Literata",Georgia,serif;letter-spacing:-.01em}
[data-clients-home] .cl-sum{margin-top:6px;font-size:13.5px;color:var(--muted)}
[data-clients-home] .cl-sum b{color:var(--ink);font-weight:700}
[data-clients-home] .cl-sum .warn,[data-clients-home] .cl-sum .warn b{color:var(--gold)}
[data-clients-home] .cl-search{display:flex;align-items:center;gap:8px;width:300px;height:38px;padding:0 12px;border-radius:10px;background:var(--surface);border:1px solid var(--line)}
[data-clients-home] .cl-search:focus-within{border-color:var(--focus);box-shadow:0 0 0 3px var(--brand-soft)}
[data-clients-home] .cl-search svg{color:var(--faint);flex:none}
[data-clients-home] .cl-search input{flex:1;min-width:0;border:0;outline:none;background:transparent;color:var(--ink);font:inherit;font-size:14.5px}
[data-clients-home] .cl-search input::placeholder{color:var(--faint)}
[data-clients-home] .cl-tabs{display:flex;flex-wrap:wrap;gap:2px;padding:3px;border-radius:999px;background:var(--surface);border:1px solid var(--line);width:fit-content;max-width:100%}
[data-clients-home] .cl-tab{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 13px;border-radius:999px;border:0;background:transparent;color:var(--muted);font:inherit;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}
[data-clients-home] .cl-tab:hover{color:var(--hover-ink)}
[data-clients-home] .cl-tab[aria-pressed="true"]{background:var(--brand-solid,linear-gradient(135deg,#3EE0A1,#2EC4D6));color:var(--on-brand,#04212A)}
[data-clients-home] .cl-tab .n{font-size:13px;font-weight:700;opacity:.85}
[data-clients-home] .cl-av{width:36px;height:36px;border-radius:50%;flex:none;display:inline-flex;align-items:center;justify-content:center;font-size:12.5px;font-weight:800;color:#e9fffb;box-shadow:inset 0 0 0 1px var(--line-strong)}
[data-clients-home] .cl-av.sm{width:30px;height:30px;font-size:11px}
[data-clients-home] .cl-name{display:block;font-size:14.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-clients-home] .cl-muted{font-size:13px;color:var(--muted);min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-clients-home] .cl-tags{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
[data-clients-home] .cl-stage{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:700;color:var(--c);background:color-mix(in srgb,var(--c) 14%,transparent);white-space:nowrap}
[data-clients-home] .cl-wait{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:700;color:var(--muted);background:var(--chip-n);white-space:nowrap}
[data-clients-home] .cl-b{display:inline-flex;align-items:center;justify-content:center;height:34px;padding:0 15px;border-radius:999px;border:1px solid transparent;font:inherit;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}
[data-clients-home] .cl-b.gold{background:var(--gold);color:#241a05}
[data-clients-home] .cl-b.gold:hover{filter:brightness(1.06)}
[data-clients-home][data-mode="light"] .cl-b.gold{color:#fff}
[data-clients-home] .cl-b.teal{background:color-mix(in srgb,var(--teal-ink) 16%,transparent);border-color:color-mix(in srgb,var(--teal-ink) 38%,transparent);color:var(--teal-ink)}
[data-clients-home] .cl-b.teal:hover{background:color-mix(in srgb,var(--teal-ink) 24%,transparent)}
[data-clients-home] .cl-b.fill{background:var(--chip-n);border-color:var(--line);color:var(--ink)}
[data-clients-home] .cl-b.fill:hover{border-color:var(--hover-line);color:var(--hover-ink)}
[data-clients-home] .cl-acts{display:flex;gap:8px;justify-content:flex-end;align-items:center}
[data-clients-home] .cl-attn{border-radius:16px;border:1px solid color-mix(in srgb,var(--gold) 32%,transparent);background:linear-gradient(color-mix(in srgb,var(--gold) 6%,transparent),color-mix(in srgb,var(--gold) 6%,transparent)),var(--surface);box-shadow:var(--shadow-rest);padding:4px 0}
[data-clients-home] .cl-attn-h{display:flex;align-items:center;gap:8px;padding:9px 18px;font-size:14px}
[data-clients-home] .cl-attn-h .dot{width:8px;height:8px;border-radius:50%;background:var(--gold)}
[data-clients-home] .cl-attn-h .n{font-size:12px;font-weight:800;padding:1px 8px;border-radius:999px;background:color-mix(in srgb,var(--gold) 18%,transparent);color:var(--gold)}
[data-clients-home] .cl-arow{display:grid;grid-template-columns:36px minmax(0,1fr) auto;gap:12px;align-items:center;padding:10px 18px;border-top:1px solid color-mix(in srgb,var(--gold) 14%,transparent)}
[data-clients-home] .cl-who{min-width:0;display:flex;flex-direction:column;gap:2px}
[data-clients-home] .cl-who small{font-size:13px;color:var(--muted)}
[data-clients-home] .cl-table{border-radius:16px;border:1px solid var(--line);background:var(--surface);box-shadow:var(--shadow-rest)}
[data-clients-home] .cl-trow:last-child{border-radius:0 0 15px 15px}
[data-clients-home] .cl-cols{display:grid;gap:14px;padding:10px 18px;border-bottom:1px solid var(--line);font-size:12px;font-weight:700;color:var(--muted)}
[data-clients-home] .cl-trow{display:grid;gap:14px;align-items:center;padding:11px 18px;border-bottom:1px solid var(--line)}
[data-clients-home] .cl-trow:last-child{border-bottom:0}
[data-clients-home] .cl-trow:hover{background:var(--hover-tint)}
[data-clients-home] .cl-cell-client{display:flex;align-items:center;gap:11px;min-width:0}
[data-clients-home] .cl-cell-client small{display:block;font-size:12.5px;color:var(--muted)}
[data-clients-home] .cl-arow[data-focused],[data-clients-home] .cl-trow[data-focused]{box-shadow:inset 3px 0 0 var(--brand-text);background:var(--hover-tint)}
[data-clients-home] .cl-cases{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
[data-clients-home] .cl-case{max-width:100%;text-align:left;background:none;border:0;padding:0;color:var(--teal-ink);font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-clients-home] .cl-case:hover{color:var(--hover-ink);text-decoration:underline;text-underline-offset:3px}
[data-clients-home] .cl-more{font-size:12.5px;color:var(--muted)}
[data-clients-home] .cl-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}
[data-clients-home] .cl-chip{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:999px;border:0;background:var(--chip-n);color:var(--ink);font:inherit;font-size:12px;font-weight:700;cursor:pointer}
[data-clients-home] .cl-chip::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--c,var(--brand-text))}
[data-clients-home] .cl-chip:hover{color:var(--hover-ink)}
[data-clients-home] .cl-trow .cl-b{height:30px;padding:0 14px;font-size:12.5px}
[data-clients-home] .cl-menu{position:relative}
[data-clients-home] .cl-menu summary{list-style:none;width:30px;height:30px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;background:var(--chip-n);border:1px solid var(--line);color:var(--ink);font-weight:800;cursor:pointer}
[data-clients-home] .cl-menu summary::-webkit-details-marker{display:none}
[data-clients-home] .cl-menu[open] summary{border-color:var(--hover-line)}
[data-clients-home] .cl-menu-list{position:absolute;right:0;top:36px;z-index:5;min-width:180px;padding:5px;border-radius:12px;background:var(--surface);border:1px solid var(--line-strong);box-shadow:0 12px 32px rgba(0,0,0,.28);display:grid;gap:2px}
[data-clients-home] .cl-menu-list button{height:34px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:var(--ink);font:inherit;font-size:13px;font-weight:600;text-align:left;cursor:pointer}
[data-clients-home] .cl-menu-list button:hover{background:var(--hover-tint);color:var(--hover-ink)}
[data-clients-home] .cl-note{padding:40px 18px;border-radius:18px;border:1px solid var(--line);background:var(--surface);text-align:center;font-size:14px;color:var(--muted)}
[data-clients-home] .cl-sent{font-size:13.5px;color:var(--brand-text);font-weight:600}
[data-clients-home] .cl-find{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:14px 16px;border-radius:18px;border:1px solid var(--line);background:var(--surface)}
[data-clients-home] .cl-find .cl-search{flex:1;min-width:260px;width:auto;height:40px;background:var(--surface-2);border-color:transparent}
[data-clients-home] .cl-find .cl-tabs{padding:0;background:transparent;border:0;gap:8px}
[data-clients-home] .cl-find .cl-tab{height:34px;padding:0 12px 0 14px;border:1px solid var(--line-strong);background:var(--chip-n);color:var(--ink)}
[data-clients-home] .cl-find .cl-tab[aria-pressed="true"]{background:var(--brand-solid);color:var(--on-brand);border-color:transparent}
[data-clients-home] .cl-find .cl-tab .n{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--chip-n);font:600 11px "JetBrains Mono",monospace;display:inline-flex;align-items:center;justify-content:center;opacity:1}
[data-clients-home] .cl-find .cl-tab .n.hot{background:var(--gold);color:#241a05}
[data-clients-home][data-mode="light"] .cl-find .cl-tab .n.hot{color:#fff}
[data-clients-home] .cl-find .cl-tab[aria-pressed="true"] .n{background:rgba(4,33,42,.18);color:inherit}
[data-clients-home] .cl-table{overflow:hidden}
[data-clients-home] .cl-cols{background:var(--surface-2);border-radius:15px 15px 0 0;font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--faint);padding:11px 18px}
[data-clients-home] .cl-trow{cursor:pointer;box-shadow:inset 3px 0 0 var(--edge,transparent);padding:12px 18px}
[data-clients-home] .cl-trow.on{background:var(--hover-tint)}
[data-clients-home] .cl-step{font-size:13px;color:var(--muted);line-height:1.35}
[data-clients-home] .cl-step.mine{color:var(--ink);font-weight:700}
[data-clients-home] .cl-acts{justify-content:flex-start}
[data-clients-home] .cl-b.mint{background:var(--brand-solid);color:var(--on-brand)}
[data-clients-home] .cl-b.teal{background:var(--teal);border-color:transparent;color:var(--on-teal)}
[data-clients-home] .cl-b.teal:hover{background:var(--teal-hover)}
[data-clients-home] .cl-av.lg{width:48px;height:48px;font-size:16px}
[data-clients-home] .cl-quick{position:fixed;top:0;right:0;bottom:0;z-index:60;width:min(420px,92vw);overflow:auto;padding:22px;display:flex;flex-direction:column;gap:16px;background:var(--surface);border-left:1px solid var(--line-strong);box-shadow:-20px 0 40px rgba(0,0,0,.3)}
[data-clients-home] .cl-q-head{display:flex;gap:12px;align-items:center}
[data-clients-home] .cl-q-head h2{margin:0;font:600 22px/1.2 "Literata",Georgia,serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-clients-home] .cl-q-head small{font-size:13px;color:var(--faint)}
[data-clients-home] .cl-x{width:34px;height:34px;border-radius:9px;border:0;background:var(--chip-n);color:var(--ink);display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
[data-clients-home] .cl-x:hover{background:var(--hover-tint)}
[data-clients-home] .cl-q-acts{display:flex;gap:8px;flex-wrap:wrap}
[data-clients-home] .cl-q-acts .cl-b{gap:6px}
[data-clients-home] .cl-q-label{display:block;margin-bottom:6px;font-size:11.5px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:var(--faint)}
[data-clients-home] .cl-q-next{display:flex;gap:14px;align-items:center;padding:14px 16px;border-radius:14px;background:var(--surface-2);border:1px solid var(--line)}
[data-clients-home] .cl-q-next.mine{background:color-mix(in srgb,var(--gold) 12%,var(--surface));border-color:color-mix(in srgb,var(--gold) 40%,transparent)}
[data-clients-home] .cl-q-next b{display:block;font-size:14px}
[data-clients-home] .cl-q-kv{display:grid;grid-template-columns:120px 1fr;gap:10px 12px;margin:0;font-size:13.5px}
[data-clients-home] .cl-q-kv dt{color:var(--faint)}
[data-clients-home] .cl-q-kv dd{margin:0}
[data-clients-home] .cl-q-case{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;margin-bottom:8px;border-radius:12px;background:var(--surface-2);border:1px solid var(--line)}
[data-clients-home] .cl-q-case.muted{color:var(--muted);font-size:13.5px}
[data-clients-home] .cl-q-case .cl-b{height:30px;padding:0 13px;font-size:12.5px}
[data-clients-home] .cl-head{align-items:flex-end}
[data-clients-home] .cl-add{height:40px;padding:0 18px;border-radius:999px;border:0;background:var(--brand-solid);color:var(--on-brand);font:inherit;font-size:14px;font-weight:800;display:inline-flex;align-items:center;gap:8px;cursor:pointer;box-shadow:var(--shadow-rest)}
[data-clients-home] .cl-add:hover{background:var(--brand-solid-hover)}
[data-clients-home] .cl-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
[data-clients-home] .cl-tile{display:flex;align-items:center;gap:14px;padding:16px 18px;border-radius:18px;border:1px solid color-mix(in srgb,var(--c) 38%,transparent);background:var(--surface);box-shadow:var(--shadow-rest);color:var(--ink);font:inherit;text-align:left;cursor:pointer;transition:transform .15s,border-color .15s}
[data-clients-home] .cl-tile:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--c) 70%,transparent)}
[data-clients-home] .cl-tile[aria-pressed="true"]{border-color:var(--c);background:color-mix(in srgb,var(--c) 10%,var(--surface))}
[data-clients-home] .cl-tile-ic{width:42px;height:42px;border-radius:12px;flex:none;display:inline-flex;align-items:center;justify-content:center;color:var(--c);background:color-mix(in srgb,var(--c) 16%,transparent)}
[data-clients-home] .cl-tile-txt{display:flex;flex-direction:column;min-width:0}
[data-clients-home] .cl-tile-txt b{font:700 26px/1.1 "Literata",Georgia,serif}
[data-clients-home] .cl-tile-txt span{font-size:13.5px;font-weight:700;margin-top:2px}
[data-clients-home] .cl-tile-txt small{font-size:12px;color:var(--faint)}
[data-clients-home] .cl-find{display:flex;flex-direction:column;align-items:stretch;flex-wrap:nowrap;gap:0;padding:16px 18px 14px}
[data-clients-home] .cl-find-row{display:grid;grid-template-columns:minmax(240px,1fr) auto auto;gap:12px;align-items:end}
[data-clients-home] .cl-field{display:flex;flex-direction:column;gap:6px;min-width:0}
[data-clients-home] .cl-flabel{font-size:12.5px;font-weight:700;color:var(--muted)}
[data-clients-home] .cl-find .cl-search{flex:none;width:100%;min-width:0;height:40px}
[data-clients-home] .cl-kbd{font:600 11px "JetBrains Mono",monospace;padding:2px 6px;border-radius:6px;border:1px solid var(--line-strong);color:var(--faint)}
[data-clients-home] .cl-clear{width:24px;height:24px;border-radius:6px;border:0;background:var(--chip-n);color:var(--ink);cursor:pointer;font-size:15px;line-height:1}
[data-clients-home] .cl-fieldbtn{height:40px;display:inline-flex;align-items:center;gap:8px;padding:0 12px;border-radius:10px;border:1px solid transparent;background:var(--surface-2);color:var(--ink);font:inherit;font-size:13.5px;font-weight:700;cursor:pointer;white-space:nowrap}
[data-clients-home] .cl-fieldbtn.sm{height:34px;font-size:13px}
[data-clients-home] .cl-fieldbtn:hover,[data-clients-home] .cl-fieldbtn[aria-expanded="true"]{border-color:var(--hover-line)}
[data-clients-home] .cl-find-show{display:flex;align-items:center;gap:10px;margin-top:6px}
[data-clients-home] .cl-pop{position:absolute;right:0;z-index:30;padding:8px;border-radius:14px;border:1px solid var(--line-strong);background:var(--surface);box-shadow:0 14px 40px rgba(0,0,0,.35)}
[data-clients-home] .cl-pop-item{display:flex;align-items:center;justify-content:space-between;width:100%;height:38px;padding:0 12px;border-radius:9px;border:0;background:transparent;color:var(--muted);font:inherit;font-size:13.5px;font-weight:700;cursor:pointer}
[data-clients-home] .cl-pop-item[aria-checked="true"]{background:var(--hover-tint);color:var(--ink)}
[data-clients-home] .cl-pop-item svg{color:var(--teal-ink)}
[data-clients-home] .cl-pop-check{display:flex;align-items:center;gap:10px;height:30px;padding:0 8px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer}
[data-clients-home] .cl-pop-check.cl-locked{color:var(--faint);cursor:default}
[data-clients-home] .cl-pop-check input{accent-color:#3CCFE0;width:16px;height:16px}
[data-clients-home] .cl-pop-n{margin-left:auto;font:600 11px "JetBrains Mono",monospace;color:var(--faint)}
[data-clients-home] .cl-pop-foot{display:flex;gap:6px;padding:8px 4px 2px;border-top:1px solid var(--line);margin-top:4px}
[data-clients-home] .cl-pop-foot .cl-b{flex:1;height:32px}`;
const OPEN_APPT_KEY = "attorney:lawyer-open-appointment";
const FOCUS_KEY = "attorney:lawyer-focus-client";
// The primary step's words, and the chips for the rest of the waiting work.
const ACTION_LABEL = {
    send_terms: "Send terms", record_outcome: "Record outcome", answer_request: "Answer appointment request",
    view_appointment: "View next appointment", open_case: "Open case",
};
const CHIPS = [
    ["send_terms", "hire_requests", "hire request"],
    ["record_outcome", "outcomes", "outcome to record"],
    ["answer_request", "appointment_requests", "appointment request"],
];
const CLOSED_CASE = new Set(["closed", "dismissed"]);
// "Prospective" = not hired yet: asked to hire or meet, or met.
const PROSPECTIVE = ["Hire request", "Appointment requested", "Consultation scheduled", "Consultation completed"];
// Columns the lawyer can hide (Client always shows), remembered per browser.
const CL_COLS_KEY = "aai-lawyer-clients-cols";
const CL_OPTIONAL_COLS = [["stage", "Stage"], ["cases", "Cases"], ["step", "Next step"], ["action", "Next action"]];
const CL_COL_WIDTH = { stage: "minmax(150px,.9fr)", cases: "minmax(150px,1.1fr)", step: "minmax(180px,1.3fr)", action: "190px" };
function readClientCols() {
    try {
        const saved = JSON.parse(localStorage.getItem(CL_COLS_KEY) || "null");
        if (saved && typeof saved === "object") return Object.fromEntries(CL_OPTIONAL_COLS.map(([k]) => [k, saved[k] !== false]));
    } catch { /* storage off or bad JSON */ }
    return Object.fromEntries(CL_OPTIONAL_COLS.map(([k]) => [k, true]));
}
const CL_SORTS = [["needs", "Needs you first"], ["recent", "Last activity"], ["name", "Name A–Z"]];
const SORT_ICON = "M4 7h16M7 12h10M10 17h4";
const FILTER_ICON = "M3 5h18l-7 8v6l-4 2v-8z";
const COLS_ICON = "M4 5h16v14H4zM10 5v14M15 5v14";

/** A labelled field's button with its menu; closes on outside click or Escape. */
function FieldMenu({ label, icon, children, width = 220, up = false, small = false, ...rest }) {
    const [open, setOpen] = useState(false);
    const box = useRef(null);
    useEffect(() => {
        if (!open) return undefined;
        const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
        const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
        document.addEventListener("mousedown", away);
        document.addEventListener("keydown", esc);
        return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
    }, [open]);
    return (
        <div ref={box} style={{ position: "relative" }}>
            <button type="button" className={`cl-fieldbtn${small ? " sm" : ""}`} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(o => !o)} {...rest}>
                <Icon d={icon} size={small ? 14 : 15} />{label}<Icon d={I.chevronDown} size={13} />
            </button>
            {open && (
                <div role="menu" aria-label={typeof label === "string" ? label : undefined} className="cl-pop" style={{ width, ...(up ? { bottom: "calc(100% + 6px)" } : { top: "calc(100% + 6px)" }) }}>
                    {typeof children === "function" ? children(() => setOpen(false)) : children}
                </div>
            )}
        </div>
    );
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function ClientsPage() {
    const { t } = useTheme();
    const { setPage: goPage, setOpenCaseId, moduleOn } = useCase();
    // Never open a module the admin turned off (2026-12-08); the buttons below
    // carry data-module-link, so they also look disabled (ModuleLinkGuard).
    const setPage = (pg) => { if (moduleOn?.[pg] === false) return; goPage(pg); };
    const [search, setSearch] = useState("");
    const [stage, setStage] = useState("All");
    const [state, setState] = useState({ status: "loading", items: [], totals: {} });
    const [propose, setPropose] = useState(null);       // { client, caseId }
    const [sent, setSent] = useState(null);
    // Design A (2026-12-04): the client whose quick view is open (client_id).
    const [quickId, setQuickId] = useState(null);
    // "Add client" (2026-12-04): a walk-in client, opened with their first case.
    const [addOpen, setAddOpen] = useState(false);
    // The find card (2026-12-04): sort, stage filter, columns, Ctrl K.
    const [sortBy, setSortBy] = useState("needs");
    const [stages, setStages] = useState(() => new Set());
    const [cols, setColsState] = useState(readClientCols);
    const setCols = (next) => {
        setColsState(next);
        try { localStorage.setItem(CL_COLS_KEY, JSON.stringify(next)); } catch { /* storage off */ }
    };
    const searchRef = useRef(null);
    useEffect(() => {
        const key = (e) => {
            if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) { e.preventDefault(); searchRef.current?.focus(); }
        };
        document.addEventListener("keydown", key);
        return () => document.removeEventListener("keydown", key);
    }, []);

    const load = useCallback(() => {
        setState(s => ({ ...s, status: "loading" }));
        listMyClients().then(({ data, error }) => {
            if (error || !data) { setState({ status: "error", items: [], totals: {} }); return; }
            setState({ status: "ready", items: data.items || [], totals: data.totals || {} });
        }).catch(() => setState({ status: "error", items: [], totals: {} }));
    }, []);
    useEffect(() => { load(); }, [load]);

    // Send terms opens the terms dialog HERE (2026-10-20), the same one Cases
    // uses; it used to take the lawyer away to Cases. After sending, this
    // page re-reads so the card shows "Waiting for client".
    const eng = useEngagementActions(() => load(), (msg) => setSent(String(msg).replace(/^\W+\s*/u, "")));
    const [termsLoading, setTermsLoading] = useState(false);
    const openTermsHere = async (id) => {
        if (!id || termsLoading) return;
        setTermsLoading(true);
        const { data, error } = await listEngagements({ status: "requested" });
        setTermsLoading(false);
        const e = !error && Array.isArray(data) ? data.find(x => x.id === id) : null;
        if (e) { eng.openAccept(e); return; }
        // Not open any more (answered elsewhere, withdrawn): say so and re-read.
        setSent("That hire request is no longer waiting for your terms. The list has been refreshed.");
        load();
    };

    // The case workspace finds a case by `case_number || _id`.
    const openCase = (c, tab = null) => {
        try { if (tab) sessionStorage.setItem("attorney:lawyer-case-tab", tab); } catch { /* storage off */ }
        setOpenCaseId(c.case_number || c.id); setPage("cases");
    };
    const openAppointment = (id, thread = false) => {
        try {
            if (id) sessionStorage.setItem(OPEN_APPT_KEY, id);
            if (id && thread) sessionStorage.setItem("attorney:lawyer-open-appointment-thread", id);
        } catch { /* storage off */ }
        setPage("appointments");
    };
    // Which module each deep link opens (send_terms stays on this page).
    const GO_MODULE = { record_outcome: "appointments", answer_request: "appointments",
                        view_appointment: "appointments", open_case: "cases" };
    // The same deep links the Dashboard uses, to the exact item.
    const go = {
        send_terms: (id) => openTermsHere(id),
        record_outcome: (id) => {
            try { if (id) sessionStorage.setItem("attorney:lawyer-record-outcome", id); } catch { /* storage off */ }
            setPage("appointments");
            if (id) window.dispatchEvent(new CustomEvent("attorney:record-outcome", { detail: id }));
        },
        answer_request: (id) => openAppointment(id),
        view_appointment: (id) => openAppointment(id),
        open_case: (id, c) => {
            const k = c.cases.find(x => x.id === id) || { id, case_number: c.targets?.case_number };
            openCase(k);
        },
    };
    const targetFor = (kind, c) => ({
        send_terms: c.targets?.engagement_id, record_outcome: c.targets?.outcome_appointment_id,
        answer_request: c.targets?.pending_appointment_id,
    })[kind];

    // Arriving from a case's "Profile": that client's card, in view and marked.
    const [focusId] = useState(() => {
        try { const v = sessionStorage.getItem(FOCUS_KEY); if (v) sessionStorage.removeItem(FOCUS_KEY); return v || null; } catch { return null; }
    });
    useEffect(() => {
        if (!focusId || state.status !== "ready") return;
        const safe = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(focusId) : String(focusId).replace(/["\\]/g, "\\$&");
        const el = document.querySelector(`[data-client-card="${safe}"]`);
        el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
        if (state.items.some(c => c.client_id === focusId)) setQuickId(focusId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusId, state.status]);
    // Escape closes the quick view.
    useEffect(() => {
        if (!quickId) return undefined;
        const esc = (e) => { if (e.key === "Escape") setQuickId(null); };
        document.addEventListener("keydown", esc);
        return () => document.removeEventListener("keydown", esc);
    }, [quickId]);


    const q = search.trim().toLowerCase();
    const NEEDS = new Set(["send_terms", "record_outcome", "answer_request"]);
    // Views: the pills, plus two the summary blocks open (Waiting, Meetings).
    const inView = (c) => stage === "All" ? true : stage === "Needs you" ? NEEDS.has(c.next_action?.kind)
        : stage === "Prospective" ? PROSPECTIVE.includes(c.stage)
        : stage === "Waiting" ? c.waiting_for_client > 0
        : stage === "Meetings" ? !!c.next_appointment?.at
        : c.stage === stage;
    const inStages = (c) => stages.size === 0 || stages.has(c.stage);
    // Email is matched only where the server sends it (an engaged client):
    // a prospective client's contact details stay hidden, so they can't be
    // found by email either.
    const matches = (c) => !q || c.name.toLowerCase().includes(q)
        || (c.email || "").toLowerCase().includes(q)
        || (c.cases || []).some(k => (k.title || "").toLowerCase().includes(q));
    // Sort: the lawyer's own steps first (then the server's order), the
    // latest activity first, or by name.
    const when = (c) => (c.last_activity ? Date.parse(c.last_activity) : 0) || 0;
    const order = {
        needs: (a, b) => (NEEDS.has(b[0].next_action?.kind) - NEEDS.has(a[0].next_action?.kind)) || a[1] - b[1],
        recent: (a, b) => when(b[0]) - when(a[0]) || a[1] - b[1],
        name: (a, b) => a[0].name.localeCompare(b[0].name) || a[1] - b[1],
    }[sortBy];
    const shown = state.items.filter(c => inView(c) && inStages(c) && matches(c))
        .map((c, i) => [c, i]).sort(order).map(x => x[0]);
    const total = state.items.length;

    // The main button: the server's next step, to its exact target. Then
    // Message (case Messages / appointment chat) and, for an engaged client,
    // Suggest a meeting. A client with nothing to do gets the history view.
    const actionsFor = (c) => {
        const out = [];
        const na = c.next_action;
        if (na && ACTION_LABEL[na.kind]) {
            out.push({ key: "primary", label: ACTION_LABEL[na.kind], icon: na.kind === "open_case" ? I.cases : I.calendar,
                variant: "accent", primary: true, module: GO_MODULE[na.kind], run: () => go[na.kind](na.target_id, c) });
        } else if (c.latest_appointment_id) {
            out.push({ key: "history", label: "View consultation", icon: I.calendar, variant: "secondary", module: "appointments", run: () => openAppointment(c.latest_appointment_id) });
        }
        const m = c.message;
        if (m?.kind === "case") {
            const k = c.cases.find(x => x.id === m.target_id) || { id: m.target_id, case_number: m.case_number };
            out.push({ key: "message", label: "Message", icon: I.chat, variant: "secondary", module: "cases", run: () => openCase(k, "messages") });
        } else if (m?.kind === "appointment") {
            // A held meeting's chat can only be read (2026-12-09).
            out.push({ key: "message", label: m.read_only ? "Read messages" : "Message", icon: I.chat, variant: "secondary", module: "appointments", run: () => openAppointment(m.target_id, true) });
        }
        // A walk-in client has no account: a proposal would reach nobody.
        if (c.stage === "Engaged" && c.targets?.case_id && !c.walk_in) {
            out.push({ key: "suggest", label: "Suggest a meeting", icon: I.calendar, variant: "secondary", run: () => setPropose({ client: c.name, caseId: c.targets.case_id }) });
        }
        return out;
    };

    // The page's one-line summary: how many, and how many need the lawyer.
    const needYou = state.items.filter(c => NEEDS.has(c.next_action?.kind)).length;
    const waiting = state.items.filter(c => c.waiting_for_client > 0).length;
    const REASON = {
        send_terms: "Asked to hire you — your terms haven't been sent",
        record_outcome: "A consultation is over — its outcome isn't recorded",
        answer_request: "Asked for an appointment — accept it or suggest other times",
    };
    const initials = (name) => name.split(" ").filter(Boolean).map(n => n[0]).join("").toUpperCase().slice(0, 2) || "C";
    const avatar = (c, size) => {
        const ini = initials(c.name);
        return <span className={`cl-av${size ? ` ${size}` : ""}`} style={{ background: avatarBg(ini) }} aria-hidden="true">{ini}</span>;
    };
    const stop = (fn) => (e) => { e.stopPropagation(); fn(e); };
    const chipsFor = (c) => {
        const chips = CHIPS.filter(([kind, key]) => (c.pending?.[key] || 0) > 0 && kind !== c.next_action?.kind);
        if (!chips.length) return null;
        return (
            <span className="cl-chips" data-client-chips>
                {chips.map(([kind, key, word]) => (
                    <button key={kind} type="button" className="cl-chip" data-client-chip={kind} data-module-link={GO_MODULE[kind]}
                        style={{ "--c": kind === "answer_request" ? "var(--teal-ink)" : "var(--gold)" }}
                        onClick={stop(() => go[kind](targetFor(kind, c), c))}>
                        {plural(c.pending[key], word)}
                    </button>
                ))}
            </span>
        );
    };
    // Where "open" goes when the next step is not the lawyer's: the next step
    // when that is just a place to go, else the first case, else the latest or
    // pending appointment. Its words say which.
    const openFor = (c) => {
        const na = c.next_action;
        if (na && na.kind === "open_case") return { label: "Open case", tone: "mint", module: "cases", run: () => go.open_case(na.target_id, c) };
        if (na && na.kind === "view_appointment") return { label: "View meeting", tone: "teal", module: "appointments", run: () => go.view_appointment(na.target_id, c) };
        if (c.cases[0]) return { label: "Open case", tone: "mint", module: "cases", run: () => openCase(c.cases[0]) };
        const appt = c.latest_appointment_id || c.targets?.pending_appointment_id;
        return appt ? { label: "View consultation", tone: "teal", module: "appointments", run: () => openAppointment(appt) } : null;
    };
    const nextMeeting = (c) => c.next_appointment?.at ? formatPkt(c.next_appointment.at, { weekday: "short", day: "numeric", month: "short" }) : null;
    const lastSeen = (c) => c.last_activity ? formatPkt(c.last_activity, { day: "numeric", month: "short", year: "numeric" }) : "—";
    // Next step in words: the lawyer's step, else what the client owes, else
    // the next meeting, else where things stand.
    const stepText = (c) => {
        const k = c.next_action?.kind;
        if (NEEDS.has(k)) return REASON[k];
        if (c.waiting_for_client > 0) return "Waiting for the client to answer your terms";
        if (nextMeeting(c)) return `Meeting on ${nextMeeting(c)}`;
        if (c.stage === "Closed") return "Nothing to do — closed";
        if (c.cases.some(k2 => !CLOSED_CASE.has(k2.status))) return "Case in progress";
        return "Nothing waiting";
    };
    // The one button for the row and the quick view: the lawyer's step (gold),
    // else where to go.
    const nextButton = (c, where) => {
        const k = c.next_action?.kind;
        if (NEEDS.has(k)) {
            return <button type="button" className="cl-b gold" data-client-primary={k} data-where={where} data-module-link={GO_MODULE[k]}
                onClick={stop(() => go[k](c.next_action.target_id, c))}>{ACTION_LABEL[k]}</button>;
        }
        const o = openFor(c);
        return o ? <button type="button" className={`cl-b ${o.tone}`} data-client-open data-where={where} data-module-link={o.module} onClick={stop(o.run)}>{o.label}</button> : null;
    };
    const caseLink = (k) => (
        <button type="button" className="cl-case" data-client-case={k.id} data-module-link="cases" onClick={stop(() => openCase(k))} title={k.title}>
            {k.title}{CLOSED_CASE.has(k.status) ? " (closed)" : ""}
        </button>
    );

    const prospective = PROSPECTIVE.reduce((n, s) => n + (state.totals[s] || 0), 0);
    const pills = [["All", total], ["Needs you", needYou], ["Engaged", state.totals.Engaged || 0], ["Prospective", prospective], ["Closed", state.totals.Closed || 0]]
        .filter(([label, n]) => label === "All" || n > 0);
    const COLS = ["minmax(200px,1.3fr)", ...CL_OPTIONAL_COLS.filter(([k]) => cols[k]).map(([k]) => CL_COL_WIDTH[k])].join(" ");
    const meetings = state.items.filter(c => c.next_appointment?.at).length;
    const engaged = state.totals.Engaged || 0;
    // The summary blocks under the title; each opens its view (again: All).
    const tiles = [
        ["Needs you", needYou, "Need you", "Your step is waiting", I.alert, "var(--gold)"],
        ["Waiting", waiting, "Waiting for the client", "Terms sent, no answer yet", I.clock, "var(--teal-ink)"],
        ["Engaged", engaged, "Engaged", "Hired you", I.cases, "var(--brand-text)"],
        ["Meetings", meetings, "Upcoming meetings", "A meeting is booked", I.calendar, "var(--c-contract, var(--teal-ink))"],
    ];
    const quick = quickId ? state.items.find(c => c.client_id === quickId) : null;

    return (
        <div data-clients-home data-drafting-theme data-mode={draftingMode(t)} data-lenis-prevent style={{ height: "100%", overflowY: "auto" }}>
            <style>{`${DRAFTING_TOKENS_CSS}\n${CLIENTS_CSS}`}</style>
            <div className="cl-wrap">
                <div>
                    <nav className="cl-crumbs" aria-label="Breadcrumb">Practice / <b>Clients</b></nav>
                    <div className="cl-head">
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <h1>Clients</h1>
                            <div className="cl-sum">
                                {state.status === "loading" ? <span>Loading…</span> : state.status === "error" ? <span>&nbsp;</span> : (<>
                                    <span><b>{plural(total, "client")}</b> · from your appointments and cases</span>
                                    {" · "}<span className={needYou > 0 ? "warn" : undefined}><b>{needYou}</b> need{needYou === 1 ? "s" : ""} you</span>
                                    {" · "}<span><b>{waiting}</b> waiting for the client</span>
                                </>)}
                            </div>
                        </div>
                        {state.status !== "loading" && (
                            <button type="button" className="cl-add" data-client-add onClick={() => setAddOpen(true)}>
                                <Icon d={I.plus} size={16} />Add client
                            </button>
                        )}
                    </div>
                </div>

                {state.status === "ready" && total > 0 && (
                    <div className="cl-tiles" data-clients-tiles>
                        {tiles.map(([view, n, label, hint, icon, tone]) => (
                            <button key={view} type="button" className="cl-tile" data-client-tile={view} aria-pressed={stage === view} aria-label={`${label}: ${n}. ${hint}`}
                                style={{ "--c": tone }} onClick={() => setStage(stage === view ? "All" : view)}>
                                <span className="cl-tile-ic"><Icon d={icon} size={18} /></span>
                                <span className="cl-tile-txt"><b>{n}</b><span>{label}</span><small>{hint}</small></span>
                            </button>
                        ))}
                    </div>
                )}

                {sent && <div role="status" className="cl-sent">{sent}</div>}

                {state.status === "loading" ? (
                    <div className="cl-note">Loading clients…</div>
                ) : state.status === "error" ? (
                    <div role="alert" data-clients-error className="cl-note">
                        Could not load your clients. This is not the same as having none.
                        <div style={{ marginTop: 12 }}><button type="button" className="cl-b fill" onClick={load}>Try again</button></div>
                    </div>
                ) : total === 0 ? (
                    <div className="cl-note">No clients yet. People who request a consultation or hire you appear here — or use Add client for a walk-in client.</div>
                ) : (<>
                    {/* Find a client: search, then the views. "Needs you" is a
                        view now (those clients also sort first, gold-edged). */}
                    <section className="cl-find" aria-label="Find a client" data-clients-find>
                        <div className="cl-find-row">
                            <div className="cl-field"><span className="cl-flabel">Search</span>
                                <label className="cl-search">
                                    <Icon d={I.search} size={16} />
                                    <input ref={searchRef} value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email or case title" aria-label="Search clients" />
                                    {search
                                        ? <button type="button" className="cl-clear" aria-label="Clear search" onClick={() => { setSearch(""); searchRef.current?.focus(); }}>×</button>
                                        : <span className="cl-kbd" aria-hidden="true">Ctrl K</span>}
                                </label>
                            </div>
                            <div className="cl-field"><span className="cl-flabel">Sort by</span>
                                <FieldMenu label={CL_SORTS.find(x => x[0] === sortBy)[1]} icon={SORT_ICON} width={210} data-clients-sort>
                                    {(close) => CL_SORTS.map(([id, text]) => (
                                        <button key={id} type="button" role="menuitemradio" aria-checked={sortBy === id} className="cl-pop-item"
                                            data-sort={id} onClick={() => { setSortBy(id); close(); }}>
                                            {text}{sortBy === id && <Icon d={I.check} size={14} />}
                                        </button>
                                    ))}
                                </FieldMenu>
                            </div>
                            <div className="cl-field"><span className="cl-flabel">Filter by</span>
                                <FieldMenu label={stages.size ? `Stage · ${stages.size}` : "Stage"} icon={FILTER_ICON} width={250} data-clients-stage>
                                    {() => (<>
                                        {STAGES.map(st => (
                                            <label key={st} className="cl-pop-check">
                                                <input type="checkbox" data-stage-pick={st} checked={stages.has(st)}
                                                    onChange={() => setStages(prev => { const n = new Set(prev); if (n.has(st)) n.delete(st); else n.add(st); return n; })} />
                                                {st}<span className="cl-pop-n">{state.totals[st] || 0}</span>
                                            </label>
                                        ))}
                                        <div className="cl-pop-foot"><button type="button" className="cl-b fill" data-stage-clear onClick={() => setStages(new Set())}>Clear</button></div>
                                    </>)}
                                </FieldMenu>
                            </div>
                        </div>
                        <span className="cl-flabel" style={{ marginTop: 14 }}>Show</span>
                        <div className="cl-find-show">
                            <div className="cl-tabs" role="group" aria-label="Filter clients">
                                {pills.map(([label, n]) => (
                                    <button key={label} type="button" className="cl-tab" data-stage-filter={label} aria-pressed={stage === label} onClick={() => setStage(label)}>
                                        {label} <span className={`n${label === "Needs you" && stage !== label ? " hot" : ""}`}>{n}</span>
                                    </button>
                                ))}
                            </div>
                            <span style={{ flex: 1 }} />
                            <FieldMenu label="Columns" icon={COLS_ICON} width={170} up small data-clients-cols>
                                {() => (<div data-cols-menu>
                                    <ColumnsChecklist before={[["client", "Client"]]} optional={CL_OPTIONAL_COLS} cols={cols} setCols={setCols} />
                                </div>)}
                            </FieldMenu>
                        </div>
                    </section>

                    {shown.length === 0 ? (
                        <div className="cl-note">No clients match.</div>
                    ) : (
                        <section className="cl-table" aria-label="Clients" data-clients-table>
                            <div className="cl-cols" style={{ gridTemplateColumns: COLS }}>
                                <span>Client</span>{CL_OPTIONAL_COLS.filter(([k]) => cols[k]).map(([k, l]) => <span key={k}>{l}</span>)}
                            </div>
                            {shown.map(c => {
                                const first = c.cases[0];
                                const mine = NEEDS.has(c.next_action?.kind);
                                return (
                                    <div key={c.client_id} className={`cl-trow${quickId === c.client_id ? " on" : ""}`} style={{ gridTemplateColumns: COLS, "--edge": mine ? "var(--gold)" : "transparent" }}
                                        role="button" tabIndex={0} aria-label={`${c.name} — quick view`}
                                        onClick={() => setQuickId(id => id === c.client_id ? null : c.client_id)}
                                        onKeyDown={e => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setQuickId(c.client_id); } }}
                                        data-client-card={c.client_id} data-stage={c.stage} data-focused={focusId === c.client_id || undefined}>
                                        <span className="cl-cell-client">{avatar(c, "sm")}<span style={{ minWidth: 0 }}><b className="cl-name">{c.name}</b><small>{lastSeen(c)}</small></span></span>
                                        {cols.stage && <span className="cl-tags">
                                            <span className="cl-stage" style={{ "--c": STAGE_TONE[c.stage] || "var(--muted)" }}>{c.stage}</span>
                                            {c.waiting_for_client > 0 && <span className="cl-wait" data-client-waiting>Waiting for client</span>}
                                            {c.walk_in && <span className="cl-wait" data-client-walkin title="Not on Attorney.AI — added by you">Walk-in</span>}
                                        </span>}
                                        {cols.cases && <span className="cl-cases">
                                            {first ? (<>{caseLink(first)}{c.cases.length > 1 && <span className="cl-more">+{c.cases.length - 1}</span>}</>)
                                                : <span className="cl-muted">No case yet</span>}
                                        </span>}
                                        {cols.step && <span className={`cl-step${mine ? " mine" : ""}`} data-client-step>{stepText(c)}</span>}
                                        {cols.action && <span className="cl-acts">{nextButton(c, "row")}</span>}
                                    </div>
                                );
                            })}
                        </section>
                    )}
                </>)}
            </div>

            {/* Quick view (design A): the client at a glance, without leaving the list. */}
            {quick && (() => {
                const extra = actionsFor(quick).filter(x => x.key === "message" || x.key === "suggest");
                const meet = nextMeeting(quick);
                return (
                    <aside className="cl-quick" role="dialog" aria-label={`${quick.name} — quick view`} data-client-quick={quick.client_id}>
                        <div className="cl-q-head">
                            {avatar(quick, "lg")}
                            <div style={{ flex: 1, minWidth: 0 }}><h2>{quick.name}</h2><small>Last activity {lastSeen(quick)}</small></div>
                            <button type="button" className="cl-x" aria-label="Close quick view" onClick={() => setQuickId(null)}><Icon d={I.x} size={18} /></button>
                        </div>
                        {extra.length > 0 && (
                            <div className="cl-q-acts">
                                {extra.map(x => (
                                    <button key={x.key} type="button" className="cl-b fill" data-client-action={x.key} data-module-link={x.module} onClick={x.run}>
                                        <Icon d={x.icon} size={14} />{x.label}
                                    </button>
                                ))}
                            </div>
                        )}
                        <div className={`cl-q-next${NEEDS.has(quick.next_action?.kind) ? " mine" : ""}`}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <span className="cl-q-label">Next step</span>
                                <b>{stepText(quick)}</b>
                                {chipsFor(quick)}
                            </div>
                            {nextButton(quick, "quick")}
                        </div>
                        <dl className="cl-q-kv">
                            <dt>Stage</dt><dd><span className="cl-stage" style={{ "--c": STAGE_TONE[quick.stage] || "var(--muted)" }}>{quick.stage}</span></dd>
                            <dt>Last activity</dt><dd>{lastSeen(quick)}</dd>
                            <dt>Next meeting</dt><dd>{meet || "—"}</dd>
                            {quick.waiting_for_client > 0 && (<><dt>Waiting</dt><dd>Your terms are with the client</dd></>)}
                            {quick.walk_in && (<><dt>Phone</dt><dd>{quick.phone || "—"}</dd>
                                <dt>Account</dt><dd data-client-walkin-note>Walk-in — not on Attorney.AI, so no in-app messages or meeting proposals</dd></>)}
                        </dl>
                        <div>
                            <span className="cl-q-label">Cases</span>
                            {quick.cases.length ? quick.cases.map(k => (
                                <div key={k.id} className="cl-q-case">{caseLink(k)}
                                    <button type="button" className="cl-b fill" data-module-link="cases" onClick={() => openCase(k)}>Open</button></div>
                            )) : <div className="cl-q-case muted">No case yet — this client is at “{quick.stage}”.</div>}
                        </div>
                    </aside>
                );
            })()}

            {addOpen && (
                <NewCaseModal forClient onClose={() => setAddOpen(false)}
                    onCreated={(made) => {
                        setAddOpen(false);
                        const who = made?.client_name || "The client";
                        setSent(made?.case_number ? `${who} added — case ${made.case_number} is open.` : `${who} added — their case is open.`);
                        load();
                    }} />
            )}
            {eng.termsModal}
            {propose && (
                <ProposeMeetingModal client={propose.client} caseId={propose.caseId} onClose={() => setPropose(null)}
                    onSent={() => { setSent(`Proposal sent — ${propose.client} will choose a time.`); setPropose(null); }} />
            )}
        </div>
    );

}
export { ClientsPage };
