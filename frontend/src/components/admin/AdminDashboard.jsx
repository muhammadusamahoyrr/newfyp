'use client';
// Admin dashboard (2026-12-05, preview v19, chosen look: soft aqua glass).
// Everything important from the sidebar on one page:
//   4 numbers (users, cases, money collected, lawyers verified),
//   growth (new cases / sign-ups, last 6 months), cases by status,
//   recent activity, an activity calendar, "Needs your decision"
//   (only real, countable work) and the appointment-reports card.
// Built from the existing admin APIs; the calendar's appointment counts
// come from /admin/appointments/per-day (counts only).
import { useEffect, useMemo, useState } from "react";
import { Ic } from "./components.jsx";
import { IC } from "./icons.js";
import {
  adminGetAnalytics, listOpenDisputes, adminListUsers, adminListCases,
  adminListLawyers, adminListPayments, adminAppointmentsPerDay,
} from "@/lib/api.js";

const DAY = 864e5;
const ACTIVE = ["open", "in_progress", "pending_lawyer"];
const ROLE = { lawyer: "lawyer", client: "client", admin: "admin" };
const pk = n => Math.round(n || 0).toLocaleString("en-PK");
const ymd = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const ago = (d, now) => {
  const days = Math.floor((now - new Date(d)) / DAY);
  if (days <= 0) { const h = Math.floor((now - new Date(d)) / 36e5); return h <= 0 ? "just now" : `${h} hour${h === 1 ? "" : "s"} ago`; }
  return `${days} day${days === 1 ? "" : "s"} ago`;
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const CSS = `
.db{--g:var(--db-glass,rgba(255,255,255,.58));--e:var(--db-edge,rgba(255,255,255,.75));--dp:var(--db-deep,#0F4C4A);--ic:var(--db-ic,#145F5A);
  --tl:var(--db-teal,#13998B);--lc:var(--db-linec,var(--dp));--b1:var(--db-bar1,#145F5A);--b2:var(--db-bar2,#13998B);--in:var(--db-ink,#173B3A);--mu:var(--db-muted,#4F6B69);--fa:var(--db-faint,#7E9593);--ln:var(--db-line,rgba(15,76,74,.10));--hi:var(--db-hi,rgba(255,255,255,.82))}
[data-admin-app][data-mode="dark"] .db{--db-linec:#22B3B9;--db-bar1:#0A7A80;--db-bar2:#22B3B9;--db-glass:var(--ak-card);--db-edge:rgba(255,255,255,.10);--db-deep:var(--ak-ink);--db-ic:rgba(12,150,156,.30);--db-teal:#22B3B9;
  --db-ink:var(--ak-ink);--db-muted:var(--ak-muted);--db-faint:var(--ak-faint);--db-line:var(--ak-line);--db-hi:var(--ak-card-hi);--db-ok:var(--ak-brand);--db-warn:var(--ak-gold)}
.db{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:16px;align-items:start;color:var(--in)}
@media (max-width:1180px){.db{grid-template-columns:1fr}}
.db-col{display:grid;gap:16px;min-width:0}
.db-gl{background:var(--g);border:1px solid var(--e);border-radius:20px;box-shadow:0 10px 30px -18px rgba(15,76,74,.35);backdrop-filter:blur(10px);min-width:0}
.db-head{display:flex;align-items:center;gap:12px;padding:16px 20px}
.db-head h1{margin:0;font-size:26px;font-weight:800;color:var(--dp);letter-spacing:-.01em}.db-head p{margin:2px 0 0;color:var(--fa);font-size:13.5px}
.db-date{font-size:13px;color:var(--mu);font-weight:600}
.db-rb{width:38px;height:38px;border-radius:12px;border:0;background:var(--hi);color:var(--dp);display:grid;place-items:center;cursor:pointer;box-shadow:0 4px 12px -6px rgba(15,76,74,.4)}
.db-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
@media (max-width:1180px){.db-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
.db-kpi{padding:14px 16px;border-top:3px solid var(--tl);border-radius:18px;cursor:pointer;text-align:left;font:inherit;color:inherit;transition:transform .15s}
.db-kpi:hover{transform:translateY(-2px)}
.db-kpi .t{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13.5px;color:var(--mu);font-weight:600}
.db-ic{width:32px;height:32px;border-radius:9px;background:var(--ic);display:grid;place-items:center;flex:none}
.db-kpi .v{font-size:28px;font-weight:800;color:var(--in);margin-top:10px;letter-spacing:-.01em}.db-kpi .v small{font-size:13px;color:var(--fa);margin-right:4px}
.db-kpi .s{font-size:12px;color:var(--mu);margin-top:4px}.db-kpi .s b{color:var(--db-ok,#1E8A63);font-weight:700}
.db-ringrow{display:flex;align-items:center;justify-content:space-between;margin-top:6px}
.db-ring{width:54px;height:54px;border-radius:50%;background:var(--hi);display:grid;place-items:center;position:relative;box-shadow:0 6px 16px -8px rgba(15,76,74,.45)}
.db-ring svg{position:absolute;inset:0}.db-ring b{font-size:12px;color:var(--tl)}
.db-row2{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:16px}
@media (max-width:1180px){.db-row2{grid-template-columns:1fr}}
.db-card{padding:16px 18px}.db-ch{display:flex;align-items:center;gap:8px}.db-ch h3{margin:0;font-size:17px;font-weight:700;color:var(--dp)}
.db-sub{font-size:12px;color:var(--fa);margin-top:2px}
.db-tog{display:flex;gap:2px;background:var(--hi);border-radius:999px;padding:3px;margin-left:auto}
.db-tog button{height:26px;padding:0 11px;border:0;border-radius:999px;background:transparent;font:inherit;font-size:12px;font-weight:700;color:var(--mu);cursor:pointer}
.db-tog button[aria-pressed="true"]{background:var(--g);color:var(--dp);box-shadow:0 2px 6px -3px rgba(15,76,74,.4)}
.db-lc{position:relative}.db-lc svg{width:100%;height:190px;display:block}
.db-tip{position:absolute;pointer-events:none;background:#0F4C4A;color:#fff;font-size:12px;padding:6px 9px;border-radius:9px;white-space:nowrap;transform:translate(-50%,-115%);z-index:3}
.db-bars{display:flex;align-items:flex-end;gap:10px;height:170px;margin-top:12px;padding:0 4px}
.db-bar{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:6px;border:0;background:none;font:inherit;cursor:pointer;padding:0}
.db-bar span{font-size:12px;font-weight:800;color:var(--dp)}.db-bar i{display:block;width:26px;border-radius:7px 7px 3px 3px;min-height:4px}.db-bar:hover i{filter:brightness(1.15)}
.db-bl{display:flex;gap:10px;margin-top:8px;padding:0 4px}.db-bl span{flex:1;text-align:center;font-size:11.5px;color:var(--mu)}
.db-ai{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--ln)}.db-ai:last-child{border-bottom:0}
.db-ai .dot{width:38px;height:38px;border-radius:50%;background:var(--ic);display:grid;place-items:center;flex:none}
.db-ai b{display:block;font-size:14px;color:var(--in);font-weight:600}.db-ai small{font-size:12.5px;color:var(--fa)}.db-ai time{margin-left:auto;font-size:12px;color:var(--mu);white-space:nowrap}
.db-chip{display:inline-block;margin-left:8px;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px}
.db-chip.ok{background:rgba(30,138,99,.14);color:#1E8A63}.db-chip.warn{background:rgba(217,161,59,.2);color:#8A5D0C}.db-chip.info{background:rgba(19,153,139,.14);color:#0E6E64}.db-chip.gray{background:var(--ln);color:var(--mu)}
.db-cal{padding:16px 18px}.db-cal h3{font-size:16px}
.db-nb{width:26px;height:26px;border:0;background:transparent;border-radius:8px;cursor:pointer;color:var(--dp);display:grid;place-items:center;font:inherit;font-size:16px}.db-nb:hover{background:var(--hi)}
.db-dw,.db-days{display:grid;grid-template-columns:repeat(7,1fr);text-align:center}
.db-dw{margin-top:10px;font-size:11px;color:var(--fa);font-weight:600}.db-days{gap:4px 0;margin-top:6px}
.db-d{height:32px;display:grid;place-items:center;font-size:12.5px;color:var(--in);border-radius:9px;position:relative;border:0;background:none;font:inherit;padding:0}
.db-d.has{cursor:pointer}.db-d.has::after{content:"";position:absolute;bottom:3px;left:50%;margin-left:-2px;width:4px;height:4px;border-radius:50%;background:var(--tl)}
.db-d.today{background:var(--ic);color:#fff;font-weight:700}.db-d.today::after{background:#fff}.db-d.sel{outline:1.5px solid var(--ic)}
.db-info{margin-top:10px;font-size:12.5px;color:var(--mu);min-height:34px;line-height:1.45}
.db-up h3{margin:0 0 10px;font-size:16px;font-weight:700;color:var(--dp);padding-left:2px}
.db-uc{display:grid;gap:10px}
.db-u{display:block;width:100%;text-align:left;font:inherit;color:inherit;padding:12px 14px;border-radius:14px;background:var(--hi);border:1px solid var(--e);border-left:4px solid var(--c);cursor:pointer;transition:transform .15s}
.db-u:hover{transform:translateX(2px)}.db-u b{display:block;font-size:14px;color:var(--in)}.db-u small{font-size:12px;color:var(--fa)}
.db-clear{padding:12px 14px;border-radius:14px;background:var(--hi);border:1px solid var(--e);border-left:4px solid #1E8A63;font-size:13.5px;color:var(--mu)}
.db-pro{padding:18px;border-radius:20px;background:linear-gradient(160deg,#2D7C77,#1C5F5B);color:#fff;box-shadow:0 14px 30px -16px rgba(15,76,74,.6)}
.db-pro .pi{width:40px;height:40px;border-radius:12px;background:rgba(255,255,255,.16);display:grid;place-items:center}
.db-pro h3{margin:14px 0 4px;font-size:19px}.db-pro p{margin:0;font-size:13.5px;opacity:.85;line-height:1.5}.db-pro .big{font-size:32px;font-weight:800;margin-top:6px}
.db-pro button{margin-top:14px;width:100%;height:36px;border-radius:999px;border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.18);color:#fff;font:inherit;font-weight:700;cursor:pointer}
.db-pro button:hover{background:rgba(255,255,255,.28)}
[data-admin-app][data-mode="dark"] .db-chip.ok{background:rgba(95,211,166,.14);color:#5FD3A6}
[data-admin-app][data-mode="dark"] .db-chip.warn{background:rgba(232,192,99,.16);color:#E8C063}
[data-admin-app][data-mode="dark"] .db-chip.info{background:rgba(34,179,185,.18);color:#8FE6E9}
.db-err{padding:12px 16px;border-radius:14px;background:rgba(210,85,74,.12);color:#9E3027;font-size:13.5px}
`;

function Growth({ users, cases, now }) {
  const [mode, setMode] = useState("cases");
  const [hover, setHover] = useState(null);
  const months = useMemo(() => Array.from({ length: 6 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - 5 + i, 1)), [now]);
  const count = (list, m) => list.filter(x => { const d = new Date(x.created_at); return d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth(); }).length;
  const v = months.map(m => count(mode === "cases" ? cases : users, m));
  const W = 520, H = 190, pl = 10, pr = 10, pt = 14, pb = 24, cw = W - pl - pr, ch = H - pt - pb, mx = (Math.max(...v) || 1) * 1.15;
  const X = i => pl + i * cw / (v.length - 1), Y = x => pt + ch - (x / mx) * ch, p = v.map((x, i) => [X(i), Y(x)]);
  let d = `M${p[0][0]},${p[0][1]}`;
  for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], cx = (a[0] + b[0]) / 2; d += ` C${cx},${a[1]} ${cx},${b[1]} ${b[0]},${b[1]}`; }
  const total = v.reduce((a, b) => a + b, 0);
  const label = m => m.toLocaleDateString("en-GB", { month: "short" });
  return (
    <div className="db-gl db-card" data-growth>
      <div className="db-ch"><h3>Growth</h3>
        <div className="db-tog">
          <button type="button" aria-pressed={mode === "cases"} data-growth-mode="cases" onClick={() => setMode("cases")}>New cases</button>
          <button type="button" aria-pressed={mode === "users"} data-growth-mode="users" onClick={() => setMode("users")}>Sign-ups</button>
        </div></div>
      <div className="db-sub" data-growth-sub>{mode === "cases" ? `${plural(total, "case")} started` : `${plural(total, "account")} created`} · last 6 months</div>
      <div className="db-lc" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${mode === "cases" ? "New cases" : "Sign-ups"} per month`}>
          <defs><linearGradient id="db-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#13998B" stopOpacity=".25" /><stop offset="1" stopColor="#13998B" stopOpacity="0" /></linearGradient></defs>
          <path d={`${d} L${p.at(-1)[0]},${pt + ch} L${p[0][0]},${pt + ch} Z`} fill="url(#db-area)" />
          <path d={d} fill="none" stroke="var(--lc)" strokeWidth="2.4" />
          {months.map((m, i) => <text key={i} x={X(i)} y={H - 4} textAnchor={i === 0 ? "start" : i === months.length - 1 ? "end" : "middle"} fontSize="12" fill="var(--mu)">{label(m)}</text>)}
          {hover != null && <circle cx={p[hover][0]} cy={p[hover][1]} r="5" fill="#fff" stroke="var(--lc)" strokeWidth="2.4" />}
          {months.map((m, i) => <rect key={`h${i}`} x={X(i) - cw / 12} y={0} width={cw / 6} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />)}
        </svg>
        {hover != null && <div className="db-tip" style={{ left: `${p[hover][0] / W * 100}%`, top: `${p[hover][1] / H * 100}%` }}>
          {months[hover].toLocaleDateString("en-GB", { month: "short", year: "numeric" })}: {mode === "cases" ? plural(v[hover], "new case") : plural(v[hover], "sign-up")}</div>}
      </div>
    </div>
  );
}

function Calendar({ events, now }) {
  const [ym, setYm] = useState([now.getFullYear(), now.getMonth()]);
  const [appts, setAppts] = useState({});
  const [sel, setSel] = useState(null);
  const key = `${ym[0]}-${String(ym[1] + 1).padStart(2, "0")}`;
  useEffect(() => {
    let live = true; setAppts({}); setSel(null);
    adminAppointmentsPerDay(key).then(r => { if (live && r?.data?.days) setAppts(r.data.days); });
    return () => { live = false; };
  }, [key]);
  const first = new Date(ym[0], ym[1], 1), n = new Date(ym[0], ym[1] + 1, 0).getDate(), off = (first.getDay() + 6) % 7, today = ymd(now);
  const dayEv = k => ({ ...(events[k] || {}), ...(appts[k] ? { appt: appts[k] } : {}) });
  const WORD = { case: ["new case", "new cases"], user: ["new account", "new accounts"], appt: ["appointment", "appointments"], pay: ["fee request", "fee requests"] };
  const move = s => setYm(([y, m]) => { const d = new Date(y, m + s, 1); return [d.getFullYear(), d.getMonth()]; });
  return (
    <div className="db-gl db-cal" data-calendar>
      <div className="db-ch"><h3 data-cal-month>{first.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h3><span style={{ flex: 1 }} />
        <button type="button" className="db-nb" aria-label="Previous month" data-cal-prev onClick={() => move(-1)}>‹</button>
        <button type="button" className="db-nb" aria-label="Next month" data-cal-next onClick={() => move(1)}>›</button></div>
      <div className="db-dw">{["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map(d => <span key={d}>{d}</span>)}</div>
      <div className="db-days">
        {Array.from({ length: off }, (_, i) => <span key={`o${i}`} />)}
        {Array.from({ length: n }, (_, i) => {
          const k = `${key}-${String(i + 1).padStart(2, "0")}`, has = Object.keys(dayEv(k)).length > 0;
          return <button type="button" key={k} data-day={k} disabled={!has} className={`db-d${has ? " has" : ""}${k === today ? " today" : ""}${sel === k ? " sel" : ""}`} onClick={() => setSel(k)}>{i + 1}</button>;
        })}
      </div>
      <div className="db-info" data-cal-info>{sel
        ? <><b>{new Date(sel).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}:</b> {Object.entries(dayEv(sel)).map(([k, c]) => `${c} ${WORD[k][c === 1 ? 0 : 1]}`).join(" · ")}</>
        : "A dot means something happened that day. Click it."}</div>
    </div>
  );
}

export const Dashboard = ({ nav, go: goWith, user }) => {
  const [a, setA] = useState(null);
  const [reports, setReports] = useState(0);
  const [users, setUsers] = useState([]);
  const [cases, setCases] = useState([]);
  const [staleTotal, setStaleTotal] = useState(null);
  const [lawyers, setLawyers] = useState([]);
  const [payments, setPayments] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [tick, setTick] = useState(0);
  const now = useMemo(() => new Date(), [tick]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    setLoadError(null);
    adminGetAnalytics().then(r => { if (!live) return; if (r?.data) setA(r.data); else setLoadError(r?.error?.message || "Could not load the overview."); });
    listOpenDisputes({ page: 1, page_size: 1 }).then(r => live && setReports(r?.data?.total ?? 0));
    adminListUsers({ page: 1, pageSize: 100 }).then(r => live && setUsers(r?.data?.items || []));
    adminListCases({ page: 1, pageSize: 100 }).then(r => live && setCases(r?.data?.items || []));
    // The server's count, as Case tracking shows it (not the first 100 rows).
    adminListCases({ page: 1, pageSize: 1, stale: true }).then(r => live && setStaleTotal(r?.error ? null : (r?.data?.total ?? 0)));
    adminListLawyers().then(r => live && setLawyers(Array.isArray(r?.data) ? r.data : []));
    adminListPayments({ days: 0 }).then(r => live && setPayments(r?.data?.items || []));
    return () => { live = false; };
  }, [tick]);

  // The app's `go` carries a filter to the page it opens ("not moving" cases).
  const go = (id, args = null) => (goWith ? goWith(id, args) : nav?.(id, args));
  const roles = a?.users_by_role || {};
  const byStatus = a?.cases_by_status || {};
  const pendingKYC = a?.pending_kyc ?? 0;
  const waitingLawyer = byStatus.pending_lawyer ?? 0;
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const newUsers = users.filter(u => new Date(u.created_at) >= monthStart).length;
  const newCases = cases.filter(c => new Date(c.created_at) >= monthStart).length;
  const active = ACTIVE.reduce((s, k) => s + (byStatus[k] || 0), 0);
  const yearAgo = new Date(+now - 365 * DAY);
  const paidYear = payments.filter(p => p.status === "paid" && p.paid_at && new Date(p.paid_at) >= yearAgo);
  const collected = paidYear.reduce((s, p) => s + (p.amount || 0), 0);
  const people = lawyers.filter(l => l.kyc_state !== "closed");
  const verified = people.filter(l => l.kyc_state === "verified").length;
  const pct = people.length ? Math.round(verified / people.length * 100) : 0;
  const stale = cases.filter(c => ACTIVE.includes(c.status) && (now - new Date(c.updated_at || c.created_at)) > 30 * DAY);
  const staleCount = staleTotal ?? stale.length;
  const oldestStale = stale.length ? Math.max(...stale.map(c => Math.floor((now - new Date(c.updated_at || c.created_at)) / DAY))) : 0;
  const noKyc = lawyers.filter(l => l.kyc_state === "not_submitted").length;

  // Only real, countable work, oldest kind first. Nothing waiting = a calm line.
  const attention = [
    ...(pendingKYC > 0 ? [{ label: `${pendingKYC} KYC pending`, hint: "Lawyers waiting for their documents to be checked", go: "kyc", c: "#D9A13B" }] : []),
    ...(reports > 0 ? [{ label: `${plural(reports, "appointment report")} waiting`, hint: "A client disputes how an appointment was recorded", go: "disputes", c: "#D2554A" }] : []),
    ...(waitingLawyer > 0 ? [{ label: `${plural(waitingLawyer, "case")} waiting for a lawyer`, hint: "The client has not hired anyone yet", go: "cases", args: { status: "pending_lawyer" }, c: "#D9A13B" }] : []),
    ...(staleCount > 0 ? [{ label: `${plural(staleCount, "case")} not moving`, hint: `No update for 30+ days${oldestStale ? ` · oldest ${oldestStale} days` : ""}`, go: "cases", args: { stale: true }, c: "#D2554A" }] : []),
    ...(noKyc > 0 ? [{ label: `${plural(noKyc, "lawyer")} ${noKyc === 1 ? "has" : "have"} not sent KYC`, hint: "They cannot be verified until they upload documents", go: "lawyers", c: "#13998B" }] : []),
  ];

  // Recent activity from what the admin APIs already return.
  const activity = useMemo(() => {
    const ev = [
      ...users.filter(u => u.created_at).map(u => ({ at: u.created_at, icon: IC.user, title: `New ${ROLE[u.role] || "user"} account`, sub: u.full_name || "—", chip: u.is_closed ? ["Deleted", "gray"] : u.role === "admin" ? ["Admin", "info"] : ["Active", "ok"] })),
      ...cases.filter(c => c.created_at).map(c => ({ at: c.created_at, icon: IC.briefcase, title: `New ${c.case_type || ""} case started`.replace("  ", " "), sub: c.client_name ? `by ${c.client_name}` : (c.title || ""), chip: [{ draft: "Draft", open: "Open", in_progress: "In progress", pending_lawyer: "Waiting", closed: "Closed", dismissed: "Dismissed" }[c.status] || c.status, c.status === "draft" ? "gray" : "info"] })),
      ...payments.map(p => ({ at: p.status === "paid" && p.paid_at ? p.paid_at : p.created_at, icon: IC.card,
        title: p.status === "paid" ? `Fee of PKR ${pk(p.amount)} paid` : `Fee of PKR ${pk(p.amount)} asked`,
        sub: `${p.payer_name || "—"} → ${p.payee_name || "—"}`, chip: p.status === "paid" ? ["Paid", "ok"] : p.status === "waiting" ? ["Waiting", "warn"] : [p.status.charAt(0).toUpperCase() + p.status.slice(1), "warn"] })),
    ];
    return ev.sort((x, y) => new Date(y.at) - new Date(x.at)).slice(0, 5);
  }, [users, cases, payments]);

  const events = useMemo(() => {
    const out = {};
    const add = (d, k) => { if (!d) return; const key = ymd(d); out[key] = out[key] || {}; out[key][k] = (out[key][k] || 0) + 1; };
    cases.forEach(c => add(c.created_at, "case"));
    users.forEach(u => add(u.created_at, "user"));
    payments.forEach(p => add(p.created_at, "pay"));
    return out;
  }, [cases, users, payments]);

  const STATUS = [["Draft", byStatus.draft || 0], ["Waiting", waitingLawyer], ["Open", byStatus.open || 0], ["In progress", byStatus.in_progress || 0], ["Closed", (byStatus.closed || 0) + (byStatus.dismissed || 0)]];
  const smax = Math.max(1, ...STATUS.map(s => s[1]));
  const C = 2 * Math.PI * 22;
  const num = v => (a ? v : "…");

  return (
    <div className="db" data-dashboard>
      <style>{CSS}</style>
      <div className="db-col">
        <div className="db-gl db-head">
          <div><h1>Dashboard</h1><p>Welcome, {user?.full_name || "Admin"}</p></div>
          <span style={{ flex: 1 }} />
          <span className="db-date">{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>
          <button type="button" className="db-rb" aria-label="Refresh" title="Refresh" data-dash-refresh onClick={() => setTick(t => t + 1)}><Ic d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" size={17} /></button>
        </div>
        {loadError && <div className="db-err" role="alert">{loadError}</div>}

        <div className="db-kpis">
          <button type="button" className="db-gl db-kpi" data-kpi="users" onClick={() => go("users")}>
            <div className="t">Users<span className="db-ic"><Ic d={IC.users} size={16} color="#fff" /></span></div>
            <div className="v">{num(a?.total_users ?? 0)}</div>
            <div className="s"><b>↗ +{newUsers}</b> this month · {roles.lawyer || 0} lawyers, {roles.client || 0} clients</div>
          </button>
          <button type="button" className="db-gl db-kpi" data-kpi="cases" onClick={() => go("cases")}>
            <div className="t">Cases<span className="db-ic"><Ic d={IC.briefcase} size={16} color="#fff" /></span></div>
            <div className="v">{num(a?.total_cases ?? 0)}</div>
            <div className="s"><b>{active} active</b> · {newCases} new this month</div>
          </button>
          <button type="button" className="db-gl db-kpi" data-kpi="payments" onClick={() => go("payments")}>
            <div className="t">Collected<span className="db-ic"><Ic d={IC.card} size={16} color="#fff" /></span></div>
            <div className="v" data-kpi-collected><small>PKR</small>{pk(collected)}</div>
            <div className="s">{plural(paidYear.length, "payment")} · last 12 months</div>
          </button>
          <button type="button" className="db-gl db-kpi" data-kpi="lawyers" onClick={() => go("lawyers")}>
            <div className="t">Lawyers verified</div>
            <div className="db-ringrow"><div className="v" style={{ margin: 0 }} data-kpi-verified>{verified}<small style={{ marginLeft: 4 }}>/ {people.length}</small></div>
              <div className="db-ring"><svg viewBox="0 0 54 54"><circle cx="27" cy="27" r="22" fill="none" stroke="var(--ln)" strokeWidth="5" />
                <circle cx="27" cy="27" r="22" fill="none" stroke="var(--tl)" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${C * pct / 100} ${C}`} transform="rotate(-90 27 27)" /></svg><b>{pct}%</b></div></div>
            <div className="s" style={{ color: pendingKYC ? "var(--db-warn,#8A5D0C)" : "var(--db-ok,#1E8A63)", fontWeight: 700 }}>{pendingKYC ? `${pendingKYC} waiting for review` : "KYC queue clear"}</div>
          </button>
        </div>

        <div className="db-row2">
          <Growth users={users} cases={cases} now={now} />
          <div className="db-gl db-card" data-status-bars>
            <div className="db-ch"><h3>Cases by status</h3></div><div className="db-sub">All {a?.total_cases ?? 0} cases, where each one stands</div>
            <div className="db-bars">{STATUS.map(([l, v], i) => (
              <button type="button" key={l} className="db-bar" title={`${l}: ${v}`} data-status-bar={l} onClick={() => go("cases")}>
                <span>{v}</span><i style={{ height: `${Math.max(v / smax * 82, 2)}%`, background: i % 2 ? "var(--b2)" : "var(--b1)" }} /></button>))}</div>
            <div className="db-bl">{STATUS.map(([l]) => <span key={l}>{l}</span>)}</div>
          </div>
        </div>

        <div className="db-gl db-card" data-activity>
          <div className="db-ch"><h3>Recent activity</h3><span className="db-sub" style={{ margin: "0 0 0 auto" }}>From users, cases and payments</span></div>
          {activity.length === 0 ? <div className="db-sub" style={{ padding: "12px 0" }}>Nothing yet.</div> : activity.map((e, i) => (
            <div className="db-ai" key={i}>
              <span className="dot"><Ic d={e.icon} size={16} color="#fff" /></span>
              <div style={{ minWidth: 0 }}><b>{e.title}</b><small>{e.sub}</small><span className={`db-chip ${e.chip[1]}`}>{e.chip[0]}</span></div>
              <time dateTime={new Date(e.at).toISOString()}>{ago(e.at, now)}</time>
            </div>))}
        </div>
      </div>

      <div className="db-col">
        <Calendar events={events} now={now} />
        <div className="db-up" data-attention>
          <h3>Needs your decision</h3>
          <div className="db-uc">
            {attention.length === 0
              ? <div className="db-clear">Nothing needs attention right now.</div>
              : attention.map(x => (
                <button type="button" key={x.label} className="db-u" style={{ "--c": x.c }} data-attention-go={x.go} onClick={() => go(x.go, x.args || null)}>
                  <b data-attention-label>{x.label}</b><small>{x.hint}</small></button>))}
          </div>
        </div>
        <div className="db-pro" data-reports-card>
          <div className="pi"><Ic d={IC.flag} size={18} color="#fff" /></div>
          <h3>Appointment reports</h3><div className="big">{reports} open</div>
          <p>{reports ? "A client says a no-show or outcome is wrong. It waits for your decision." : "When a client says a no-show or outcome is wrong, it waits here for you."}</p>
          <button type="button" onClick={() => go("disputes")}>Open reports</button>
        </div>
      </div>
    </div>
  );
};
