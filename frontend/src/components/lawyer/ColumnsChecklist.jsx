'use client';
// The Columns menu's list (2026-12-04): short rows with a filled tick, the
// columns that always show greyed out, and ONE button at the bottom
// ("Deselect all" while any optional column shows, else "Select all").
// Shared by the lawyer's Cases and Clients pages; the menu box around it
// belongs to each page.
import { Icon, I } from "./icons.jsx";

const CSS = `
.cc-list{display:flex;flex-direction:column;min-width:150px}
.cc-row{display:flex;align-items:center;gap:10px;height:34px;padding:0 10px;border-radius:8px;font-size:13.5px;font-weight:600;color:var(--ink);cursor:pointer;white-space:nowrap;user-select:none}
.cc-row:hover{background:var(--hover-tint)}
.cc-row.locked{color:var(--faint);cursor:default}
.cc-row.locked:hover{background:none}
.cc-row input{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}
.cc-tick{width:18px;height:18px;flex:none;border-radius:5px;display:grid;place-items:center;border:1.5px solid var(--line-strong);color:transparent}
.cc-row.on .cc-tick{border-color:transparent;background:var(--brand-solid);color:var(--on-brand)}
.cc-row.locked .cc-tick{border-color:transparent;background:var(--chip-n);color:var(--faint)}
.cc-row input:focus-visible + .cc-tick{outline:2px solid var(--hover-line);outline-offset:2px}
.cc-foot{margin-top:4px;padding-top:6px;border-top:1px solid var(--line)}
.cc-all{width:100%;height:32px;border:0;border-radius:8px;background:var(--surface-2);color:var(--ink);font:inherit;font-size:13px;font-weight:700;cursor:pointer;text-align:left;padding:0 10px}
.cc-all:hover{background:var(--hover-tint)}
`;

/** before / after: [key, label] columns that always show.
 *  optional: [key, label] columns the lawyer can hide. */
function ColumnsChecklist({ before = [], optional, after = [], cols, setCols }) {
    const anyOn = optional.some(([k]) => cols[k]);
    const setAll = (on) => setCols(Object.fromEntries(optional.map(([k]) => [k, on])));
    const locked = ([k, label]) => (
        <label key={k} className="cc-row locked on">
            <input type="checkbox" data-col={k} checked disabled readOnly />
            <span className="cc-tick"><Icon d={I.check} size={12} /></span>{label}
        </label>
    );
    return (
        <div className="cc-list">
            <style>{CSS}</style>
            {before.map(locked)}
            {optional.map(([k, label]) => (
                <label key={k} className={`cc-row${cols[k] ? " on" : ""}`}>
                    <input type="checkbox" data-col={k} checked={!!cols[k]} onChange={() => setCols({ ...cols, [k]: !cols[k] })} />
                    <span className="cc-tick"><Icon d={I.check} size={12} /></span>{label}
                </label>
            ))}
            {after.map(locked)}
            <div className="cc-foot">
                <button type="button" className="cc-all" data-cols={anyOn ? "none" : "all"} onClick={() => setAll(!anyOn)}>
                    {anyOn ? "Deselect all" : "Select all"}
                </button>
            </div>
        </div>
    );
}

export { ColumnsChecklist };
