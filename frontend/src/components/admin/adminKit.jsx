'use client';
// Shared pieces of the redesigned admin (2026-12-05, docs/ADMIN_REDESIGN_PLAN.md).
// One look on every page: heading on the left, at most 4 numbers, ONE filter
// row, status pills with the page's Export/Download at their right end, then
// the table. Colours come from CSS variables that AdminApp sets from the theme
// (adminVars), so light and dark both work and hovers stay in CSS.
import { useEffect } from "react";
import { Ic } from "./AdminComponent.jsx";
import { IC } from "./icons.js";

export const adminVars = (T) => ({
  "--ak-bg": T.bg, "--ak-card": T.card, "--ak-pop": T.pop || T.card, "--ak-card-hi": T.cardHi, "--ak-surface2": T.surface2 || T.inputBg,
  "--ak-line": T.border, "--ak-line-hi": T.borderHi, "--ak-ink": T.text, "--ak-dim": T.textDim,
  "--ak-muted": T.textMuted, "--ak-faint": T.textFaint, "--ak-mint": T.mint, "--ak-on-mint": T.onMint,
  "--ak-teal": T.teal, "--ak-on-teal": T.onTeal, "--ak-teal-ink": T.tealInk, "--ak-gold": T.gold,
  "--ak-on-gold": T.onGold, "--ak-red": T.red, "--ak-blue": T.blue, "--ak-violet": T.violet,
  "--ak-brand": T.success, "--ak-fill": T.fill, "--ak-fill-h": T.fillHover, "--ak-input": T.inputBg,
  "--ak-shadow": T.shadowCard,
});

