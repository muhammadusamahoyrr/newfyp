'use client';
// Admin dashboard (2026-12-09: laid out like the lawyer dashboard, approved
// preview). Sections, numbered as the lawyer's are:
//   1. Key metrics  (users, cases, money collected, lawyers verified)
//   2. Cases        (one card per status; each opens Case tracking filtered)
//   3. Growth + Needs your decision (only real, countable work)
//   4. Recent activity
// A Ctrl K search at the top jumps to any admin page or tab. The calendar and
// the appointment-reports card left (reports stay in Needs your decision).
// Built from the existing admin APIs only.
import { useEffect, useMemo, useRef, useState } from "react";
import { Ic } from "./components.jsx";
import { IC } from "./icons.js";
import {
  adminGetAnalytics, listOpenDisputes, adminListUsers, adminListCases,
  adminListLawyers, adminListPayments,
} from "@/lib/api.js";

const DAY = 864e5;
const ACTIVE = ["open", "in_progress", "pending_lawyer"];
const ROLE = { lawyer: "lawyer", client: "client", admin: "admin" };
const pk = n => Math.round(n || 0).toLocaleString("en-PK");
const ago = (d, now) => {
  const days = Math.floor((now - new Date(d)) / DAY);
  if (days <= 0) { const h = Math.floor((now - new Date(d)) / 36e5); return h <= 0 ? "just now" : `${h} hour${h === 1 ? "" : "s"} ago`; }
  return `${days} day${days === 1 ? "" : "s"} ago`;
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const CSS = `
.db{display:grid;gap:22px;color:var(--ak-ink);max-width:1240px}
.db-head{display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap}
.db-head h1{margin:0;font-size:30px;font-weight:800;color:var(--ak-ink);letter-spacing:-.01em;line-height:1.15;font-family:inherit !important}
.db-head p{margin:4px 0 0;color:var(--ak-muted);font-size:14.5px}
.db-tools{margin-left:auto;display:flex;align-items:center;gap:8px}
.db-search{position:relative}
.db-search label{display:flex;align-items:center;gap:8px;width:300px;height:40px;padding:0 10px 0 12px;border-radius:12px;background:var(--ak-card);border:1px solid var(--ak-line-hi);color:var(--ak-muted)}
.db-search label:focus-within{border-color:var(--ak-brand)}
.db-search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--ak-ink);font:inherit;font-size:14px}
.db-search kbd{font:600 11px "JetBrains Mono",monospace;padding:2px 6px;border-radius:6px;background:var(--ak-fill);color:var(--ak-muted)}
.db-results{position:absolute;top:calc(100% + 6px);left:0;right:0;z-index:30;padding:6px;border-radius:12px;background:var(--ak-pop);border:1px solid var(--ak-line-hi);box-shadow:0 18px 40px -14px rgba(0,0,0,.45)}
.db-results button{display:flex;justify-content:space-between;width:100%;height:36px;padding:0 10px;border:0;border-radius:8px;background:transparent;color:var(--ak-ink);font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;text-align:left}
.db-results button small{color:var(--ak-faint);font-weight:500}
.db-results button[aria-selected="true"],.db-results button:hover{background:var(--ak-fill-h)}
.db-results .none{padding:10px;color:var(--ak-muted);font-size:13px}
.db-rb{width:40px;height:40px;border-radius:12px;border:1px solid var(--ak-line-hi);background:var(--ak-card);color:var(--ak-ink);display:grid;place-items:center;cursor:pointer}
.db-rb:hover{background:var(--ak-fill-h)}
.db-sec{display:grid;gap:12px;min-width:0}
.db-sec>h2{margin:0;font-size:19px;font-weight:700;color:var(--ak-ink);display:flex;align-items:baseline;gap:9px}
.db-sec>h2 .n{color:var(--ak-faint);font-weight:600;margin-right:-4px}
.db-sec>h2 small{margin-left:4px;font-size:13px;font-weight:500;color:var(--ak-muted)}
.db-card{border-radius:16px;background:var(--ak-card);border:1px solid var(--ak-line);min-width:0}
.db-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
.db-kpi{padding:16px 18px;cursor:pointer;text-align:left;font:inherit;color:inherit;transition:transform .15s,border-color .15s}
.db-kpi:hover{transform:translateY(-2px);border-color:var(--ak-line-hi)}
.db-kpi .t{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--ak-muted);font-weight:700}
.db-ic{width:34px;height:34px;border-radius:10px;background:var(--ak-mint);color:var(--ak-on-mint);display:grid;place-items:center;flex:none}
.db-kpi .v{font-size:28px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--ak-ink);margin-top:10px;letter-spacing:-.01em}.db-kpi .v small{font-size:13px;color:var(--ak-faint);margin-right:4px}
.db-kpi .s{font-size:12.5px;color:var(--ak-muted);margin-top:4px}.db-kpi .s b{color:var(--ak-brand);font-weight:700}
.db-ringrow{display:flex;align-items:center;justify-content:space-between;margin-top:6px}
.db-ring{width:54px;height:54px;border-radius:50%;display:grid;place-items:center;position:relative}
.db-ring svg{position:absolute;inset:0}.db-ring b{font-size:12px;color:var(--ak-brand)}
.db-status{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px}
.db-st{display:flex;flex-direction:column;gap:6px;padding:14px 16px;text-align:left;font:inherit;color:inherit;cursor:pointer;transition:transform .15s,border-color .15s}
.db-st:hover{border-color:var(--ak-line-hi)}
.db-st:hover{transform:translateY(-2px)}
.db-st span{display:flex;align-items:center;gap:7px;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;font-weight:700;color:var(--ak-muted)}
.db-st span i{width:8px;height:8px;border-radius:50%;background:var(--c)}
.db-st b{font-size:28px;font-weight:700;color:var(--ak-ink);font-variant-numeric:tabular-nums}
.db-st small{font-size:12px;color:var(--ak-faint)}
.db-row2{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:16px;align-items:start}
.db-pad{padding:16px 18px}
.db-ch{display:flex;align-items:center;gap:8px}.db-ch h3{margin:0;font-size:16px;font-weight:700;color:var(--ak-ink)}
.db-sub{font-size:12.5px;color:var(--ak-faint);margin-top:2px}
.db-tog{display:flex;gap:2px;background:var(--ak-fill);border-radius:999px;padding:3px;margin-left:auto}
.db-tog button{height:26px;padding:0 11px;border:0;border-radius:999px;background:transparent;font:inherit;font-size:12px;font-weight:700;color:var(--ak-muted);cursor:pointer}
.db-tog button[aria-pressed="true"]{background:var(--ak-mint);color:var(--ak-on-mint)}
.db-lc{position:relative}.db-lc svg{width:100%;height:200px;display:block}
.db-tip{position:absolute;pointer-events:none;background:var(--ak-pop);border:1px solid var(--ak-line-hi);color:var(--ak-ink);font-size:12px;padding:6px 9px;border-radius:9px;white-space:nowrap;transform:translate(-50%,-115%);z-index:3}
.db-uc{display:grid;gap:10px;margin-top:12px}
.db-u{display:block;width:100%;text-align:left;font:inherit;color:inherit;padding:12px 14px;border-radius:12px;background:var(--ak-fill);border:0;border-left:4px solid var(--c);cursor:pointer;transition:transform .15s}
.db-u:hover{transform:translateX(2px);background:var(--ak-fill-h)}.db-u b{display:block;font-size:14px;color:var(--ak-ink)}.db-u small{font-size:12.5px;color:var(--ak-muted)}
.db-clear{padding:12px 14px;border-radius:12px;background:var(--ak-fill);border-left:4px solid var(--ak-brand);font-size:13.5px;color:var(--ak-muted)}
.db-ai{display:flex;align-items:center;gap:12px;padding:11px 0;border-bottom:1px solid var(--ak-line)}.db-ai:last-child{border-bottom:0}
.db-ai .dot{width:36px;height:36px;border-radius:50%;background:var(--ak-fill-h);color:var(--ak-ink);display:grid;place-items:center;flex:none}
.db-ai b{display:block;font-size:14px;color:var(--ak-ink);font-weight:600}.db-ai small{font-size:12.5px;color:var(--ak-faint)}.db-ai time{margin-left:auto;font-size:12px;color:var(--ak-muted);white-space:nowrap}
.db-chip{display:inline-block;margin-left:8px;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px}
.db-chip.ok{background:color-mix(in srgb,var(--ak-brand) 18%,transparent);color:var(--ak-brand)}
.db-chip.warn{background:color-mix(in srgb,var(--ak-gold) 20%,transparent);color:var(--ak-gold)}
.db-chip.info{background:color-mix(in srgb,var(--ak-blue) 20%,transparent);color:var(--ak-blue)}
.db-chip.gray{background:var(--ak-fill);color:var(--ak-muted)}
.db-err{padding:12px 16px;border-radius:12px;background:color-mix(in srgb,var(--ak-red) 14%,transparent);color:var(--ak-red);font-size:13.5px}
@media (max-width:1180px){.db-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.db-status{grid-template-columns:repeat(3,minmax(0,1fr))}.db-row2{grid-template-columns:1fr}}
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
    <div className="db-card db-pad" data-growth>
      <div className="db-ch"><h3>Per month</h3>
        <div className="db-tog">
          <button type="button" aria-pressed={mode === "cases"} data-growth-mode="cases" onClick={() => setMode("cases")}>New cases</button>
          <button type="button" aria-pressed={mode === "users"} data-growth-mode="users" onClick={() => setMode("users")}>Sign-ups</button>
        </div></div>
      <div className="db-sub" data-growth-sub>{mode === "cases" ? `${plural(total, "case")} started` : `${plural(total, "account")} created`} · last 6 months</div>
      <div className="db-lc" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${mode === "cases" ? "New cases" : "Sign-ups"} per month`}>
          <defs><linearGradient id="db-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--ak-brand)" stopOpacity=".28" /><stop offset="1" stopColor="var(--ak-brand)" stopOpacity="0" /></linearGradient></defs>
          <path d={`${d} L${p.at(-1)[0]},${pt + ch} L${p[0][0]},${pt + ch} Z`} fill="url(#db-area)" />
          <path d={d} fill="none" stroke="var(--ak-brand)" strokeWidth="2.4" />
          {months.map((m, i) => <text key={i} x={X(i)} y={H - 4} textAnchor={i === 0 ? "start" : i === months.length - 1 ? "end" : "middle"} fontSize="12" fill="var(--ak-muted)">{label(m)}</text>)}
          {hover != null && <circle cx={p[hover][0]} cy={p[hover][1]} r="5" fill="var(--ak-card)" stroke="var(--ak-brand)" strokeWidth="2.4" />}
          {months.map((m, i) => <rect key={`h${i}`} x={X(i) - cw / 12} y={0} width={cw / 6} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />)}
        </svg>
        {hover != null && <div className="db-tip" style={{ left: `${p[hover][0] / W * 100}%`, top: `${p[hover][1] / H * 100}%` }}>
          {months[hover].toLocaleDateString("en-GB", { month: "short", year: "numeric" })}: {mode === "cases" ? plural(v[hover], "new case") : plural(v[hover], "sign-up")}</div>}
      </div>
    </div>
  );
}

