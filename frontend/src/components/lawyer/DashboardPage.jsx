'use client';
// Lawyer dashboard (v4, 2026-12-04): Key Metrics, then one section per sidebar
// menu with counters and charts — see the note above DashboardPage. Every
// number comes from real records.
import { useEffect, useRef, useState } from "react";
import { useTheme, useCase } from "./theme.js";
import { pktToday, pktDayKey } from "@/lib/bookingTime.js";
import { useAuth } from "@/context/AuthContext.jsx";
import { onNotification } from "@/lib/notificationTarget.js";
import { DRAFTING_TOKENS_CSS, draftingMode } from "./draftingTheme.js";
import { ModalPortal } from "./ui.jsx";
import {
    listCases, listAppointments, getLawyerActions, reviewQueueV2, listReviewQueue, errorCode, listTasks, listAgreements,
} from "@/lib/api.js";

/* ── time ── */
const addDays = (key, n) => { const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayName = (key, opts) => new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...opts });

/* ── icons ── */
const P = {
    sparkle: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z",
    pen: ["M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"],
    cal: ["M4 6h16a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z", "M16 3v4M8 3v4M3 11h18"],
    doc: ["M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z", "M14 3v6h6", "m9 15 2 2 4-4"],
    chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
    clock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 6v6l4 2"],
    shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
    gavel: ["M14 4l6 6-8 8-2-2", "M5.5 7l2 2", "M3 21l5.5-5.5", "M14.5 4.5L18 8"],
    arrow: "M5 12h14M13 6l6 6-6 6",
    alert: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 8v4M12 16h.01"],
    search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "m20 20-3.5-3.5"],
    list: ["M8 6h13M8 12h13M8 18h13", "M3.5 6h.01M3.5 12h.01M3.5 18h.01"],
    refresh: ["M21 12a9 9 0 1 1-2.6-6.4", "M21 4v5h-5"],
    check: "M20 6 9 17l-5-5",
    sliders: ["M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3", "M1 14h6M9 8h6M17 16h6"],
};
const Svg = ({ d, size = 18 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {[].concat(d).map((p, i) => <path key={i} d={p} />)}
    </svg>
);

/* A number that counts up to its value once. Text that is not a plain count is
   shown as it is; so is everything under reduced motion or without animation
   frames (tests). */
function CountUp({ value }) {
    const m = /^(\d+)(\+?)$/.exec(String(value));
    const target = m ? Number(m[1]) : null;
    const [shown, setShown] = useState(target);
    const prev = useRef(null);
    useEffect(() => {
        if (target === null) return undefined;
        const from = prev.current ?? 0;
        prev.current = target;
        const still = typeof requestAnimationFrame !== "function"
            || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        if (still || from === target) { setShown(target); return undefined; }
        let raf = 0;
        const t0 = performance.now();
        const step = (t) => {
            const k = Math.min(1, (t - t0) / 700);
            setShown(Math.round(from + (target - from) * (1 - Math.pow(1 - k, 3))));
            if (k < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
        return () => cancelAnimationFrame(raf);
    }, [target]);
    return target === null ? value : `${shown ?? target}${m[2]}`;
}

/* Ctrl/Cmd+K: every page, and "ask the AI" for whatever was typed. */
const PAGES = [
    ["cases", "Cases"], ["clients", "Clients"], ["appointments", "Appointments"], ["causelist", "Cause List"],
    ["ai-legal", "AI Assistant"], ["caselaw", "Legal Library"], ["doc-automation", "Legal Drafting"], ["documents", "Document Review"],
    ["vault", "Vault"],    // Agreements, Payments and Document Analyzer hidden from dashboard navigation.
    ["bail-checker", "Bail Checker"], ["calculators", "Calculators"], ["profile", "Profile"], ["settings", "Settings"],
].map(([pg, label]) => ({ pg, label }));
// 2026-12-03: it found pages only, so typing a client's name or a case number
// offered nothing but "Ask AI". The cases the dashboard has already loaded
// (its first fifty) are searched too, by number, title and client.
export function paletteCaseRows(cases, term, max = 6) {
    if (!term) return [];
    return (cases || []).filter(c => [c.case_number, c.title, c.client_name]
        .some(v => String(v || "").toLowerCase().includes(term)))
        .slice(0, max)
        .map(c => ({ kind: "case", key: c._id, raw: c,
            label: `${c.case_number || "Case"} · ${c.title || "Untitled Case"}${c.client_name ? ` — ${c.client_name}` : ""}` }));
}
function Palette({ mode, cases, onClose, onGo, onAsk, onCase }) {
    const [q, setQ] = useState("");
    const [i, setI] = useState(0);
    const listRef = useRef(null);
    // Arrow keys keep the chosen row in view.
    useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [i]);
    // Esc closes it wherever focus is -- not only while the input has it
    // (clicking a row or the scrollbar used to leave Esc doing nothing).
    useEffect(() => {
        const onDocKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
        document.addEventListener("keydown", onDocKey);
        return () => document.removeEventListener("keydown", onDocKey);
    }, [onClose]);
    const term = q.trim().toLowerCase();
    const rows = [
        ...PAGES.filter(p => !term || p.label.toLowerCase().includes(term)).map(p => ({ kind: "page", ...p })),
        ...paletteCaseRows(cases, term),
        ...(term ? [{ kind: "ask", label: `Ask AI: “${q.trim()}”` }] : []),
    ];
    const pick = (r) => (r.kind === "ask" ? onAsk(q.trim()) : r.kind === "case" ? onCase(r.raw) : onGo(r.pg));
    const onKey = (e) => {
        if (e.key === "Escape") return;   // handled by the document listener
        else if (e.key === "ArrowDown") { e.preventDefault(); setI(v => Math.min(rows.length - 1, v + 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setI(v => Math.max(0, v - 1)); }
        else if (e.key === "Enter" && rows[i]) pick(rows[i]);
    };
    return (
        <ModalPortal>
            <div data-dash-ws data-drafting-theme data-mode={mode} style={{ minHeight: 0, padding: 0, background: "none" }}>
                <div className="db-pal-scrim" data-lenis-prevent onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
                    <div className="db-pal" role="dialog" aria-modal="true" aria-label="Search or jump to">
                        <div className="db-pal-in">
                            <Svg d={P.search} />
                            <input autoFocus value={q} onChange={e => { setQ(e.target.value); setI(0); }} onKeyDown={onKey}
                                placeholder="Go to a page or case, or type a question for the AI…" aria-label="Search or jump to" />
                            <button type="button" className="db-pal-x" data-palette-close onClick={onClose} aria-label="Close (Esc)" title="Close (Esc)">
                                <kbd>Esc</kbd>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                            </button>
                        </div>
                        <div className="db-pal-list" role="listbox" data-lenis-prevent ref={listRef}>
                            {rows.map((r, n) => (
                                <button key={r.kind + (r.pg || r.key || "")} type="button" role="option" aria-selected={n === i}
                                    data-module-link={r.kind === "page" ? r.pg : r.kind === "case" ? "cases" : "ai-legal"}
                                    className={`db-pal-row${n === i ? " on" : ""}`} onMouseEnter={() => setI(n)} onClick={() => pick(r)}>
                                    <Svg d={r.kind === "ask" ? P.sparkle : r.kind === "case" ? P.search : P.arrow} size={16} />
                                    <span>{r.label}</span>
                                    {n === i && <kbd>Enter</kbd>}
                                </button>
                            ))}
                            {!rows.length && <div className="db-empty">Nothing matches.</div>}
                        </div>
                    </div>
                </div>
            </div>
        </ModalPortal>
    );
}

const CSS = `[data-dash-ws]{flex:none;min-height:100%;color:var(--ink);font-family:"Hanken Grotesk",system-ui,sans-serif;-webkit-font-smoothing:antialiased;background:var(--bg);padding:22px 30px 48px;box-sizing:border-box}
[data-dash-ws] *{box-sizing:border-box}
[data-dash-ws] button,[data-dash-ws] input,[data-dash-ws] textarea{font-family:inherit}
[data-dash-ws] :focus-visible{outline:2px solid var(--brand-text);outline-offset:2px}
@media (prefers-reduced-motion:reduce){[data-dash-ws] *{animation:none!important;transition:none!important}}
[data-dash-ws] .db-cmdk{display:inline-flex;align-items:center;gap:10px;height:42px;min-width:280px;padding:0 10px 0 14px;border-radius:12px;border:1px solid var(--line-strong);background:var(--input);color:var(--muted);font-size:14px;cursor:pointer;text-align:left}
[data-dash-ws] .db-cmdk span{flex:1}
[data-dash-ws] .db-cmdk:hover{border-color:var(--brand-text);color:var(--ink)}
[data-dash-ws] kbd{padding:2px 7px;border-radius:6px;border:1px solid var(--line-strong);border-bottom-width:2px;font-family:"JetBrains Mono",ui-monospace,monospace;font-size:11.5px;color:var(--muted);background:var(--surface)}
[data-dash-ws]{--dash-raise:#24474F}
[data-dash-ws][data-mode="light"]{--dash-raise:var(--surface-2)}
[data-dash-ws] .db-empty{padding:20px;font-size:14px;color:var(--muted);line-height:1.5}
[data-dash-ws] .db-skel{display:inline-block;width:52px;height:28px;border-radius:8px;vertical-align:middle;background:linear-gradient(90deg,var(--surface-2) 0%,color-mix(in srgb,var(--line-strong) 70%,transparent) 50%,var(--surface-2) 100%);background-size:200% 100%;animation:dbShim 1.2s linear infinite}
@keyframes dbShim{from{background-position:200% 0}to{background-position:-200% 0}}
[data-dash-ws] .db-pal-scrim{position:fixed;inset:0;z-index:400;display:flex;justify-content:center;align-items:flex-start;padding-top:12vh;background:rgba(5,14,18,.55);backdrop-filter:blur(3px)}
[data-dash-ws] .db-pal{width:min(620px,92vw);border-radius:18px;background:var(--surface);border:1px solid var(--line-strong);box-shadow:0 30px 80px -20px rgba(0,0,0,.8);overflow:hidden;animation:dbUp .16s ease-out}
[data-dash-ws] .db-pal-in{display:flex;align-items:center;gap:12px;padding:16px 18px;border-bottom:1px solid var(--line);color:var(--muted)}
[data-dash-ws] .db-pal-in input{flex:1;border:0;background:none;outline:none;color:var(--ink);font-size:16px}
[data-dash-ws] .db-pal-x{display:inline-flex;align-items:center;gap:8px;height:32px;padding:0 8px 0 4px;border-radius:9px;border:1px solid transparent;background:var(--surface-2);color:var(--muted);cursor:pointer;transition:border-color .15s,color .15s}
[data-dash-ws] .db-pal-x:hover{border-color:var(--line-strong);color:var(--ink)}
[data-dash-ws] .db-pal-x kbd{pointer-events:none}
[data-dash-ws] .db-pal-list{max-height:min(420px,60vh);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:8px;display:grid;gap:2px}
[data-dash-ws] .db-pal-row{display:flex;align-items:center;gap:12px;height:44px;padding:0 12px;border:0;border-radius:10px;background:none;color:var(--ink);font-size:14.5px;text-align:left;cursor:pointer}
[data-dash-ws] .db-pal-row span{flex:1}
[data-dash-ws] .db-pal-row svg{color:var(--faint)}
[data-dash-ws] .db-pal-row.on{background:var(--surface-2)}
[data-dash-ws] .db-pal-row.on svg{color:var(--brand-text)}`;

/* ── Dashboard v4 (2026-12-04): the supervisor's reference pattern ──
 * Title and one welcome line, then Key Metrics (four totals), then one section
 * per sidebar menu, in sidebar order: 2 Appointments, 3 Cases, 4 Clients,
 * 5 Cause Lists, 7 Documents. Every section is the same three parts: a total
 * card with its breakdown cards, two charts, and (where there is a date to
 * count by) an "over time" chart with Last week / Last month / Last year.
 * Numbers and charts only: the lists live on their own pages.
 *
 * Every count is the SERVER's where the server can count (cases and
 * appointments by status, review decisions); the rest are counted from the
 * rows read here and shown as a floor ("50+") when those rows are not all. */

const CASE_STATUSES = ["open", "pending_lawyer", "in_progress", "closed", "dismissed"];
const APPT_STATUSES = ["pending", "confirmed", "completed", "cancelled", "no_show", "expired"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const RANGES = [["week", "Last week"], ["month", "Last month"], ["year", "Last year"]];
const RANGE_SUB = { week: "last 7 days", month: "last 4 weeks", year: "last 12 months" };

// The buckets of a range, oldest first, each with its own test on a PKT day key.
export function timeBuckets(range, today) {
    if (range === "week") {
        return Array.from({ length: 7 }, (_, n) => {
            const k = addDays(today, n - 6);
            return { label: dayName(k, { weekday: "short", day: "numeric" }), has: (key) => key === k };
        });
    }
    if (range === "month") {
        return Array.from({ length: 4 }, (_, n) => {
            const from = addDays(today, (n - 3) * 7 - 6), to = addDays(today, (n - 3) * 7);
            return { label: dayName(from, { day: "numeric", month: "short" }), has: (key) => key >= from && key <= to };
        });
    }
    const [y, m] = today.split("-").map(Number);
    return Array.from({ length: 12 }, (_, n) => {
        const d = new Date(Date.UTC(y, m - 1 - (11 - n), 1));
        const ym = d.toISOString().slice(0, 7);
        return { label: MONTHS[d.getUTCMonth()], has: (key) => key.slice(0, 7) === ym };
    });
}
export function countByBucket(dates, range, today) {
    const keys = dates.filter(Boolean).map(pktDayKey);
    return timeBuckets(range, today).map(b => ({ label: b.label, value: keys.filter(b.has).length }));
}

/* ── charts (2026-12-04): plain bars and lines wear the button gradient
   (mint → teal). Categories get their own hue in a fixed order, and a
   status keeps the app's button meaning: gold = waiting, red = declined,
   mint = done. Mint, gold and blue are the client app's own button
   gradients (mint "Start a new case", gold "Review", cyan "Book a meeting",
   from ModOverview.jsx), so the charts match the buttons. ── */
const TONE = { rmint: "url(#dsRMint)", rsky: "url(#dsRSky)", rpurple: "url(#dsRPurple)", rpeach: "url(#dsRPeach)", mint: "url(#dsGradV)", blue: "url(#dsCyanV)", gold: "url(#dsGoldV)", violet: "var(--ds-violet)", red: "var(--ds-red)" };
const CAT = ["mint", "blue", "gold", "violet"];
const toneOf = (r, i) => TONE[r.tone] || TONE[CAT[i % CAT.length]];
/* the same gradients as CSS, for the small legend squares */
const SWATCH = { rmint: "#42DDBB", rsky: "#55B8ED", rpurple: "#A66BE8", rpeach: "#FFA568", mint: "var(--brand-solid)", blue: "linear-gradient(180deg,#8AE7F2,#3FBFD6)", gold: "linear-gradient(135deg,#F6D27A,#EEA24E)", violet: "var(--ds-violet)", red: "var(--ds-red)" };
const swatchOf = (r, i) => SWATCH[r.tone] || SWATCH[CAT[i % CAT.length]];
function GradDefs() {
    const stops = <><stop offset="0" style={{ stopColor: "var(--ds-g1)" }} /><stop offset="1" style={{ stopColor: "var(--ds-g2)" }} /></>;
    return (
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
            <defs>
                <linearGradient id="dsGradV" x1="0" y1="0" x2="0" y2="1">{stops}</linearGradient>
                <linearGradient id="dsGradH" x1="0" y1="0" x2="1" y2="0">{stops}</linearGradient>
                <linearGradient id="dsGoldV" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F6D27A" /><stop offset="1" stopColor="#EEA24E" /></linearGradient>
                <linearGradient id="dsCyanV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8AE7F2" /><stop offset=".55" stopColor="#5BCFE2" /><stop offset="1" stopColor="#3FBFD6" /></linearGradient>
                {[["dsRMint", "#7DEFD3", "#42DDBB"], ["dsRSky", "#8FDCFA", "#55B8ED"], ["dsRPurple", "#C7A0F4", "#A66BE8"], ["dsRPeach", "#FFC48F", "#FF8E5E"]].map(([id, a, b]) => (
                    <linearGradient key={id} id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
                ))}
                <linearGradient id="dsGradL" x1="0" y1="0" x2="1000" y2="0" gradientUnits="userSpaceOnUse">{stops}</linearGradient>
            </defs>
        </svg>
    );
}
const tipProps = (onTip, text) => ({
    onMouseMove: (e) => onTip({ x: e.clientX, y: e.clientY, text }),
    onMouseLeave: () => onTip(null),
});
function VBars({ rows, onTip, height = 210, width = 520 }) {
    const pad = 30, max = Math.max(4, ...rows.map(r => r.value)), step = (width - pad) / rows.length, bw = Math.min(38, step * 0.42);
    const y = v => height - 20 - (v / max) * (height - 34);
    return (
        <svg viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label={rows.map(r => `${r.label} ${r.value}`).join(", ")}>
            {[0, 1, 2, 3, 4].map(i => { const v = Math.round(max * i / 4); return <g key={i} className="ds-grid"><line x1={pad} x2={width} y1={y(v)} y2={y(v)} /><text x={pad - 6} y={y(v) + 4} textAnchor="end">{v}</text></g>; })}
            {rows.map((r, i) => {
                const x = pad + step * i + (step - bw) / 2, top = y(r.value);
                return (
                    <g key={r.label} {...tipProps(onTip, `${r.label}: ${r.value}`)} data-bar={r.label}>
                        <rect x={pad + step * i} y={0} width={step} height={height - 20} fill="transparent" />
                        {r.value
                            ? <path className="ds-bar" style={{ fill: r.tone ? TONE[r.tone] : "url(#dsGradV)" }} d={`M${x},${height - 20} V${top + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${height - 20} Z`} />
                            : <rect className="ds-zero" x={x} y={height - 22} width={bw} height={2} rx={1} />}
                        <text x={x + bw / 2} y={height - 5} textAnchor="middle">{r.label}</text>
                    </g>
                );
            })}
        </svg>
    );
}
function HBars({ rows, onTip }) {
    const W = 520, lab = 130, rowH = Math.max(34, 150 / Math.max(1, rows.length)), h = rows.length * rowH + 18;
    const max = Math.max(4, ...rows.map(r => r.value)), x = v => lab + (v / max) * (W - lab - 10), bh = Math.min(16, rowH - 12);
    if (!rows.length) return <div className="ds-none">No data yet</div>;
    return (
        <svg viewBox={`0 0 ${W} ${h}`} height={h} role="img" aria-label={rows.map(r => `${r.label} ${r.value}`).join(", ")}>
            {[0, 1, 2, 3, 4].map(i => { const v = Math.round(max * i / 4); return <g key={i} className="ds-grid"><line x1={x(v)} x2={x(v)} y1={0} y2={h - 18} /><text x={x(v)} y={h - 2} textAnchor="middle">{v}</text></g>; })}
            {rows.map((r, i) => {
                const yy = i * rowH + 8, w = x(r.value) - lab;
                return (
                    <g key={r.label} {...tipProps(onTip, `${r.label}: ${r.value}`)}>
                        <rect x={0} y={yy - 6} width={W} height={rowH} fill="transparent" />
                        <text x={lab - 8} y={yy + bh / 2 + 4} textAnchor="end" className="ds-lab">{r.label.length > 18 ? `${r.label.slice(0, 17)}…` : r.label}</text>
                        {r.value > 0 && <path className="ds-bar" style={{ fill: "url(#dsGradH)" }} d={`M${lab},${yy} h${w - 4} q4,0 4,4 v${bh - 8} q0,4 -4,4 h-${w - 4} Z`} />}
                    </g>
                );
            })}
        </svg>
    );
}
function Donut({ rows, onTip }) {
    const tot = rows.reduce((s, r) => s + r.value, 0), R = 80, r0 = 52, cx = 120, cy = 95, mid = (R + r0) / 2;
    const live = rows.filter(r => r.value > 0);
    let a = -Math.PI / 2;
    const pt = (rr, t) => [cx + rr * Math.cos(t), cy + rr * Math.sin(t)];
    return (
        <>
            <svg viewBox="0 0 240 190" height={190} role="img" aria-label={rows.map(r => `${r.label} ${r.value}`).join(", ")}>
                {!tot && <><circle cx={cx} cy={cy} r={mid} fill="none" className="ds-ring" strokeWidth={R - r0} /><text x={cx} y={cy + 4} textAnchor="middle" className="ds-faint">No data yet</text></>}
                {live.length === 1 && (
                    <g {...tipProps(onTip, `${live[0].label}: ${live[0].value} (100%)`)}>
                        <circle cx={cx} cy={cy} r={mid} fill="none" className="ds-slice" style={{ stroke: toneOf(live[0], rows.indexOf(live[0])) }} strokeWidth={R - r0} />
                    </g>
                )}
                {live.length > 1 && rows.map((r, i) => {
                    if (!r.value) return null;
                    const b = a + (r.value / tot) * Math.PI * 2, L = b - a > Math.PI ? 1 : 0;
                    const [x1, y1] = pt(R, a), [x2, y2] = pt(R, b), [x3, y3] = pt(r0, b), [x4, y4] = pt(r0, a);
                    a = b;
                    return (
                        <g key={r.label} {...tipProps(onTip, `${r.label}: ${r.value} (${Math.round(r.value / tot * 100)}%)`)}>
                            <path d={`M${x1},${y1} A${R},${R} 0 ${L} 1 ${x2},${y2} L${x3},${y3} A${r0},${r0} 0 ${L} 0 ${x4},${y4} Z`} className="ds-wedge ds-glow" style={{ fill: toneOf(r, i) }} />
                        </g>
                    );
                })}
                {tot > 0 && <><text x={cx} y={cy - 2} textAnchor="middle" className="ds-total">{tot}</text><text x={cx} y={cy + 16} textAnchor="middle">total</text></>}
            </svg>
            <div className="ds-legend">{rows.map((r, i) => <span key={r.label}><i style={{ background: swatchOf(r, i) }} />{r.label} · {r.value}</span>)}</div>
        </>
    );
}
function Line({ rows, unit, onTip }) {
    const W = 1000, h = 230, pad = 30, max = Math.max(4, ...rows.map(r => r.value)), step = (W - pad - 10) / Math.max(1, rows.length - 1);
    const X = i => pad + step * i, Y = v => h - 22 - (v / max) * (h - 36);
    const path = rows.map((r, i) => `${i ? "L" : "M"}${X(i)},${Y(r.value)}`).join(" ");
    return (
        <svg viewBox={`0 0 ${W} ${h}`} height={h} role="img" aria-label={rows.map(r => `${r.label} ${r.value}`).join(", ")}>
            {[0, 1, 2, 3, 4].map(i => { const v = Math.round(max * i / 4); return <g key={i} className="ds-grid"><line x1={pad} x2={W - 10} y1={Y(v)} y2={Y(v)} /><text x={pad - 6} y={Y(v) + 4} textAnchor="end">{v}</text></g>; })}
            <path d={`${path} L${X(rows.length - 1)},${h - 22} L${X(0)},${h - 22} Z`} className="ds-area" />
            <path d={path} className="ds-line" />
            {rows.map((r, i) => (
                <g key={r.label + i} {...tipProps(onTip, `${r.label} · ${r.value} ${unit}`)}>
                    <rect x={X(i) - step / 2} y={0} width={step} height={h - 22} fill="transparent" />
                    <circle cx={X(i)} cy={Y(r.value)} r={4} className="ds-dot" />
                    <text x={X(i)} y={h - 5} textAnchor="middle">{r.label}</text>
                </g>
            ))}
        </svg>
    );
}

const SECTION_ICON = { grid: ["M4 4h6v6H4z", "M14 4h6v6h-6z", "M4 14h6v6H4z", "M14 14h6v6h-6z"], users: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M22 21v-2a4 4 0 0 0-3-3.9", "M16 3.1a4 4 0 0 1 0 7.8"], scale: ["M12 3v18", "M7 21h10", "M5 7h14", "M5 7l-3 7a3 3 0 0 0 6 0z", "M19 7l-3 7a3 3 0 0 0 6 0z"], pages: ["M8 3h11a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z", "M4 7v12a2 2 0 0 0 2 2h10"] };
const iconOf = (k) => P[k] || SECTION_ICON[k];

/* 2026-12-04: each card wears one colour on its icon, its number and a soft
   outline (the reference dashboard's pattern), in this app's own palette.
   A card takes the colour its status has in the charts below it. */
function Metric({ label, value, icon, lead, tone, note }) {
    return (
        <div className={`ds-m${lead ? " lead" : ""}`} data-metric={label} data-tone={tone} style={tone ? { "--mt": `var(--mt-${tone})` } : undefined}>
            <div className="ds-mt"><span className="ds-ml" title={label}>{label}</span><span className="ds-mi"><Svg d={iconOf(icon)} size={17} /></span></div>
            <div className="ds-mn">{value === null ? <span className="db-skel" aria-label="Loading" /> : <CountUp value={value} />}</div>
            {note && <div className="ds-mnote" data-metric-note>{note}</div>}
        </div>
    );
}
function ChartCard({ title, sub, children }) {
    return <section className="ds-card"><h4>{title}</h4>{sub && <div className="ds-cs">{sub}</div>}<div className="ds-chart">{children}</div></section>;
}
function OverTime({ title, unit, dates, today, onTip, partial }) {
    const [range, setRange] = useState("year");
    const rows = countByBucket(dates, range, today);
    const tot = rows.reduce((s, r) => s + r.value, 0);
    return (
        <section className="ds-card" data-over-time={unit}>
            <h4>{title}</h4>
            <div className="ds-cs">{tot}{partial ? "+" : ""} {unit} · {RANGE_SUB[range]}</div>
            <div className="ds-rng" role="group" aria-label={`${title} range`}>
                {RANGES.map(([k, l]) => <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)}>{l}</button>)}
            </div>
            <div className="ds-chart"><Line rows={rows} unit={unit} onTip={onTip} /></div>
        </section>
    );
}
const Section = ({ n, icon, name, children }) => (
    <section className="ds-sec" aria-label={name}>
        <h3 className="ds-h"><Svg d={iconOf(icon)} size={20} />{n ? <span>{n}.</span> : null}{name}</h3>
        {children}
    </section>
);

// Every page of a list, up to `cap` pages, so the charts are not drawn from page one.
async function allPages(read, cap = 4) {
    const rows = [];
    let total = null;
    for (let page = 1; page <= cap; page++) {
        const { data, error } = await read(page);
        if (error || !data?.items) return { rows, total, failed: page === 1 };
        rows.push(...data.items);
        total = Number.isInteger(data.total) ? data.total : rows.length;
        if (rows.length >= total || data.items.length === 0) break;
    }
    return { rows, total, failed: false };
}

function DashboardPage() {
    const { t } = useTheme();
    const { setActiveCase, setOpenCaseId, setPage: goPage, moduleOn } = useCase();
    // A module the admin turned off is not opened from here either -- the
    // Enter key in the palette, a card, "Ask AI" (2026-12-08). The elements
    // carry data-module-link, so they also look disabled (ModuleLinkGuard).
    const setPage = (pg) => { if (moduleOn?.[pg] === false) return; goPage(pg); };
    const { user } = useAuth();
    const today = pktToday();
    const [tip, setTip] = useState(null);
    const [palette, setPalette] = useState(false);

    const [cases, setCases] = useState({ rows: [], total: null });
    const [caseCount, setCaseCount] = useState({});            // status -> server total
    const [tasks, setTasks] = useState([]);
    const [tasksPartial, setTasksPartial] = useState(false);   // more working cases than were read (2026-12-09)
    const [appts, setAppts] = useState({ rows: [], total: null, partial: false });
    const [apptCount, setApptCount] = useState({});            // status -> server total
    const [toAnswer, setToAnswer] = useState(null);           // pending requests still answerable (2026-12-09)
    const [reviews, setReviews] = useState({ counts: null, rows: [], partial: false });
    const [agreements, setAgreements] = useState({ rows: null, partial: false });

    useEffect(() => {
        let live = true;
        const set = (fn) => (v) => { if (live) fn(v); };
        const yearAgo = addDays(today, -366);
        listCases({ page_size: 50 }).then(async ({ data }) => {
            if (!live || !data?.items) return;
            set(setCases)({ rows: data.items, total: Number.isInteger(data.total) ? data.total : data.items.length });
            // Overdue and coming tasks, from the cases being worked (at most twelve reads).
            const working = data.items.filter(c => c.status === "in_progress" || c.status === "open");
            set(setTasksPartial)(working.length > 12);
            const work = working.slice(0, 12);
            const lists = await Promise.all(work.map(c => Promise.resolve(listTasks(c._id)).then(r => (Array.isArray(r?.data) ? r.data : [])).catch(() => [])));
            set(setTasks)(lists.flat().filter(x => !x.done));
        });
        // Counted by the server, one status at a time.
        Promise.all(CASE_STATUSES.map(s => listCases({ status: s, page_size: 1 }))).then(res => {
            const out = {};
            res.forEach((r, i) => { out[CASE_STATUSES[i]] = !r?.error && Number.isInteger(r?.data?.total) ? r.data.total : null; });
            set(setCaseCount)(out);
        });
        getLawyerActions().then(({ data, error }) => set(setToAnswer)(error || !data ? null : Number(data.appointment_requests) || 0)).catch(() => {});
        Promise.all([listAppointments({ page_size: 1 }), ...APPT_STATUSES.map(s => listAppointments({ status: s, page_size: 1 }))]).then(([all, ...res]) => {
            const out = { all: !all?.error && Number.isInteger(all?.data?.total) ? all.data.total : null };
            res.forEach((r, i) => { out[APPT_STATUSES[i]] = !r?.error && Number.isInteger(r?.data?.total) ? r.data.total : null; });
            set(setApptCount)(out);
        });
        // The last twelve months of appointments, every page (by type and over time).
        allPages(page => listAppointments({ page, page_size: 50, starts_from: `${yearAgo}T00:00:00+05:00` }))
            .then(r => set(setAppts)({ rows: r.rows, total: r.total, partial: r.total !== null && r.rows.length < r.total }));
        // Review decisions: the server's counts; the rows give the dates.
        Promise.resolve(reviewQueueV2({ status: "all", limit: 100 })).then(async (v2) => {
            if (!v2?.error && v2?.data) {
                set(setReviews)({ counts: v2.data.counts || null, rows: v2.data.items || [], partial: Boolean(v2.data.next_cursor) });
                return;
            }
            if (v2?.status === 404 && errorCode(v2.error) === "feature_disabled") {
                const legacy = await listReviewQueue();
                if (Array.isArray(legacy?.data)) {
                    const n = (s) => legacy.data.filter(d => d.review_status === s).length;
                    set(setReviews)({ counts: { all: legacy.data.length, submitted: n("submitted"), approved: n("approved"), returned: n("returned"), rejected: n("rejected") }, rows: legacy.data, partial: false });
                }
            }
        }).catch(() => {});
        return () => { live = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    // Agreements are re-read when one moves (2026-12-09); read once, the tiles
    // stayed wrong after the client signed or declined.
    const [agrSeq, setAgrSeq] = useState(0);
    useEffect(() => onNotification(n => {
        if (String(n?.type || "").startsWith("agreement_")) setAgrSeq(s => s + 1);
    }), []);
    useEffect(() => {
        let live = true;
        Promise.resolve(listAgreements({ page_size: 50 })).then(({ data } = {}) => {
            if (!live) return;
            const rows = data?.items;
            setAgreements({ rows: Array.isArray(rows) ? rows : null, partial: Number.isInteger(data?.total) && Array.isArray(rows) && data.total > rows.length });
        }).catch(() => {});
        return () => { live = false; };
    }, [agrSeq]);

    // Ctrl/Cmd+K: jump anywhere, or ask the AI, from the keyboard.
    useEffect(() => {
        const onKey = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(v => !v); }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);
    const openCase = (c) => {
        const id = c.case_number || c._id;
        setActiveCase(id); setOpenCaseId(id); setPage("cases");
    };
    const askAI = (q) => { try { sessionStorage.setItem("attorney:ai-prefill", q); } catch { /* storage off */ } setPage("ai-legal"); };

    /* ── the numbers ── */
    const rawCases = cases.rows;
    const casesPartial = cases.total !== null && cases.total > rawCases.length;
    const floor = (n) => (cases.total === null ? null : casesPartial ? `${n}+` : n);
    const cc = (s) => (caseCount[s] === undefined ? null : caseCount[s] ?? "—");
    const typeRows = Object.entries(rawCases.reduce((m, c) => {
        const k = c.case_type ? c.case_type.charAt(0).toUpperCase() + c.case_type.slice(1) : "Other";
        m[k] = (m[k] || 0) + 1; return m;
    }, {})).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([label, value]) => ({ label, value }));

    const clients = new Map();
    for (const c of rawCases) {
        const key = c.client_id || c.client_name;
        if (!key) continue;
        const e = clients.get(key) || { label: c.client_name || "Client", value: 0, active: false, first: c.created_at };
        e.value += 1;
        if (c.status === "open" || c.status === "in_progress") e.active = true;
        if (c.created_at && (!e.first || c.created_at < e.first)) e.first = c.created_at;
        clients.set(key, e);
    }
    const clientRows = [...clients.values()];
    const activeClients = clientRows.filter(c => c.active).length;
    const newClients = clientRows.filter(c => c.first && pktDayKey(c.first).slice(0, 7) === today.slice(0, 7)).length;

    // Closed / dismissed cases are history, as on the Cases page (2026-12-09).
    const hearings = rawCases.filter(c => !["closed", "dismissed"].includes(String(c.status || "").toLowerCase())).flatMap(c => (c.hearing_dates || []).filter(h => h.date && !h.outcome).map(h => pktDayKey(h.date))).filter(k => k >= today);
    const weekEnd = addDays(today, 7), monthEnd = addDays(today, 30);
    const taskKeys = tasks.filter(x => x.due).map(x => pktDayKey(x.due));
    const hearingWeeks = Array.from({ length: 8 }, (_, n) => {
        const from = addDays(today, n * 7), to = addDays(today, n * 7 + 7);
        return { label: n === 0 ? "This week" : dayName(from, { day: "numeric", month: "short" }), value: hearings.filter(k => k >= from && k < to).length };
    });

    const ac = (s) => (apptCount[s] === undefined ? null : apptCount[s] ?? "—");
    const modeOf = (m) => appts.rows.filter(a => a.mode === m).length;
    const apptPlus = appts.partial ? "+" : "";

    const rc = reviews.counts;
    const rv = (k) => (rc ? rc[k] ?? 0 : null);
    const myId = user?._id;
    const agr = agreements.rows;
    const agrCount = (f) => (agr === null ? null : `${agr.filter(f).length}${agreements.partial ? "+" : ""}`);
    const mine = (a) => (a.parties || []).find(p => p.user_id === myId);
    const onMe = (a) => a.status === "pending" && !a.expired && mine(a) && !mine(a).signed;
    const num = (v) => (v === null ? 0 : Number(String(v).replace("+", "")) || 0);

    const firstName = user?.full_name?.split(" ")[0] || "Counselor";

    return (
        <div data-dash-ws data-drafting-theme data-mode={draftingMode(t)}>
            <style>{`${DRAFTING_TOKENS_CSS}\n${CSS}\n${DS_CSS}`}</style>
            <GradDefs />
            <div className="ds-wrap">
                <header className="ds-top">
                    <div>
                        <h1 className="ds-h1">Dashboard</h1>
                        <p className="ds-wel">Welcome back, {firstName}. Here&apos;s what&apos;s happening with your practice.</p>
                    </div>
                    <button type="button" className="db-cmdk" onClick={() => setPalette(true)} aria-label="Search or jump to (Ctrl K)">
                        <Svg d={P.search} size={17} /><span>Search or jump to…</span><kbd>Ctrl K</kbd>
                    </button>
                </header>

                <Section icon="grid" name="Key Metrics">
                    <div className="ds-row c4">
                        <Metric lead tone="mint" label="Total cases" value={cases.total} icon="shield" />
                        <Metric lead tone="cyan" label="Appointments" value={ac("all")} icon="cal" />
                        <Metric lead tone="purple" label="Clients" value={floor(clientRows.length)} icon="users" />
                        <Metric lead tone="peach" label="Review requests" value={rv("all")} icon="doc"
                            note={rv("all") ? `${rv("submitted")} waiting for you` : null} />
                    </div>
                </Section>

                <Section n={2} icon="cal" name="Appointments">
                    <div className="ds-row c6">
                        <Metric lead tone="mint" label="Total" value={ac("all")} icon="cal" />
                        <Metric tone="gold" label="Pending" value={ac("pending")} icon="clock"
                            note={toAnswer !== null && ac("pending") !== null && toAnswer !== ac("pending") ? `${toAnswer} still to answer` : undefined} />
                        <Metric tone="cyan" label="Confirmed" value={ac("confirmed")} icon="check" />
                        <Metric tone="mint" label="Completed" value={ac("completed")} icon="check" />
                        <Metric tone="red" label="Cancelled" value={ac("cancelled")} icon="alert" />
                        <Metric tone="violet" label="No-show" value={ac("no_show")} icon="alert" />
                    </div>
                    <div className="ds-g2">
                        <ChartCard title="Appointments by type" sub={`Video, in person or phone · last 12 months${apptPlus ? " (latest 200)" : ""}`}>
                            <Donut onTip={setTip} rows={[{ label: "Video", value: modeOf("video"), tone: "blue" }, { label: "In person", value: modeOf("in_person"), tone: "mint" }, { label: "Phone", value: modeOf("phone"), tone: "gold" }]} />
                        </ChartCard>
                        <ChartCard title="Appointments by status" sub="Where each request stands">
                            <VBars onTip={setTip} rows={["pending", "confirmed", "completed", "cancelled", "no_show"].map(s => ({ label: { pending: "Pending", confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled", no_show: "No-show" }[s], value: num(apptCount[s]), tone: { pending: "gold", confirmed: "blue", completed: "mint", cancelled: "red", no_show: "violet" }[s] }))} />
                        </ChartCard>
                    </div>
                    <OverTime title="Appointments over time" unit="appointments" today={today} onTip={setTip} partial={appts.partial}
                        dates={appts.rows.map(a => a.scheduled_at).filter(d => d && pktDayKey(d) <= today)} />
                </Section>

                <Section n={3} icon="shield" name="Cases">
                    <div className="ds-row c5">
                        <Metric lead tone="mint" label="Total" value={cases.total} icon="shield" />
                        <Metric tone="cyan" label="Open" value={caseCount.open === undefined ? null : num(caseCount.open) + num(caseCount.pending_lawyer)} icon="list" />
                        <Metric tone="gold" label="In progress" value={cc("in_progress")} icon="clock" />
                        <Metric tone="mint" label="Closed" value={cc("closed")} icon="check" />
                        <Metric tone="red" label="Dismissed" value={cc("dismissed")} icon="alert" />
                    </div>
                    <div className="ds-g2">
                        <ChartCard title="Cases by type" sub={`Area of law${casesPartial ? " · your latest 50 cases" : ""}`}><Donut onTip={setTip} rows={typeRows} /></ChartCard>
                        <ChartCard title="Cases by status" sub="Current workflow breakdown">
                            <VBars onTip={setTip} rows={[
                                { label: "Open", value: num(caseCount.open) + num(caseCount.pending_lawyer), tone: "blue" }, { label: "In progress", value: num(caseCount.in_progress), tone: "gold" },
                                { label: "Closed", value: num(caseCount.closed), tone: "mint" }, { label: "Dismissed", value: num(caseCount.dismissed), tone: "red" }]} />
                        </ChartCard>
                    </div>
                    <OverTime title="New cases over time" unit="new cases" today={today} onTip={setTip} partial={casesPartial} dates={rawCases.map(c => c.created_at)} />
                </Section>

                <Section n={4} icon="users" name="Clients">
                    <div className="ds-row c3">
                        <Metric lead tone="purple" label="Total clients" value={floor(clientRows.length)} icon="users" />
                        <Metric tone="mint" label="With an active case" value={floor(activeClients)} icon="shield" />
                        <Metric tone="sky" label="New this month" value={floor(newClients)} icon="sparkle" />
                    </div>
                    <div className="ds-g2">
                        <ChartCard title="Cases per client" sub="Your clients with the most cases">
                            <HBars onTip={setTip} rows={[...clientRows].sort((a, b) => b.value - a.value).slice(0, 5)} />
                        </ChartCard>
                        <ChartCard title="Active vs not active" sub="Clients with an open or in-progress case">
                            <Donut onTip={setTip} rows={[{ label: "Active", value: activeClients, tone: "mint" }, { label: "Not active", value: clientRows.length - activeClients, tone: "blue" }]} />
                        </ChartCard>
                    </div>
                </Section>

                <Section n={5} icon="scale" name="Cause Lists">
                    <div className="ds-row c4">
                        <Metric lead tone="sky" label="Upcoming hearings" value={floor(hearings.length)} icon="gavel" />
                        <Metric tone="gold" label="This week" value={floor(hearings.filter(k => k < weekEnd).length)} icon="cal" />
                        <Metric tone="cyan" label="Next 30 days" value={floor(hearings.filter(k => k < monthEnd).length + taskKeys.filter(k => k >= today && k < monthEnd).length)} icon="cal" />
                        <Metric tone="red" label="Overdue tasks" value={(() => { const v = floor(taskKeys.filter(k => k < today).length); return tasksPartial && typeof v === "number" ? `${v}+` : v; })()} icon="alert" />
                    </div>
                    <ChartCard title="Hearings by week" sub="Next 8 weeks"><VBars onTip={setTip} rows={hearingWeeks} width={1000} height={200} /></ChartCard>
                </Section>

                <Section n={7} icon="pages" name="Documents">
                    {/* 2026-12-04: two labelled rows of five, so both rows share one card width */}
                    <div className="ds-sub">Review requests</div>
                    <div className="ds-row c5">
                        <Metric lead tone="mint" label="Reviews" value={rv("all")} icon="doc" />
                        <Metric tone="peach" label="Waiting" value={rv("submitted")} icon="clock" />
                        <Metric tone="mint" label="Approved" value={rv("approved")} icon="check" />
                        <Metric tone="sky" label="Returned" value={rv("returned")} icon="refresh" />
                        <Metric tone="purple" label="Rejected" value={rv("rejected")} icon="alert" />
                    </div>
                    <div className="ds-sub">Agreements</div>
                    <div className="ds-row c5">
                        <Metric lead tone="mint" label="Agreements" value={agrCount(() => true)} icon="pen" />
                        <Metric tone="gold" label="Waiting on you" value={agrCount(onMe)} icon="clock" />
                        <Metric tone="cyan" label="Waiting on others" value={agrCount(a => a.status === "pending" && !a.expired && !onMe(a))} icon="users" />
                        <Metric tone="mint" label="Fully signed" value={agrCount(a => a.status === "executed")} icon="check" />
                        <Metric tone="red" label="Cancelled" value={agrCount(a => a.status === "cancelled")} icon="alert" />
                    </div>
                    <div className="ds-g2">
                        <ChartCard title="Reviews by result" sub="Distribution of review decisions">
                            <Donut onTip={setTip} rows={[{ label: "Approved", value: rv("approved") || 0, tone: "rmint" }, { label: "Returned", value: rv("returned") || 0, tone: "rsky" }, { label: "Rejected", value: rv("rejected") || 0, tone: "rpurple" }, { label: "Waiting", value: rv("submitted") || 0, tone: "rpeach" }]} />
                        </ChartCard>
                        <ChartCard title="Agreements by status" sub="Where each agreement stands">
                            <VBars onTip={setTip} rows={[
                                { label: "On you", value: num(agrCount(onMe)), tone: "gold" }, { label: "On others", value: num(agrCount(a => a.status === "pending" && !a.expired && !onMe(a))), tone: "blue" },
                                { label: "Signed", value: num(agrCount(a => a.status === "executed")), tone: "mint" }, { label: "Cancelled", value: num(agrCount(a => a.status === "cancelled")), tone: "red" }]} />
                        </ChartCard>
                    </div>
                    <OverTime title="Review requests over time" unit="requests" today={today} onTip={setTip} partial={reviews.partial} dates={reviews.rows.map(d => d.submitted_at)} />
                </Section>
            </div>

            {tip && (
                <ModalPortal>
                    <div data-drafting-theme data-mode={draftingMode(t)}>
                        <div className="ds-tip" role="tooltip" style={{
                            left: tip.x > window.innerWidth - 220 ? undefined : tip.x + 14,
                            right: tip.x > window.innerWidth - 220 ? window.innerWidth - tip.x + 14 : undefined,
                            top: tip.y > window.innerHeight - 60 ? tip.y - 40 : tip.y + 14,
                        }}>{tip.text}</div>
                    </div>
                </ModalPortal>
            )}
            {palette && <Palette mode={draftingMode(t)} cases={rawCases} onClose={() => setPalette(false)}
                onCase={(c) => { setPalette(false); openCase(c); }}
                onGo={(pg) => { setPalette(false); setPage(pg); }}
                onAsk={(q) => { setPalette(false); askAI(q); }} />}
        </div>
    );
}

const DS_CSS = `[data-dash-ws] .ds-wrap{max-width:1280px;margin:0 auto}
[data-dash-ws] .ds-top{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;flex-wrap:wrap}
[data-dash-ws] .ds-h1{margin:0;font-size:30px;font-weight:800;letter-spacing:-.01em;line-height:1.15}
[data-dash-ws] .ds-wel{margin:6px 0 0;color:var(--muted);font-size:14.5px}
[data-dash-ws] .ds-sec{margin-top:30px}
[data-dash-ws] .ds-h{display:flex;align-items:center;gap:9px;margin:0 0 14px;font-size:19px;font-weight:700}
[data-dash-ws] .ds-h svg{color:var(--brand-text)}
[data-dash-ws] .ds-h span{color:var(--faint);font-weight:600;margin-right:-4px}
[data-dash-ws] .ds-row{display:grid;gap:14px;margin-bottom:14px}
[data-dash-ws] .ds-row.c3{grid-template-columns:repeat(3,minmax(0,1fr))}
[data-dash-ws] .ds-row.c4{grid-template-columns:repeat(4,minmax(0,1fr))}
[data-dash-ws] .ds-row.c5{grid-template-columns:repeat(5,minmax(0,1fr))}
[data-dash-ws] .ds-row.c6{grid-template-columns:repeat(6,minmax(0,1fr))}
[data-dash-ws] .ds-sub{font-size:11.5px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--faint);margin:2px 0 8px}
[data-dash-ws] .ds-row + .ds-sub{margin-top:20px}
[data-dash-ws] .ds-m{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px 18px;min-width:0;transition:transform .2s cubic-bezier(.22,1,.36,1),box-shadow .2s,border-color .2s}
[data-dash-ws] .ds-m.lead{border-color:var(--hover-line)}
[data-dash-ws] .ds-mt{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
[data-dash-ws] .ds-ml{font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);font-weight:700;line-height:1.3;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;min-width:0}
[data-dash-ws] .ds-mi{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;background:var(--surface-2);color:var(--muted);flex:none}
[data-dash-ws] .ds-m.lead .ds-mi{background:var(--brand-soft);color:var(--brand-text)}
/* Six to a row, "CONFIRMED" / "CANCELLED" were cut to "CONFIRM…": a tighter card there. */
[data-dash-ws] .ds-row.c6 .ds-m{padding:14px 12px}
[data-dash-ws] .ds-row.c6 .ds-mi{width:28px;height:28px;border-radius:8px}
[data-dash-ws] .ds-row.c6 .ds-ml{letter-spacing:.03em}
[data-dash-ws] .ds-mn{font-size:28px;font-weight:700;margin-top:8px;line-height:1;font-variant-numeric:tabular-nums}
[data-dash-ws] .ds-mnote{font-size:11.5px;margin-top:6px;opacity:.72;font-weight:500}
[data-dash-ws]{--mt-mint:#42DDBB;--mt-cyan:#5BCFE2;--mt-sky:#6FC0F0;--mt-purple:#B488EE;--mt-violet:#A887EC;--mt-peach:#FFA568;--mt-gold:#F2C35E;--mt-red:#FF8A80}
[data-dash-ws][data-mode="light"]{--mt-mint:#0E8A5F;--mt-cyan:#0B7A8C;--mt-sky:#2477B8;--mt-purple:#7A4CC2;--mt-violet:#6F55C0;--mt-peach:#C0581A;--mt-gold:#9A6A0A;--mt-red:#C2453A}
[data-dash-ws] .ds-m[data-tone]{border-color:color-mix(in srgb,var(--mt) 55%,transparent)}
/* the client Overview's stat-card hover: lift 3px, tinted edge, a shadow in the card's colour */
[data-dash-ws] .ds-m[data-tone]:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--mt) 80%,transparent);box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 18px 30px -16px color-mix(in srgb,var(--mt) 65%,#000)}
[data-dash-ws] .ds-m[data-tone] .ds-mi{background:color-mix(in srgb,var(--mt) 15%,transparent);color:var(--mt)}
[data-dash-ws] .ds-m[data-tone] .ds-mn{color:var(--mt)}
[data-dash-ws] .ds-g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:14px}
[data-dash-ws] .ds-card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:18px 20px;min-width:0;margin-bottom:14px}
[data-dash-ws] .ds-g2 .ds-card{margin-bottom:0}
[data-dash-ws] .ds-card h4{margin:0;font-size:15px;font-weight:700}
[data-dash-ws] .ds-cs{font-size:12.5px;color:var(--muted);margin-top:3px}
[data-dash-ws] .ds-chart{margin-top:12px}
[data-dash-ws] .ds-chart svg{display:block;width:100%;overflow:visible}
[data-dash-ws] .ds-chart text{font-size:13px;fill:var(--faint);font-family:inherit}
[data-dash-ws] .ds-chart .ds-lab{font-size:13.5px;fill:var(--muted)}
[data-dash-ws] .ds-chart .ds-total{font-size:22px;font-weight:700;fill:var(--ink)}
[data-dash-ws] .ds-grid line{stroke:var(--line)}
[data-dash-ws]{--ds-g1:#3EE0A1;--ds-g2:#2EC4D6;--ds-violet:#A887EC;--ds-red:#E06A5E}
[data-dash-ws][data-mode="light"]{--ds-g1:#0E8A5F;--ds-g2:#0B7A8C;--ds-violet:#8A5CC8;--ds-red:#C2453A}
[data-dash-ws] g:hover > .ds-bar{filter:brightness(1.15)}
[data-dash-ws] .ds-zero{fill:var(--line-strong)}
[data-dash-ws] .ds-ring{stroke:var(--line-strong)}
[data-dash-ws] .ds-wedge{stroke:var(--surface);stroke-width:3}
[data-dash-ws] .ds-glow{filter:drop-shadow(0 0 6px rgba(66,221,187,.18))}
[data-dash-ws] .ds-line{fill:none;stroke:url(#dsGradL);stroke-width:2.5}
[data-dash-ws] .ds-area{fill:url(#dsGradL);opacity:.12}
[data-dash-ws] .ds-dot{fill:var(--surface);stroke:var(--ds-g2);stroke-width:2}
[data-dash-ws] .ds-faint{fill:var(--faint)}
[data-dash-ws] .ds-none{padding:24px 0;text-align:center;color:var(--faint);font-size:13px}
[data-dash-ws] .ds-legend{display:flex;gap:14px;justify-content:center;flex-wrap:wrap;margin-top:8px;font-size:13.5px;color:var(--muted)}
[data-dash-ws] .ds-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
[data-dash-ws] .ds-rng{display:flex;gap:6px;margin-top:12px}
[data-dash-ws] .ds-rng button{height:30px;padding:0 12px;border-radius:8px;border:1px solid var(--line-strong);background:var(--dash-raise);color:var(--ink);font-size:12.5px;font-weight:600;cursor:pointer}
[data-dash-ws] .ds-rng button[aria-pressed="true"]{border-color:transparent;background:var(--brand-solid);color:var(--on-brand)}
.ds-tip{position:fixed;z-index:2000;font-family:"Hanken Grotesk",system-ui,sans-serif;font-weight:600;pointer-events:none;background:var(--surface-2);color:var(--ink);border:1px solid var(--line-strong);font-size:12px;padding:6px 9px;border-radius:7px;white-space:nowrap;box-shadow:0 8px 20px -8px rgba(0,0,0,.5)}
@media (max-width:1100px){[data-dash-ws] .ds-row.c5,[data-dash-ws] .ds-row.c6{grid-template-columns:repeat(3,minmax(0,1fr))}[data-dash-ws] .ds-g2{grid-template-columns:minmax(0,1fr)}}`;

export { DashboardPage };
