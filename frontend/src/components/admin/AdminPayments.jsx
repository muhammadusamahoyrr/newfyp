'use client';
// Payments (2026-12-05, preview v18, laid out like the user's reference): the
// total collected, what the platform earned, paid vs not-paid per period with
// a trend line, and every transaction. View only: an admin cannot refund,
// cancel or move money; receipts are the same PDF the client gets.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Ic } from "./components.jsx";
import { IC } from "./icons.js";
import { Toast } from "./adminKit.jsx";
import { adminListPayments, adminDownloadPaymentReceipt, adminRecordRefund, adminClearPaymentReview } from "@/lib/api.js";

const DAY = 864e5;
const PERIODS = [[30, "Last 30 days"], [91, "Last 3 months"], [365, "Last 12 months"], [0, "All time"]];
const TYPE = { professional_fee: "Professional fee", peshi_fee: "Peshi fee", subscription: "Lawyer plan" };
const ST = { paid: "Paid", waiting: "Waiting", expired: "Expired", failed: "Failed", refunded: "Refunded", cancelled: "Cancelled" };
const PER = 8;
const STILL_OWED = new Set(["waiting", "failed"]);
const GREEN = "#6DBBA2", ORANGE = "#F7AE97", TREND = "#9CCFBE";

const pk = n => (n == null ? "—" : Math.round(n).toLocaleString("en-PK"));
// Pakistan time (2026-12-09), the same day the receipt shows.
const day = d => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" }) : "—");
const typeOf = p => TYPE[p.purpose] || (p.kind === "subscription" ? "Lawyer plan" : "Fee");
const isPlan = p => p.kind === "subscription";
// A cell starting with = + - @ (or a tab/CR) runs as a formula in Excel even
// when quoted, and names/titles are user input: it is prefixed with ' (2026-12-09).
const cell = v => { const s = String(v ?? ""); return typeof v === "number" ? s : /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; };
const csvText = rows => rows.map(r => r.map(v => `"${cell(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
function saveCsv(name, rows) {
  const head = ["Payment ID", "Asked", "Paid", "From", "To", "Case", "Type", "Amount PKR", "Platform fee PKR", "Lawyer gets PKR", "Status", "Needs review"];
  const body = rows.map(p => [p.id, day(p.created_at), day(p.paid_at), p.payer_name, p.payee_name, p.case_title || "", typeOf(p), p.amount,
    p.platform_fee ?? "", isPlan(p) ? "" : (p.net_to_payee ?? ""), ST[p.status] || p.status, p.needs_review ? "Yes" : ""]);
  // UTF-8 with a BOM, so Excel shows Urdu names and titles (2026-12-09).
  const url = URL.createObjectURL(new Blob(["\uFEFF" + csvText([head, ...body])], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const CSS = `
.py-head{display:flex;align-items:flex-start;gap:14px}
.py-crumb{margin:0;font-size:22px;font-weight:700;letter-spacing:-.01em;color:var(--ak-ink)}.py-crumb span{color:var(--ak-faint);font-weight:600}
.py-total{font-size:26px;font-weight:800;margin-top:6px;letter-spacing:-.01em}.py-est{font-size:12.5px;color:var(--ak-muted);margin-top:2px}
.py-bar{display:flex;align-items:center;gap:10px;margin-top:16px;flex-wrap:wrap}
.py-fld{display:flex;align-items:center;gap:8px;height:36px;padding:0 12px;border:1px solid var(--ak-line);border-radius:10px;background:var(--ak-card);color:var(--ak-faint);font-size:13.5px}
.py-fld input{border:0;outline:0;background:transparent;font:inherit;font-size:13.5px;width:215px;color:var(--ak-ink)}
.py-fld select{border:0;outline:0;background:transparent;font:inherit;font-size:13.5px;color:var(--ak-dim);cursor:pointer}
.py-fld select option{color:#1E1C21}
.py-top{display:grid;grid-template-columns:320px minmax(0,1fr);gap:16px;margin-top:16px}
@media (max-width:1100px){.py-top{grid-template-columns:1fr}}
.py-card{background:var(--ak-card);border:1px solid var(--ak-line);border-radius:16px;min-width:0}
.py-bal{display:flex;flex-direction:column}.py-bal .in{padding:16px 18px}
.py-bal h3{margin:0;font-size:17px;font-weight:700;display:flex;align-items:center;gap:6px}
.py-bal .big{display:flex;align-items:center;gap:12px;margin-top:14px}
.py-bal .cur{width:44px;height:44px;border-radius:50%;background:var(--ak-mint);color:var(--ak-on-mint);display:grid;place-items:center;font-weight:800;font-size:12px;flex:none}
.py-bal .amt{font-size:34px;font-weight:800;letter-spacing:-.02em;line-height:1}
.py-bal .lbl{font-size:13.5px;color:var(--ak-dim);margin:6px 0 0 56px}
.py-bal .acts{margin-top:auto;display:flex;gap:8px;padding:12px 18px;border-top:1px solid var(--ak-line);background:var(--ak-card-hi);border-radius:0 0 16px 16px}
.py-btn{height:36px;padding:0 14px;border-radius:10px;font:inherit;font-weight:700;font-size:13.5px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:7px;white-space:nowrap;border:1px solid var(--ak-line);background:var(--ak-card);color:var(--ak-ink)}
.py-btn.mint{background:var(--ak-mint);color:var(--ak-on-mint);border:0}.py-btn.dark{background:var(--ak-ink);color:var(--ak-pop);border:0}.py-btn[disabled]{opacity:.45;cursor:not-allowed}
.py-bal .acts .py-btn{flex:1}
.py-flow{display:grid;grid-template-columns:150px minmax(0,1fr);gap:16px;padding:16px 18px}
.py-io{display:grid;gap:12px;align-content:center}
.py-io>div{border:1px solid var(--ak-line);border-radius:12px;padding:12px;display:flex;gap:10px;align-items:center}
.py-io i{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;flex:none}
.py-io span{display:block;font-size:12px;color:var(--ak-muted)}.py-io b{font-size:15.5px}
.py-chart{position:relative}.py-chart svg{width:100%;height:220px;display:block}
.py-tip{position:absolute;pointer-events:none;background:#1E1C21;color:#fff;font-size:12px;padding:7px 10px;border-radius:9px;white-space:nowrap;transform:translate(-50%,-108%);z-index:3;line-height:1.55}
.py-tip i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px}
.py-th{display:flex;align-items:center;gap:10px;padding:16px 18px}.py-th h3{margin:0;font-size:18px;font-weight:700}
.py-pills{display:flex;gap:6px;padding:0 18px 12px;flex-wrap:wrap}
.py-pills button{height:28px;padding:0 12px;border-radius:999px;border:1px solid var(--ak-line);background:var(--ak-card);font:inherit;font-weight:700;font-size:12px;cursor:pointer;color:var(--ak-dim)}
.py-pills button[aria-pressed="true"]{background:var(--ak-mint);color:var(--ak-on-mint);border-color:transparent}.py-pills button b{margin-left:5px;opacity:.7}
.py-tw{overflow-x:auto}
.py-tr{display:grid;grid-template-columns:30px 118px 104px 124px minmax(200px,1.6fr) 124px 100px;gap:12px;align-items:center;padding:0 18px;min-height:52px;border-top:1px solid var(--ak-line);font-size:13.5px;min-width:900px}
.py-tr.h{min-height:40px;background:var(--ak-card-hi);font-size:12.5px;font-weight:700;color:var(--ak-dim)}
.py-tr:not(.h):hover{background:var(--ak-card-hi)}.py-tr>*{min-width:0}.py-tr input{width:15px;height:15px;accent-color:#0E8A5F}
.py-ell{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;line-height:1.35}
.py-st{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:7px;font-size:12px;font-weight:700;border:1px solid}
.py-st::before{content:"";width:5px;height:5px;border-radius:50%;background:currentColor}
.py-st.paid{color:#1E8A63;background:rgba(30,138,99,.1);border-color:rgba(30,138,99,.3)}
.py-st.waiting{color:#D4572E;background:rgba(212,87,46,.1);border-color:rgba(212,87,46,.3)}
/* Dark (2026-12-13): the light-mode greens/oranges were unreadable on the dark rows. */
[data-admin-app][data-mode="dark"] .py-st.paid{color:var(--ak-brand);background:color-mix(in srgb,var(--ak-brand) 14%,transparent);border-color:color-mix(in srgb,var(--ak-brand) 35%,transparent)}
[data-admin-app][data-mode="dark"] .py-st.waiting{color:var(--ak-gold);background:color-mix(in srgb,var(--ak-gold) 14%,transparent);border-color:color-mix(in srgb,var(--ak-gold) 35%,transparent)}
.py-st.failed{color:var(--ak-red);background:color-mix(in srgb,var(--ak-red) 10%,transparent);border-color:color-mix(in srgb,var(--ak-red) 30%,transparent)}
.py-st.expired,.py-st.cancelled{color:var(--ak-muted);background:var(--ak-fill);border-color:var(--ak-line)}
.py-st.refunded{color:var(--ak-blue);background:color-mix(in srgb,var(--ak-blue) 10%,transparent);border-color:color-mix(in srgb,var(--ak-blue) 30%,transparent)}
.py-act{display:flex;gap:4px;justify-content:flex-end}
.py-act button{width:30px;height:30px;border:0;border-radius:8px;background:transparent;color:var(--ak-muted);cursor:pointer;display:grid;place-items:center}
.py-act button:hover{background:var(--ak-fill-h);color:var(--ak-ink)}.py-act button[disabled]{opacity:.3;cursor:not-allowed}
.py-tf{display:flex;align-items:center;gap:10px;padding:10px 18px;border-top:1px solid var(--ak-line);font-size:12.5px;color:var(--ak-muted)}
.py-pg{width:28px;height:28px;border-radius:8px;border:1px solid var(--ak-line);background:var(--ak-card);color:var(--ak-ink);cursor:pointer}.py-pg[disabled]{opacity:.4;cursor:not-allowed}
.py-empty{padding:22px;text-align:center;color:var(--ak-muted);font-size:13px}
.py-dr{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:min(560px,calc(100% - 40px));max-height:88vh;border-radius:18px;border:1px solid var(--ak-line-hi);background:var(--ak-pop);color:var(--ak-ink);box-shadow:0 30px 80px -24px rgba(5,30,30,.55);display:flex;flex-direction:column;overflow:hidden;z-index:991}
.py-dr-h{display:flex;align-items:flex-start;gap:10px;padding:14px 18px;border-bottom:1px solid var(--ak-line)}.py-dr-h h3{margin:0;font-size:17px}.py-dr-h p{margin:2px 0 0;color:var(--ak-muted);font-size:12.5px}
.py-x{margin-left:auto;width:32px;height:32px;border-radius:50%;border:0;background:var(--ak-fill-h);color:var(--ak-ink);cursor:pointer;display:grid;place-items:center;flex:none}
.py-dr-b{flex:1;overflow:auto;padding:14px 18px;display:grid;gap:12px;align-content:start}
.py-damt{font-size:28px;font-weight:800}.py-damt small{font-size:14px;color:var(--ak-muted);margin-right:5px}
.py-box{border:1px solid var(--ak-line);border-radius:12px;padding:10px 12px}
.py-kv{display:flex;justify-content:space-between;gap:10px;font-size:13px;padding:5px 0}.py-kv span{color:var(--ak-muted)}.py-kv b{text-align:right}
.py-kv.t{border-top:1px solid var(--ak-line);margin-top:4px;padding-top:9px}
.py-note{font-size:12.5px;color:var(--ak-muted);line-height:1.5}
.py-dr-f{display:flex;gap:8px;padding:10px 18px;border-top:1px solid var(--ak-line)}
`;

// Buckets for the chart: 5-day steps (30 days), weeks (3 months), months (12 months / all).
function buckets(days, from, now) {
  const out = [];
  if (days === 30) for (let i = 5; i >= 0; i--) { const e = new Date(+now - i * 5 * DAY), s = new Date(+e - 5 * DAY); out.push([s, e, e.toLocaleDateString("en-GB", { day: "numeric", month: "short" })]); }
  else if (days === 91) for (let i = 12; i >= 0; i--) { const e = new Date(+now - i * 7 * DAY), s = new Date(+e - 7 * DAY); out.push([s, e, s.toLocaleDateString("en-GB", { day: "numeric", month: "short" })]); }
  else {
    let d = days ? new Date(now.getFullYear(), now.getMonth() - 11, 1) : new Date(from.getFullYear(), from.getMonth(), 1);
    while (d <= now) { const e = new Date(d.getFullYear(), d.getMonth() + 1, 1); out.push([d, e, d.toLocaleDateString("en-GB", { month: "short" })]); d = e; }
  }
  return out;
}

function FlowChart({ items, days, from, now }) {
  const [hover, setHover] = useState(null);
  const B = useMemo(() => buckets(days, from, now), [days, from, now]);
  const V = useMemo(() => B.map(([s, e]) => {
    const inB = d => d && new Date(d) >= s && new Date(d) < e;
    return [items.filter(p => p.status === "paid" && inB(p.paid_at)).reduce((x, p) => x + (p.amount || 0), 0),
            items.filter(p => STILL_OWED.has(p.status) && inB(p.created_at)).reduce((x, p) => x + (p.amount || 0), 0)];
  }), [B, items]);
  // The line: the paid amount averaged over this and the two buckets before it.
  const avg = V.map((_, i) => { const w = V.slice(Math.max(0, i - 2), i + 1); return w.reduce((x, y) => x + y[0], 0) / w.length; });
  const W = 640, H = 220, pl = 38, pb = 24, pt = 8, cw = W - pl - 6, ch = H - pb - pt;
  const mx = Math.max(1, ...V.map(v => v[0] + v[1]), ...avg) * 1.1, step = cw / Math.max(1, B.length), bw = Math.min(14, step * 0.38);
  const X = i => pl + step * i + step / 2, Y = v => pt + ch - (v / mx) * ch;
  const nice = v => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1).replace(".0", "")}k` : `${Math.round(v)}`);
  const pts = avg.map((a, i) => [X(i), Y(a)]);
  let line = pts.length ? `M${pts[0][0]},${pts[0][1]}` : "";
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], cx = (a[0] + b[0]) / 2; line += ` C${cx},${a[1]} ${cx},${b[1]} ${b[0]},${b[1]}`; }
  const label = i => (days === 30 || days === 91
    ? `${B[i][0].toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – ${B[i][1].toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
    : B[i][0].toLocaleDateString("en-GB", { month: "long", year: "numeric" }));
  return (
    <div className="py-chart" onMouseLeave={() => setHover(null)} data-pay-chart>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Paid and not paid per period">
        <defs><linearGradient id="py-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={GREEN} stopOpacity=".28" /><stop offset="1" stopColor={GREEN} stopOpacity="0" /></linearGradient></defs>
        {[0, 0.33, 0.66, 1].map(f => (
          <g key={f}><line x1={pl} x2={W - 6} y1={Y(mx * f)} y2={Y(mx * f)} stroke="var(--ak-line)" strokeDasharray="4 4" />
            <text x={pl - 8} y={Y(mx * f) + 4} textAnchor="end" fontSize="11" fill="var(--ak-muted)">{f ? nice(mx * f) : "0"}</text></g>
        ))}
        {pts.length > 1 && <><path d={`${line} L${pts.at(-1)[0]},${pt + ch} L${pts[0][0]},${pt + ch} Z`} fill="url(#py-area)" /><path d={line} fill="none" stroke={TREND} strokeWidth="1.6" /></>}
        {V.map((v, i) => {
          const gy = Y(v[0]), oy = Y(v[0] + v[1]);
          return (
            <g key={i} data-bucket={i}>
              {v[1] > 0 && <rect x={X(i) - bw / 2} y={oy} width={bw} height={Math.max(gy - oy - (v[0] ? 3 : 0), 3)} rx={bw / 2} fill={ORANGE} />}
              {v[0] > 0 && <rect x={X(i) - bw / 2} y={gy} width={bw} height={Math.max(pt + ch - gy, 3)} rx={bw / 2} fill={GREEN} />}
              {!v[0] && !v[1] && <rect x={X(i) - bw / 2} y={pt + ch - 3} width={bw} height={3} rx={1.5} fill="var(--ak-line)" />}
              <text x={X(i)} y={H - 6} textAnchor="middle" fontSize="11.5" fill="var(--ak-dim)">{B[i][2]}</text>
              <rect x={X(i) - step / 2} y={0} width={step} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {hover != null && (
        <div className="py-tip" data-pay-tip style={{ left: `${(X(hover) / W) * 100}%`, top: `${(Math.min(Y(V[hover][0] + V[hover][1]), Y(avg[hover])) / H) * 100}%` }}>
          <b>{label(hover)}</b><br />
          <i style={{ background: GREEN }} />Paid PKR {pk(V[hover][0])}<br />
          <i style={{ background: ORANGE }} />Not paid PKR {pk(V[hover][1])}<br />
          <i style={{ background: TREND }} />Trend (3-period avg.) PKR {pk(avg[hover])}
        </div>
      )}
    </div>
  );
}

export const Payments = ({ go, args }) => {
  const [days, setDays] = useState(365);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  // Opened from a client's details with their name filled in (2026-12-09).
  const [q, setQ] = useState(args?.search || "");
  const [st, setSt] = useState(args?.review ? "review" : "all");   // the bell opens the flagged ones (2026-12-09)
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState(() => new Set());
  const [open, setOpen] = useState(null);
  const [acting, setActing] = useState(false);
  const [actErr, setActErr] = useState(null);
  useEffect(() => { setActErr(null); }, [open]);
  // Support records a refund made in the provider's dashboard, or marks a
  // flagged payment as looked at (2026-12-09). No money moves from here.
  const act = async (p, kind) => {
    let res;
    if (kind === "refund") {
      const note = window.prompt(`Record a refund of PKR ${pk(p.amount)}?\nMake the refund in the payment provider's dashboard first.\n\nHow was it refunded? (kept on the record)`);
      if (note === null) return;
      setActing(true); res = await adminRecordRefund(p.id, note.trim());
    } else if (kind === "duplicate") {
      // Only an EXTRA charge went back (2026-12-09): the fee stays paid.
      const note = window.prompt(`Record that a DUPLICATE charge of PKR ${pk(p.amount)} was refunded?\nThe payment itself stays paid and its receipt stays.\n\nHow was it refunded? (kept on the record)`);
      if (note === null) return;
      setActing(true); res = await adminRecordRefund(p.id, note.trim(), "duplicate");
    } else {
      setActing(true); res = await adminClearPaymentReview(p.id);
    }
    setActing(false);
    if (res?.error) { setActErr(res.error.message || "That did not work. Try again."); return; }
    setOpen(null);
    await load();
  };
  // The details form closes on Escape too (2026-12-09: now centred, like Add user).
  useEffect(() => {
    if (!open) return undefined;
    const k = e => { if (e.key === "Escape") setOpen(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  const [toast, setToast] = useState(null);
  const showToast = (text, ok = true) => { setToast({ text, ok }); setTimeout(() => setToast(null), ok ? 2600 : 4500); };

  const load = useCallback(async () => {
    setError(null);
    const { data: d, error: e } = await adminListPayments({ days });
    if (e) { setError(e.message || "Could not load payments."); setData({ items: [] }); return; }
    setData(d || { items: [] });
  }, [days]);
  useEffect(() => { setData(null); setPage(1); setPicked(new Set()); load(); }, [load]);

  const items = useMemo(() => data?.items || [], [data]);
  const now = useMemo(() => (data?.as_of ? new Date(data.as_of) : new Date()), [data]);
  const from = useMemo(() => (days ? new Date(+now - days * DAY)
    : new Date(Math.min(+now, ...items.map(p => +new Date(p.created_at)).filter(Boolean)))), [days, now, items]);
  const inPeriod = d => d && new Date(d) >= from && new Date(d) <= now;

  const paid = items.filter(p => p.status === "paid" && inPeriod(p.paid_at));
  const collected = paid.reduce((s, p) => s + (p.amount || 0), 0);
  const earned = paid.reduce((s, p) => s + (p.platform_fee || 0), 0);
  // The rate each fee saved, not a hard-coded "5%" (2026-12-09).
  const rates = [...new Set(paid.filter(p => !isPlan(p) && p.platform_fee != null && p.amount).map(p => Math.round(p.platform_fee / p.amount * 100)))];
  const rateText = rates.length === 1 ? `${rates[0]}%` : "The platform fee";
  const noFee = paid.filter(p => p.platform_fee == null).length;
  // Only what is still payable (2026-12-09): expired, cancelled and refunded
  // rows read as money owed, abandoned plan checkouts included.
  const notPaid = items.filter(p => STILL_OWED.has(p.status)).reduce((s, p) => s + (p.amount || 0), 0);
  const waiting = items.filter(p => p.status === "waiting");

  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return items.filter(p => !qq || [p.payer_name, p.payee_name, p.case_title, p.case_number, typeOf(p), String(p.amount)].join(" ").toLowerCase().includes(qq));
  }, [items, q]);
  const counts = useMemo(() => {
    const c = { all: filtered.length };
    for (const p of filtered) { c[p.status] = (c[p.status] || 0) + 1; if (p.needs_review) c.review = (c.review || 0) + 1; }
    return c;
  }, [filtered]);
  const rows = st === "all" ? filtered : st === "review" ? filtered.filter(p => p.needs_review) : filtered.filter(p => p.status === st);
  const pages = Math.max(1, Math.ceil(rows.length / PER));
  const pageNow = Math.min(page, pages);
  const view = rows.slice((pageNow - 1) * PER, pageNow * PER);
  const pills = [["all", "All"], ...(counts.review ? [["review", "Needs review"]] : []), ...Object.entries(ST).filter(([k]) => k === "paid" || k === "waiting" || counts[k])];

  const pick = (id, on) => setPicked(prev => { const n = new Set(prev); on ? n.add(id) : n.delete(id); return n; });
  const allOnPage = view.length > 0 && view.every(p => picked.has(p.id));
  const receipt = async p => {
    const r = await adminDownloadPaymentReceipt(p.id, `receipt-${p.id}.pdf`);
    if (r?.error) showToast(r.error, false); else showToast("Receipt downloaded");
  };
  const openCase = p => go?.("cases", { search: p.case_number || p.case_title || "" });
  const csv = (list, name) => { saveCsv(name, list); showToast(`Downloaded ${list.length} payment${list.length === 1 ? "" : "s"}`); };
  const label = PERIODS.find(x => x[0] === days)?.[1].toLowerCase();

  return (
    <div data-admin-payments>
      <style>{CSS}</style>
      <div className="py-head">
        <div>
          <h1 className="py-crumb"><span>Overview /</span> Payments</h1>
          <div className="py-total" data-pay-total>PKR {data ? pk(collected) : "…"}</div>
          <div className="py-est">Total collected {days ? `in the ${label}` : "so far"} · as of {day(now)} {now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</div>
        </div>
        <span style={{ flex: 1 }} />
        <button type="button" className="py-btn mint" data-pay-report disabled={!rows.length} onClick={() => csv(rows, "attorneyai-payments.csv")}><Ic d={IC.download} size={16} />Download report</button>
      </div>

      <div className="py-bar">
        <label className="py-fld"><Ic d={IC.search} size={16} /><input data-pay-search type="search" autoComplete="off" data-lpignore="true" data-1p-ignore="true" data-form-type="other" value={q} onChange={e => { setQ(e.target.value); setPage(1); }} placeholder="Search name, case, amount…" /></label>
        <label className="py-fld"><select data-period aria-label="Period" value={days} onChange={e => setDays(Number(e.target.value))}>{PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <span className="py-fld"><Ic d={IC.calendar} size={16} />{day(from)} – {day(now)}</span>
      </div>
      {error && <div className="ak-card ak-empty" style={{ marginTop: 12 }}><b>Could not load payments</b>{error}</div>}
      {data?.truncated && <div className="py-note" style={{ marginTop: 8 }}>Showing the newest 2,000 payments. Pick a shorter period to see all of them.</div>}

      <div className="py-top">
        <div className="py-card py-bal">
          <div className="in">
            <h3 title={`${rateText} of every fee a client pays a lawyer, plus lawyer plans`}>Platform earned</h3>
            <div className="big"><div className="cur">PKR</div><div className="amt" data-pay-earn>{data ? pk(earned) : "…"}</div></div>
            <div className="lbl">{noFee ? `${noFee} older payment${noFee === 1 ? " has" : "s have"} no platform fee saved` : `${rateText} of fees + lawyer plans`}</div>
          </div>
          <div className="acts">
            <button type="button" className="py-btn" data-pay-waiting onClick={() => { setSt("waiting"); setPage(1); }}><Ic d={IC.clock} size={16} />Waiting ({waiting.length})</button>
            <button type="button" className="py-btn dark" data-pay-csv disabled={!rows.length} onClick={() => csv(rows, "attorneyai-payments.csv")}><Ic d={IC.download} size={16} />CSV</button>
          </div>
        </div>
        <div className="py-card py-flow">
          <div className="py-io">
            <div><i style={{ background: "#2E9E7B" }}><Ic d="M7 7l10 10M17 9v8H9" size={15} color="#fff" /></i><div><span>Paid</span><b data-pay-in>PKR {pk(collected)}</b></div></div>
            <div><i style={{ background: "#E8724A" }}><Ic d="M17 17 7 7M7 15V7h8" size={15} color="#fff" /></i><div><span>Not paid</span><b data-pay-out>PKR {pk(notPaid)}</b></div></div>
          </div>
          {data ? <FlowChart items={items} days={days} from={from} now={now} /> : <div className="py-empty">Loading…</div>}
        </div>
      </div>

      <div className="py-card" style={{ marginTop: 16 }}>
        <div className="py-th"><h3>Transactions</h3><span style={{ flex: 1 }} />
          {picked.size > 0 && <span style={{ fontSize: 12.5, color: "var(--ak-muted)" }} data-pay-selected>{picked.size} selected</span>}
          <button type="button" className="py-btn" data-pay-dlsel disabled={!picked.size} onClick={() => csv(items.filter(p => picked.has(p.id)), "attorneyai-payments-selected.csv")}>Download selected</button>
        </div>
        <div className="py-pills">
          {pills.map(([k, l]) => <button key={k} type="button" aria-pressed={st === k} data-pay-pill={k} onClick={() => { setSt(k); setPage(1); }}>{l}<b>{counts[k] || 0}</b></button>)}
        </div>
        <div className="py-tw">
          <div className="py-tr h"><span><input type="checkbox" aria-label="Select this page" data-pay-all checked={allOnPage}
            onChange={e => setPicked(prev => { const n = new Set(prev); view.forEach(p => (e.target.checked ? n.add(p.id) : n.delete(p.id))); return n; })} /></span>
            <span>Dates</span><span>Status</span><span>Types</span><span>Details</span><span>Amounts</span><span style={{ textAlign: "right" }}>Action</span></div>
          {!data ? <div className="py-empty">Loading…</div> : view.length === 0 ? <div className="py-empty">No payments here.</div> : view.map(p => (
            <div className="py-tr" key={p.id} data-pay-row={p.id}>
              <span><input type="checkbox" aria-label="Select" data-pay-pick={p.id} checked={picked.has(p.id)} onChange={e => pick(p.id, e.target.checked)} /></span>
              <span>{day(p.created_at)}</span>
              <span><span className={`py-st ${p.status}`}>{ST[p.status] || p.status}</span>{p.needs_review && <span className="py-st failed" data-pay-review={p.id} title={(p.review_reasons || []).join("; ")} style={{ marginLeft: 6 }}>Review</span>}</span>
              <span>{typeOf(p)}</span>
              <span className="py-ell" title={`${p.payer_name} → ${p.payee_name}${p.case_title ? `, ${p.case_title}` : ""}`}>{p.payer_name} → {p.payee_name}{p.case_title ? `, ${p.case_title}` : ""}</span>
              <span>{pk(p.amount)} PKR</span>
              <span className="py-act">
                <button type="button" title="View" aria-label="View" data-pay-view={p.id} onClick={() => setOpen(p)}><Ic d={IC.eye} size={16} /></button>
                <button type="button" title="Receipt" aria-label="Receipt" data-pay-receipt={p.id} disabled={p.status !== "paid"} onClick={() => receipt(p)}><Ic d={IC.download} size={16} /></button>
                <button type="button" title="Open case" aria-label="Open case" data-pay-case={p.id} disabled={isPlan(p) || !p.case_id} onClick={() => openCase(p)}><Ic d={IC.briefcase} size={16} /></button>
              </span>
            </div>
          ))}
        </div>
        <div className="py-tf"><span data-pay-count>{rows.length} payment{rows.length === 1 ? "" : "s"} · PKR {pk(rows.reduce((x, p) => x + (p.amount || 0), 0))}</span><span style={{ flex: 1 }} />
          <span>Page {pageNow} of {pages}</span>
          <button type="button" className="py-pg" aria-label="Previous page" disabled={pageNow <= 1} onClick={() => setPage(pageNow - 1)}>‹</button>
          <button type="button" className="py-pg" aria-label="Next page" disabled={pageNow >= pages} onClick={() => setPage(pageNow + 1)}>›</button></div>
      </div>

      {open && (() => {
        const done = open.status === "paid" || open.status === "refunded", plan = isPlan(open);
        return (
          <>
          <div className="ak-scrim" onClick={() => setOpen(null)} aria-hidden />
          <aside className="py-dr" data-pay-drawer role="dialog" aria-label="Payment">
            <div className="py-dr-h"><div><h3>{typeOf(open)}</h3>
              <p>Asked {day(open.created_at)}{open.paid_at ? ` · paid ${day(open.paid_at)}` : open.status === "waiting" && open.expires_at ? ` · expires ${day(open.expires_at)}` : ""}</p></div>
              <button type="button" className="py-x" aria-label="Close" onClick={() => setOpen(null)}><Ic d={IC.x} size={16} /></button></div>
            <div className="py-dr-b">
              <div><div className="py-damt"><small>PKR</small>{pk(open.amount)}</div><span className={`py-st ${open.status}`}>{ST[open.status] || open.status}</span></div>
              <div className="py-box">
                <div className="py-kv"><span>{done ? "Paid by" : "Asked from"}</span><b>{open.payer_name || "—"}</b></div>
                <div className="py-kv"><span>{done ? "Paid to" : "For"}</span><b>{open.payee_name || "—"}</b></div>
                <div className="py-kv"><span>Case</span><b>{open.case_title || "—"}</b></div>
              </div>
              <div className="py-box">
                <div className="py-kv"><span>Amount</span><b>PKR {pk(open.amount)}</b></div>
                <div className="py-kv"><span>Platform fee</span><b>{open.platform_fee == null ? "Not saved" : `PKR ${pk(open.platform_fee)}`}</b></div>
                <div className="py-kv t"><span>{plan ? "Platform keeps" : "Lawyer gets"}</span><b>{plan ? `PKR ${pk(open.amount)}` : open.net_to_payee == null ? "Not saved" : `PKR ${pk(open.net_to_payee)}`}</b></div>
              </div>
              {open.needs_review && (
                <div className="py-box" data-pay-review-box style={{ borderColor: "color-mix(in srgb,var(--ak-red) 40%,transparent)" }}>
                  <b style={{ color: "var(--ak-red)" }}>Needs review</b>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13 }}>{(open.review_reasons || []).map((r, i) => <li key={i}>{r}</li>)}</ul>
                </div>
              )}
              {actErr && <div role="alert" className="ak-err" style={{ margin: 0 }}>{actErr}</div>}
              <div className="py-note">{open.platform_fee == null ? "Older record: saved before the platform fee was kept on each payment." : "Admins move no money. A refund is made in the payment provider's dashboard, then recorded here."}</div>
            </div>
            <div className="py-dr-f">
              <button type="button" className="py-btn mint" disabled={open.status !== "paid"} onClick={() => receipt(open)}>Receipt</button>
              <button type="button" className="py-btn" disabled={plan || !open.case_id} onClick={() => openCase(open)}>Open case</button>
              {open.needs_review && <button type="button" className="py-btn" data-pay-review-done disabled={acting} onClick={() => act(open, "review")}>Mark reviewed</button>}
              {open.status === "paid" && open.needs_review && <button type="button" className="py-btn" data-pay-duplicate-refund disabled={acting} onClick={() => act(open, "duplicate")}>Record duplicate refund</button>}
              {open.status === "paid" && <button type="button" className="py-btn" data-pay-refund disabled={acting} onClick={() => act(open, "refund")}>{plan ? "Record refund (ends plan time)" : "Record refund"}</button>}
              <span style={{ flex: 1 }} /><button type="button" className="py-btn" onClick={() => setOpen(null)}>Close</button>
            </div>
          </aside>
          </>
        );
      })()}
      <Toast toast={toast} />
    </div>
  );
};