// Every place the search can open: pages, and tabs inside Users / System settings.
const DESTINATIONS = [
  ["Dashboard", "dashboard"], ["Users", "users"], ["Lawyers", "users", { tab: "lawyer" }, "Users"], ["Clients", "users", { tab: "client" }, "Users"],
  ["Admins", "users", { tab: "admin" }, "Users"], ["KYC verification", "kyc"], ["Lawyer monitoring", "lawyers"], ["Case tracking", "cases"],
  ["Cases not moving", "cases", { stale: true }, "Case tracking"], ["Cases waiting for a lawyer", "cases", { status: "pending_lawyer" }, "Case tracking"],
  ["Payments", "payments"], ["Appointment reports", "disputes"], ["System settings", "system"],
  ["Sign-ups", "system", { tab: "signups" }, "System settings"], ["Announcement", "system", { tab: "announcement" }, "System settings"],
  ["AI chat limit", "system", { tab: "limit" }, "System settings"], ["Modules", "system", { tab: "modules" }, "System settings"],
  ["Templates", "system", { tab: "templates" }, "System settings"], ["Account", "account"],
];

function Search({ go }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const ref = useRef(null);
  useEffect(() => {
    const key = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); ref.current?.focus(); setOpen(true); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const t = q.trim().toLowerCase();
  const hits = DESTINATIONS.filter(([label, , , where]) => !t || label.toLowerCase().includes(t) || (where || "").toLowerCase().includes(t)).slice(0, 7);
  const pick = h => { setOpen(false); setQ(""); go(h[1], h[2] || null); };
  return (
    <div className="db-search" data-dash-search>
      <label>
        <Ic d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3" size={16} />
        <input ref={ref} value={q} placeholder="Search pages and settings" aria-label="Search admin pages" type="search" autoComplete="off" data-lpignore="true" data-1p-ignore="true" data-form-type="other"
          onChange={e => { setQ(e.target.value); setSel(0); setOpen(true); }} onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={e => {
            if (e.key === "ArrowDown") { e.preventDefault(); setSel(i => Math.min(i + 1, hits.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel(i => Math.max(i - 1, 0)); }
            else if (e.key === "Enter" && hits[sel]) pick(hits[sel]);
            else if (e.key === "Escape") { setOpen(false); e.currentTarget.blur(); }
          }} />
        <kbd>Ctrl K</kbd>
      </label>
      {open && (
        <div className="db-results" role="listbox">
          {hits.length === 0 ? <div className="none">Nothing matches “{q}”.</div> : hits.map((h, i) => (
            <button type="button" role="option" key={h[0]} aria-selected={i === sel} data-dash-hit={h[0]}
              onMouseDown={e => e.preventDefault()} onClick={() => pick(h)}>{h[0]}{h[3] && <small>{h[3]}</small>}</button>))}
        </div>
      )}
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
    // The last 12 months, as the Payments page reads them (2026-12-09): all
    // time was capped at the newest 2,000 rows and could undercount.
    adminListPayments({ days: 365 }).then(r => live && setPayments(r?.data?.items || []));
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
    ...(pendingKYC > 0 ? [{ label: `${pendingKYC} KYC pending`, hint: "Lawyers waiting for their documents to be checked", go: "kyc", c: "var(--ak-gold)" }] : []),
    ...(reports > 0 ? [{ label: `${plural(reports, "appointment report")} waiting`, hint: "A client disputes how an appointment was recorded", go: "disputes", c: "var(--ak-red)" }] : []),
    ...(waitingLawyer > 0 ? [{ label: `${plural(waitingLawyer, "case")} waiting for a lawyer`, hint: "The client has not hired anyone yet", go: "cases", args: { status: "pending_lawyer" }, c: "var(--ak-gold)" }] : []),
    ...(staleCount > 0 ? [{ label: `${plural(staleCount, "case")} not moving`, hint: `No update for 30+ days${oldestStale ? ` · oldest ${oldestStale} days` : ""}`, go: "cases", args: { stale: true }, c: "var(--ak-red)" }] : []),
    ...(noKyc > 0 ? [{ label: `${plural(noKyc, "lawyer")} ${noKyc === 1 ? "has" : "have"} not sent KYC`, hint: "They cannot be verified until they upload documents", go: "lawyers", c: "var(--ak-blue)" }] : []),
  ];

  // Recent activity from what the admin APIs already return.
  const activity = useMemo(() => {
    const ev = [
      ...users.filter(u => u.created_at).map(u => ({ at: u.created_at, icon: IC.user, title: `New ${ROLE[u.role] || "user"} account`, sub: u.full_name || "—", chip: u.is_closed ? ["Deleted", "gray"] : u.role === "admin" ? ["Admin", "info"] : ["Active", "ok"] })),
      ...cases.filter(c => c.created_at).map(c => ({ at: c.created_at, icon: IC.briefcase, title: `New ${c.case_type || ""} case started`.replace("  ", " "), sub: c.client_name ? `by ${c.client_name}` : (c.title || ""), chip: [{ draft: "Draft", open: "Open", in_progress: "In progress", pending_lawyer: "Waiting", closed: "Closed", dismissed: "Dismissed" }[c.status] || c.status, c.status === "draft" ? "gray" : "info"] })),
      ...payments.map(p => ({ at: p.status === "paid" && p.paid_at ? p.paid_at : p.created_at, icon: IC.card,
        title: `${p.kind === "subscription" ? "Lawyer plan" : "Fee"} of PKR ${pk(p.amount)} ${p.status === "paid" ? "paid" : "asked"}`,
        sub: `${p.payer_name || "—"} → ${p.payee_name || "—"}`, chip: p.status === "paid" ? ["Paid", "ok"] : p.status === "waiting" ? ["Waiting", "warn"] : [p.status.charAt(0).toUpperCase() + p.status.slice(1), "warn"] })),
    ];
    return ev.sort((x, y) => new Date(y.at) - new Date(x.at)).slice(0, 5);
  }, [users, cases, payments]);

  // One card per status, as the lawyer's My Cases boxes; each opens Case tracking filtered.
  const STATUS = [
    ["draft", "Draft", "Not sent yet", "var(--ak-faint)"],
    ["pending_lawyer", "Waiting", "No lawyer hired", "var(--ak-gold)"],
    ["open", "Open", "Lawyer hired", "var(--ak-blue)"],
    ["in_progress", "In progress", "Being worked on", "var(--ak-brand)"],
    ["closed", "Closed", "Finished", "var(--ak-violet)"],
    ["dismissed", "Dismissed", "Ended early", "var(--ak-red)"],
  ];
  const C = 2 * Math.PI * 22;
  const num = v => (a ? v : "…");

  return (
    <div className="db" data-dashboard>
      <style>{CSS}</style>
      <header className="db-head">
        <div><h1>Dashboard</h1><p>Welcome back, {user?.full_name || "Admin"}. Here’s what’s happening on the platform.</p></div>
        <div className="db-tools">
          <Search go={go} />
          <button type="button" className="db-rb" aria-label="Refresh" title="Refresh" data-dash-refresh onClick={() => setTick(t => t + 1)}><Ic d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" size={17} /></button>
        </div>
      </header>
      {loadError && <div className="db-err" role="alert">{loadError}</div>}

      <section className="db-sec" aria-labelledby="db-s1">
        <h2 id="db-s1"><span className="n">1.</span>Key metrics</h2>
        <div className="db-kpis">
          <button type="button" className="db-card db-kpi" data-kpi="users" onClick={() => go("users")}>
            <div className="t">Users<span className="db-ic"><Ic d={IC.users} size={16} /></span></div>
            <div className="v">{num(a?.total_users ?? 0)}</div>
            <div className="s"><b>↗ +{newUsers}</b> this month · {roles.lawyer || 0} lawyers, {roles.client || 0} clients</div>
          </button>
          <button type="button" className="db-card db-kpi" data-kpi="cases" onClick={() => go("cases")}>
            <div className="t">Cases<span className="db-ic"><Ic d={IC.briefcase} size={16} /></span></div>
            <div className="v">{num(a?.total_cases ?? 0)}</div>
            <div className="s"><b>{active} active</b> · {newCases} new this month</div>
          </button>
          <button type="button" className="db-card db-kpi" data-kpi="payments" onClick={() => go("payments")}>
            <div className="t">Collected<span className="db-ic"><Ic d={IC.card} size={16} /></span></div>
            <div className="v" data-kpi-collected><small>PKR</small>{pk(collected)}</div>
            <div className="s">{plural(paidYear.length, "payment")} · last 12 months</div>
          </button>
          <button type="button" className="db-card db-kpi" data-kpi="lawyers" onClick={() => go("lawyers")}>
            <div className="t">Lawyers verified</div>
            <div className="db-ringrow"><div className="v" style={{ margin: 0 }} data-kpi-verified>{verified}<small style={{ marginLeft: 4 }}>/ {people.length}</small></div>
              <div className="db-ring"><svg viewBox="0 0 54 54"><circle cx="27" cy="27" r="22" fill="none" stroke="var(--ak-fill-h)" strokeWidth="5" />
                <circle cx="27" cy="27" r="22" fill="none" stroke="var(--ak-brand)" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${C * pct / 100} ${C}`} transform="rotate(-90 27 27)" /></svg><b>{pct}%</b></div></div>
            <div className="s" style={{ color: pendingKYC ? "var(--ak-gold)" : "var(--ak-brand)", fontWeight: 700 }}>{pendingKYC ? `${pendingKYC} waiting for review` : "KYC queue clear"}</div>
          </button>
        </div>
      </section>

      <section className="db-sec" aria-labelledby="db-s2" data-status-bars>
        <h2 id="db-s2"><span className="n">2.</span>Cases<small>All {a?.total_cases ?? 0} cases, where each one stands</small></h2>
        <div className="db-status">
          {STATUS.map(([k, label, hint, c]) => (
            <button type="button" key={k} className="db-card db-st" style={{ "--c": c }} data-status-card={k} onClick={() => go("cases", { status: k })}>
              <span><i />{label}</span><b>{num(byStatus[k] || 0)}</b><small>{hint}</small>
            </button>))}
        </div>
      </section>

      <div className="db-row2">
        <section className="db-sec" aria-labelledby="db-s3">
          <h2 id="db-s3"><span className="n">3.</span>Growth</h2>
          <Growth users={users} cases={cases} now={now} />
        </section>
        <section className="db-sec" aria-labelledby="db-s3b" data-attention>
          <h2 id="db-s3b">Needs your decision</h2>
          <div className="db-card db-pad">
            <div className="db-sub" style={{ marginTop: 0 }}>Only work that is waiting for you</div>
            <div className="db-uc">
              {attention.length === 0
                ? <div className="db-clear">Nothing needs attention right now.</div>
                : attention.map(x => (
                  <button type="button" key={x.label} className="db-u" style={{ "--c": x.c }} data-attention-go={x.go} onClick={() => go(x.go, x.args || null)}>
                    <b data-attention-label>{x.label}</b><small>{x.hint}</small></button>))}
            </div>
          </div>
        </section>
      </div>

      <section className="db-sec" aria-labelledby="db-s4" data-activity>
        <h2 id="db-s4"><span className="n">4.</span>Recent activity<small>From users, cases and payments</small></h2>
        <div className="db-card db-pad">
          {activity.length === 0 ? <div className="db-sub" style={{ padding: "12px 0" }}>Nothing yet.</div> : activity.map((e, i) => (
            <div className="db-ai" key={i}>
              <span className="dot"><Ic d={e.icon} size={16} /></span>
              <div style={{ minWidth: 0 }}><b>{e.title}</b><small>{e.sub}</small><span className={`db-chip ${e.chip[1]}`}>{e.chip[0]}</span></div>
              <time dateTime={new Date(e.at).toISOString()}>{ago(e.at, now)}</time>
            </div>))}
        </div>
      </section>
    </div>
  );
};