export const ADMIN_KIT_CSS = `
.ak-head{display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:18px}
.ak-head h1{margin:0;font:700 30px/1.15 "Hanken Grotesk",system-ui,sans-serif;letter-spacing:-.02em;color:var(--ak-ink)}
.ak-head p{margin:4px 0 0;color:var(--ak-muted);font-size:14px;max-width:780px}
.ak-head .ak-head-r{margin-left:auto;display:flex;gap:8px;align-items:center}
.ak-btn{height:38px;padding:0 16px;border:0;border-radius:999px;font:inherit;font-size:13.5px;font-weight:700;display:inline-flex;align-items:center;gap:7px;cursor:pointer;white-space:nowrap;transition:filter .15s,background .15s}
.ak-btn:disabled{opacity:.55;cursor:not-allowed}
.ak-btn:hover:not(:disabled){filter:brightness(1.06)}
.ak-btn.sm{height:32px;padding:0 13px;font-size:13px}
.ak-btn.mint{background:var(--ak-mint);color:var(--ak-on-mint)}
.ak-btn.teal{background:var(--ak-teal);color:var(--ak-on-teal)}
.ak-btn.gold{background:var(--ak-gold);color:var(--ak-on-gold)}
.ak-btn.red{background:color-mix(in srgb,var(--ak-red) 18%,var(--ak-card));color:var(--ak-red)}
.ak-btn.fill{background:var(--ak-fill);color:var(--ak-ink)}
.ak-btn.fill:hover:not(:disabled){background:var(--ak-fill-h);filter:none}
.ak-ic{width:32px;height:32px;border:0;border-radius:9px;background:var(--ak-fill);color:var(--ak-muted);display:inline-grid;place-items:center;cursor:pointer}
.ak-ic:hover{background:var(--ak-fill-h);color:var(--ak-ink)}
.ak-ic.danger:hover{background:color-mix(in srgb,var(--ak-red) 18%,transparent);color:var(--ak-red)}
.ak-nums{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}
.ak-num{display:flex;align-items:center;gap:12px;padding:14px 16px;border-radius:14px;background:var(--ak-card);border:1px solid var(--ak-line);color:var(--ak-ink);text-align:left;font:inherit}
button.ak-num{cursor:pointer}button.ak-num:hover{border-color:var(--c)}
.ak-num .ak-num-ic{width:38px;height:38px;border-radius:11px;flex:none;display:grid;place-items:center;color:var(--c);background:color-mix(in srgb,var(--c) 15%,transparent)}
.ak-num b{display:block;font-size:24px;font-weight:800;line-height:1.1}
.ak-num small{display:block;font-size:12.5px;color:var(--ak-muted);font-weight:600}
.ak-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}
.ak-stat{display:flex;justify-content:space-between;gap:10px;padding:16px 18px;border-radius:16px;background:var(--ak-card);border:1px solid color-mix(in srgb,var(--c) 30%,transparent);color:var(--ak-ink);text-align:left;font:inherit}
button.ak-stat{cursor:pointer}button.ak-stat:hover{border-color:color-mix(in srgb,var(--c) 65%,transparent)}
.ak-stat small{display:block;font-size:12.5px;font-weight:700;color:var(--ak-muted)}
.ak-stat b{display:block;font-size:28px;font-weight:800;line-height:1.15;margin-top:6px}
.ak-stat .ak-num-ic{width:42px;height:42px;border-radius:12px;display:grid;place-items:center;color:var(--c);background:color-mix(in srgb,var(--c) 15%,transparent);flex:none}
.ak-stat .ak-foot{display:flex;justify-content:space-between;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid var(--ak-line);font-size:12px;color:var(--ak-muted)}
.ak-stat .ak-foot i{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--d);margin-right:6px}
.ak-fbar{display:grid;gap:12px;align-items:end;padding:14px 16px;border-radius:16px;background:var(--ak-card);border:1px solid var(--ak-line);margin-bottom:14px}
.ak-fbar .ak-f>span{display:block;font-size:12px;font-weight:700;color:var(--ak-muted);margin-bottom:6px}
.ak-box{height:42px;display:flex;align-items:center;gap:8px;padding:0 12px;border-radius:10px;border:1px solid var(--ak-line-hi);background:var(--ak-card);color:var(--ak-ink)}
.ak-box input{flex:1;min-width:0;border:0;outline:0;background:none;color:var(--ak-ink);font:inherit;font-size:14px}
.ak-box input::placeholder{color:var(--ak-faint)}
.ak-box:focus-within{border-color:var(--ak-brand)}
.ak-sel{height:42px;width:100%;padding:0 12px;border-radius:10px;border:1px solid var(--ak-line-hi);background:var(--ak-card);color:var(--ak-ink);font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.ak-clear{height:42px;padding:0 14px;border:0;border-radius:10px;background:var(--ak-fill);color:var(--ak-ink);font:inherit;font-weight:700;cursor:pointer;white-space:nowrap}
.ak-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}
.ak-row .ak-grow{flex:1}
.ak-pills{display:flex;gap:6px;flex-wrap:wrap}
.ak-pill{height:36px;padding:0 12px 0 10px;border-radius:999px;border:1px solid var(--ak-line-hi);background:var(--ak-card);color:var(--ak-ink);font:inherit;font-weight:700;display:inline-flex;align-items:center;gap:8px;cursor:pointer}
.ak-pill i{width:9px;height:9px;border-radius:50%;background:var(--c)}
.ak-pill .n{font-size:11.5px;font-weight:700;color:var(--ak-muted)}
.ak-pill[aria-pressed="true"]{background:var(--c);border-color:transparent;color:#fff}
.ak-pill[aria-pressed="true"] i{background:#fff}.ak-pill[aria-pressed="true"] .n{color:#fff}
.ak-card{border-radius:16px;background:var(--ak-card);border:1px solid var(--ak-line)}
.ak-tbl{border-radius:16px;background:var(--ak-card);border:1px solid var(--ak-line);overflow-x:auto}
/* Every row shares one fixed set of tracks (no per-row max-content), so a long
   title or email is cut with an ellipsis instead of shifting the columns. */
.ak-tbl .ak-tr{display:grid;grid-template-columns:var(--g);gap:12px;align-items:center;padding:12px 18px;border-top:1px solid var(--ak-line);min-width:var(--mw,0)}
.ak-tbl .ak-tr>*{min-width:0}
.ak-ell{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ak-tbl .ak-th{border-top:0;background:var(--ak-surface2);font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--ak-faint)}
.ak-tbl .ak-tr:not(.ak-th):hover{background:var(--ak-fill-h)}
.ak-tbl .ak-foot{display:flex;align-items:center;gap:10px;padding:12px 18px;border-top:1px solid var(--ak-line);font-size:13px;color:var(--ak-muted)}
.ak-nm{display:flex;align-items:center;gap:10px;min-width:0}
.ak-nm b{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;color:var(--ak-ink);overflow:hidden;line-height:1.3;overflow-wrap:anywhere}
.ak-nm small{display:block;font-size:12px;color:var(--ak-faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ak-chip{display:inline-flex;height:24px;padding:0 10px;border-radius:999px;align-items:center;font-size:12px;font-weight:800;color:var(--c);background:color-mix(in srgb,var(--c) 15%,transparent);white-space:nowrap}
.ak-muted{color:var(--ak-muted)}.ak-faint{color:var(--ak-faint);font-size:12.5px}
.ak-mono{font-family:"JetBrains Mono",ui-monospace,monospace;font-weight:600;font-size:12.5px}
.ak-empty{padding:40px 20px;text-align:center;color:var(--ak-muted)}
.ak-empty b{display:block;color:var(--ak-ink);font-size:15px;margin-bottom:4px}
.ak-seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:6px;padding:6px;border-radius:18px;background:var(--ak-card);border:1px solid var(--ak-line);margin-bottom:16px}
.ak-seg button{height:46px;border:0;border-radius:13px;background:none;color:var(--ak-muted);font:inherit;font-weight:800;font-size:15px;display:flex;align-items:center;justify-content:center;gap:10px;cursor:pointer}
.ak-seg button:hover{background:var(--ak-fill-h);color:var(--ak-ink)}
.ak-seg button[aria-selected="true"]{background:var(--ak-mint);color:var(--ak-on-mint)}
.ak-seg .n{min-width:24px;height:22px;padding:0 7px;border-radius:999px;background:rgba(127,127,127,.2);font-size:12px;display:inline-flex;align-items:center;justify-content:center}
.ak-tog{width:38px;height:22px;border-radius:999px;border:0;padding:2px;background:var(--ak-fill);cursor:pointer;display:inline-flex;align-items:center;justify-content:flex-start;transition:background .2s}
.ak-tog[aria-checked="true"]{background:var(--ak-brand);justify-content:flex-end}
.ak-tog::after{content:"";width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25)}
.ak-scrim{position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:990}
/* 2026-12-09: a centred form, like Add user, not a right-side drawer. */
.ak-drawer{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:min(640px,calc(100% - 40px));max-height:88vh;background:var(--ak-pop);border:1px solid var(--ak-line-hi);border-radius:18px;box-shadow:0 30px 80px -24px rgba(5,30,30,.55);padding:24px;overflow:auto;z-index:991;color:var(--ak-ink);box-sizing:border-box}
.ak-drawer h2{margin:6px 0 8px;font-size:20px}
.ak-kv{display:grid;grid-template-columns:140px 1fr;gap:9px 14px;margin:14px 0;font-size:13.5px}
.ak-kv dt{color:var(--ak-faint)}.ak-kv dd{margin:0;font-weight:600}
.ak-lbl{display:block;font-size:12.5px;font-weight:700;color:var(--ak-muted);margin:12px 0 6px}
.ak-ta{width:100%;box-sizing:border-box;min-height:70px;padding:10px 12px;border-radius:10px;border:1px solid var(--ak-line-hi);background:var(--ak-input);color:var(--ak-ink);font:inherit;font-size:13.5px;resize:vertical;outline:0}
.ak-ta:focus{border-color:var(--ak-brand)}
.ak-err{color:var(--ak-red);font-size:12.5px;margin-top:8px}
.ak-toast{position:fixed;bottom:24px;right:24px;z-index:999;max-width:440px;padding:11px 18px;border-radius:12px;font-size:13px;font-weight:700;box-shadow:0 8px 28px rgba(0,0,0,.25)}
.ak-toast.ok{background:var(--ak-mint);color:var(--ak-on-mint)}.ak-toast.bad{background:var(--ak-red);color:#fff}
@media (max-width:1100px){.ak-nums,.ak-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
.ak-sidebar-btn{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 10px 0 12px;border-radius:999px;border:1px solid var(--ak-line-hi);background:var(--ak-fill);color:var(--ak-ink);font:inherit;font-size:12.5px;font-weight:800;cursor:pointer;white-space:nowrap}
.ak-sidebar-btn:hover,.ak-sidebar-btn[aria-expanded="true"]{background:var(--ak-fill-h);border-color:var(--ak-brand)}
.ak-sidebar-btn[data-off="some"]{color:var(--ak-gold);border-color:color-mix(in srgb,var(--ak-gold) 55%,transparent);background:color-mix(in srgb,var(--ak-gold) 12%,transparent)}
.ak-sidebar-panel{padding:14px 16px 12px;border-radius:14px;background:var(--ak-pop);color:var(--ak-ink);border:1px solid var(--ak-line-hi);box-shadow:0 22px 48px -16px rgba(0,0,0,.5);max-height:70vh;overflow:auto;box-sizing:border-box}
`;

/** Heading on the left; optional sub-line; right slot (e.g. Filters/Stats). */
export const PageHeader = ({ title, sub, right }) => (
  <div className="ak-head" data-admin-head>
    <div style={{ minWidth: 0 }}><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
    {right && <div className="ak-head-r">{right}</div>}
  </div>
);

/** Up to 4 plain numbers that are not statuses. items: {label, value, color, icon, onClick} */
export const NumberRow = ({ items }) => (
  <div className="ak-nums" data-admin-numbers>
    {items.map(it => {
      const Tag = it.onClick ? "button" : "div";
      return (
        <Tag key={it.label} type={it.onClick ? "button" : undefined} className="ak-num" style={{ "--c": it.color }} onClick={it.onClick}>
          <span className="ak-num-ic"><Ic d={it.icon || IC.dashboard} size={18} /></span>
          <span><b>{it.value}</b><small>{it.label}</small></span>
        </Tag>
      );
    })}
  </div>
);

/** Cards with a two-part footer. items: {label, value, color, icon, a:[text, color], b:[text, color], onClick} */
export const StatCards = ({ items }) => (
  <div className="ak-stats" data-admin-stats>
    {items.map(it => {
      const Tag = it.onClick ? "button" : "div";
      return (
        <Tag key={it.label} type={it.onClick ? "button" : undefined} className="ak-stat" style={{ "--c": it.color }} onClick={it.onClick}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <small>{it.label}</small><b>{it.value}</b>
            {(it.a || it.b) && <div className="ak-foot">
              {it.a && <span style={{ "--d": it.a[1] }}><i />{it.a[0]}</span>}
              {it.b && <span style={{ "--d": it.b[1] }}><i />{it.b[0]}</span>}
            </div>}
          </div>
          <span className="ak-num-ic"><Ic d={it.icon || IC.dashboard} size={19} /></span>
        </Tag>
      );
    })}
  </div>
);

/** ONE row: Search + dropdowns + Clear. selects: {label, value, onChange, options:[[value,label]]} */
export const FilterBar = ({ search, onSearch, placeholder, selects = [], onClear }) => (
  <section className="ak-fbar" data-admin-filters style={{ gridTemplateColumns: `minmax(240px,2fr) ${selects.map(() => "minmax(140px,1fr)").join(" ")} auto` }}>
    <label className="ak-f"><span>Search</span>
      <div className="ak-box"><Ic d={IC.search} size={16} /><input value={search} onChange={e => onSearch(e.target.value)} placeholder={placeholder} aria-label="Search" /></div>
    </label>
    {selects.map(s => (
      <label key={s.label} className="ak-f"><span>{s.label}</span>
        <select className="ak-sel" value={s.value} onChange={e => s.onChange(e.target.value)} aria-label={s.label}>
          {s.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
    ))}
    <button type="button" className="ak-clear" onClick={onClear} data-admin-clear>✕ Clear</button>
  </section>
);

/** Status pills with counts; `right` sits at the row's right end (Export/Download). */
export const StatusPills = ({ items, value, onChange, right, left }) => (
  <div className="ak-row" data-admin-pills>
    {left}
    <div className="ak-pills">
      {items.map(([k, label, n, color]) => (
        <button key={k} type="button" className="ak-pill" aria-pressed={value === k} style={{ "--c": color }} onClick={() => onChange(k)} data-pill={k}>
          <i />{label}{n != null && <span className="n">{n}</span>}
        </button>
      ))}
    </div>
    <span className="ak-grow" />
    {right}
  </div>
);

/** A details form in the middle of the screen (2026-12-09; was a right-side
 *  drawer). Escape or a click outside closes it. */
export const Drawer = ({ open, onClose, children, label }) => {
  useEffect(() => {
    if (!open) return;
    const k = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (<>
    <div className="ak-scrim" onClick={onClose} aria-hidden />
    <aside className="ak-drawer" role="dialog" aria-label={label}>{children}</aside>
  </>);
};

export const Toast = ({ toast }) => toast
  ? <div role={toast.ok ? "status" : "alert"} className={`ak-toast ${toast.ok ? "ok" : "bad"}`}>{toast.text}</div>
  : null;

export const fmtDay = (iso) => iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";
