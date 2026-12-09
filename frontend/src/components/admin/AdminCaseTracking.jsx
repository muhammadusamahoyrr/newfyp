'use client';
// Case tracking is an OVERSIGHT view (2026-11-18; redesigned 2026-12-05).
//
// The admin can only END a case that cannot end normally (close or dismiss),
// with a reason both parties are sent. The list carries metadata only: a
// lawyer-client matter is confidential. New look: 4 cards, ONE filter row,
// status pills with Download and a Table / Board switch, a details drawer.
// "Not moving" means no update for 30+ days (from the case's last update).
import { useState, useEffect, useCallback, useMemo } from "react";
import { Ic } from "./components.jsx";
import { IC } from "./icons.js";
import { PageHeader, StatCards, FilterBar, StatusPills, Drawer, Toast, fmtDay } from "./adminKit.jsx";
import { adminListCases, adminEndCase } from "@/lib/api.js";
const cancelNote = msg => (typeof msg === "string" && msg.includes(" · ") ? " · " + msg.split(" · ").slice(1).join(" · ") : "");

const STATUS_META = {
  draft:          { label: "Draft",              color: "var(--ak-faint)" },
  open:           { label: "Open",               color: "var(--ak-blue)" },
  pending_lawyer: { label: "Waiting for lawyer", color: "var(--ak-gold)" },
  in_progress:    { label: "In progress",        color: "var(--ak-teal-ink)" },
  closed:         { label: "Closed",             color: "var(--ak-brand)" },
  dismissed:      { label: "Dismissed",          color: "var(--ak-red)" },
};
const ALL_STATUSES = Object.keys(STATUS_META);
const ENDED = new Set(["closed", "dismissed"]);
const DAY = 864e5;
const STALE_DAYS = 30;
// The server's definition (admin_service.STALE_STATUSES): a draft is the
// client's own unfinished intake and an ended case cannot move.
const STALE_STATUSES = new Set(["open", "in_progress", "pending_lawyer"]);
const daysSince = iso => iso ? Math.floor((Date.now() - new Date(iso)) / DAY) : null;
const sm = s => STATUS_META[s] || { label: s || "—", color: "var(--ak-faint)" };
const csv = (rows) => rows.map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");

export const CaseTracking = ({ T, args }) => {
  const [sf, setSf]           = useState(args?.status && STATUS_META[args.status] ? args.status : "all");
  // Opened from another page (Payments → "Open case") with the case number filled in.
  const [search, setSearch]   = useState(args?.search || "");
  const [type, setType]       = useState("all");
  const [view, setView]       = useState("table");
  // The dashboard opens "not moving" or "waiting for a lawyer" already filtered.
  const [stale, setStale]     = useState(Boolean(args?.stale));
  // Opened from a lawyer's details: only that lawyer's cases (2026-12-09).
  const [lawyerF, setLawyerF] = useState(args?.lawyerId ? { kind: "Lawyer", id: args.lawyerId, name: args.lawyerName || "this lawyer" }
    : args?.clientId ? { kind: "Client", id: args.clientId, name: args.clientName || "this client" } : null);
  const [open, setOpen]       = useState(null);
  const [cases, setCases]     = useState([]);
  const [total, setTotal]     = useState(0);
  const [page, setPage]       = useState(1);
  const [perPage, setPerPage] = useState(10);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [toast, setToast]     = useState(null);
  const [counts, setCounts]   = useState({});
  const [ending, setEnding]   = useState(null);      // { status, reason } | null
  const [saving, setSaving]   = useState(false);
  const [endError, setEndError] = useState(null);
  const showToast = (text, ok = true) => { setToast({ text, ok }); setTimeout(() => setToast(null), 3200); };

  const fetchCases = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const { data, error } = await adminListCases({ page, pageSize: view === "board" ? 100 : perPage, status: sf !== "all" ? sf : undefined, search: search || undefined, stale, lawyerId: lawyerF?.kind === "Lawyer" ? lawyerF.id : undefined, clientId: lawyerF?.kind === "Client" ? lawyerF.id : undefined });
    if (!error && data) { setCases(data.items || []); setTotal(data.total || 0); }
    else setLoadError(error?.message || "Could not load cases.");   // a failed load is not "no cases"
    setLoading(false);
  }, [page, perPage, sf, search, view, stale, lawyerF]);
  useEffect(() => { fetchCases(); }, [fetchCases]);
  useEffect(() => { setPage(1); }, [sf, search, view, stale, lawyerF]);

  // Exact counts per status (one small read each) for the pills and cards.
  const loadCounts = useCallback(async () => {
    const res = await Promise.all(["all", ...ALL_STATUSES].map(s => adminListCases({ page: 1, pageSize: 1, status: s === "all" ? undefined : s })));
    const st = await adminListCases({ page: 1, pageSize: 1, stale: true });
    setCounts({ ...Object.fromEntries(["all", ...ALL_STATUSES].map((s, i) => [s, res[i]?.data?.total ?? 0])),
      stale: st?.error ? null : (st?.data?.total ?? 0) });
  }, []);
  useEffect(() => { loadCounts(); }, [loadCounts]);

  const types = useMemo(() => [...new Set(cases.map(c => c.case_type).filter(Boolean))].sort(), [cases]);
  const rows = useMemo(() => cases.filter(c =>
    type === "all" || c.case_type === type
  ), [cases, type]);
  // Every case on the platform, not this page's rows (it said "10 (this page)"
  // beside a dashboard that said 9).
  const staleCount = counts.stale ?? "…";

  const openDetails = c => { setOpen(c); setEnding(null); setEndError(null); };
  const submitEnd = async () => {
    if (!open || !ending) return;
    const reason = ending.reason.trim();
    if (reason.length < 10) { setEndError("Give a reason of at least 10 characters. Both parties will see it."); return; }
    setSaving(true); setEndError(null);
    const { data, error } = await adminEndCase(open._id, ending.status, reason);
    setSaving(false);
    if (error) { setEndError(error.message || "The case could not be ended."); return; }
    showToast(`Case ${open.case_number || ""} ${ending.status}. Both parties were notified.${cancelNote(data?.message)}`);
    setOpen(null); setEnding(null); fetchCases(); loadCounts();
  };
  const downloadCsv = () => {
    const body = [["Case no.", "Title", "Type", "Status", "Client", "Lawyer", "Filed", "Last update"],
      ...rows.map(c => [c.case_number, c.title, c.case_type, sm(c.status).label, c.client_name, c.lawyer_name || "Not hired yet", fmtDay(c.created_at), fmtDay(c.updated_at)])];
    const url = URL.createObjectURL(new Blob([csv(body)], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `attorneyai-cases-${sf}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const age = c => {
    const d = daysSince(c.updated_at || c.created_at);
    if (d == null) return <span className="ak-faint">—</span>;
    const old = STALE_STATUSES.has(c.status) && d >= STALE_DAYS;
    return <span className="ak-chip" style={{ "--c": old ? "var(--ak-gold)" : "var(--ak-faint)" }} title="Days since the last update">{old ? "⏱ " : ""}{d} day{d === 1 ? "" : "s"}</span>;
  };
  // Like the Payments table (2026-12-09): 13.5px rows, a wide Client → Lawyer
  // column, and a sideways scroll on a narrow window instead of cut names.
  const grid = "112px minmax(166px,1.2fr) minmax(220px,1.7fr) 66px 96px 124px 84px";
  const pillItems = [["all", "All", counts.all, "#5B6B70"], ...ALL_STATUSES.map(s => [s, STATUS_META[s].label, counts[s], STATUS_META[s].color])];

  return (
    <div data-admin-cases>
      <Toast toast={toast} />
      <PageHeader title="Case tracking" sub="Who, what kind and where each case stands. What is inside a case stays private to the client and lawyer." />
      <StatCards items={[
        { label: "All cases", value: counts.all ?? "…", color: "var(--ak-blue)", icon: IC.briefcase, a: [`Open ${counts.open ?? 0}`, "var(--ak-blue)"], b: [`In progress ${counts.in_progress ?? 0}`, "var(--ak-teal-ink)"] },
        { label: "Waiting for a lawyer", value: counts.pending_lawyer ?? "…", color: "var(--ak-gold)", icon: IC.clock, onClick: () => setSf("pending_lawyer") },
        { label: "Not moving", value: staleCount, color: "var(--ak-red)", icon: IC.flag, onClick: () => setStale(v => !v), a: [stale ? "Showing only these — click to show all" : `Live, no update in ${STALE_DAYS}+ days`, "var(--ak-gold)"] },
        { label: "Ended", value: (counts.closed ?? 0) + (counts.dismissed ?? 0), color: "var(--ak-brand)", icon: IC.checkCircle, a: [`Closed ${counts.closed ?? 0}`, "var(--ak-brand)"], b: [`Dismissed ${counts.dismissed ?? 0}`, "var(--ak-red)"] },
      ]} />
      <FilterBar search={search} onSearch={setSearch} placeholder="Case number or title"
        selects={[{ label: "Type", value: type, onChange: setType, options: [["all", "All types"], ...types.map(t => [t, t])] }]}
        onClear={() => { setSearch(""); setType("all"); setStale(false); setSf("all"); }} />
      <StatusPills value={sf} onChange={setSf} items={pillItems}
        right={(
          // Download on the left, Table / Board on the right of their own line (2026-12-09).
          <div style={{ flex: "1 1 100%", display: "flex", alignItems: "center", gap: 10 }}>
            <button type="button" className="ak-btn teal sm" onClick={downloadCsv} data-download><Ic d={IC.download} size={14} />Download</button>
            {lawyerF && (
              <button type="button" className="ak-btn fill sm" data-lawyer-filter onClick={() => setLawyerF(null)} title="Show every case">
                {lawyerF.kind}: {lawyerF.name} <Ic d={IC.x} size={13} />
              </button>
            )}
            <div role="group" aria-label="View" style={{ marginLeft: "auto", display: "flex", gap: 4, padding: 4, borderRadius: 12, background: "var(--ak-card)", border: "1px solid var(--ak-line)" }}>
              {[["table", "Table"], ["board", "Board"]].map(([k, l]) => (
                <button key={k} type="button" aria-pressed={view === k} data-view={k} onClick={() => setView(k)} className={`ak-btn sm ${view === k ? "mint" : "fill"}`}>{l}</button>
              ))}
            </div>
          </div>
        )} />

      {loading ? <div className="ak-card ak-empty">Loading cases…</div>
        : loadError ? <div role="alert" className="ak-card ak-empty"><b style={{ color: "var(--ak-red)" }}>{loadError}</b><button className="ak-btn fill sm" onClick={fetchCases}>Retry</button></div>
        : rows.length === 0 ? <div className="ak-card ak-empty"><b>No cases found</b>Try a different filter or search term.</div>
        : view === "board" ? (
          <div data-cases-board style={{ display: "grid", gridTemplateColumns: `repeat(${ALL_STATUSES.length}, minmax(190px, 1fr))`, gap: 10, overflowX: "auto", alignItems: "start" }}>
            {ALL_STATUSES.map(s => {
              const list = rows.filter(c => c.status === s);
              return (
                <div key={s} className="ak-card" style={{ padding: 10, background: "var(--ak-surface2)" }} data-board-col={s}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800, fontSize: 13.5, padding: "2px 4px 8px" }}>
                    <i style={{ width: 9, height: 9, borderRadius: "50%", background: STATUS_META[s].color }} />{STATUS_META[s].label}<span className="ak-faint" style={{ marginLeft: "auto" }}>{list.length}</span>
                  </div>
                  {list.map(c => (
                    <button key={c._id} type="button" className="ak-card" onClick={() => openDetails(c)} style={{ display: "block", width: "100%", textAlign: "left", padding: 10, marginBottom: 8, cursor: "pointer", font: "inherit", color: "var(--ak-ink)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "center" }}><span className="ak-mono" style={{ color: "var(--ak-teal-ink)" }}>{c.case_number || "—"}</span>{age(c)}</div>
                      <div style={{ fontWeight: 800, fontSize: 13.5, margin: "4px 0" }}>{c.title || "Untitled case"}</div>
                      <div className="ak-faint">{c.client_name || "—"} → {c.lawyer_name || "no lawyer yet"}</div>
                    </button>
                  ))}
                  {!list.length && <div className="ak-faint" style={{ padding: 6 }}>Nothing here</div>}
                </div>
              );
            })}
          </div>
        ) : (
          <section className="ak-tbl" data-cases-table style={{ "--mw": "980px", fontSize: 13.5 }}>
            <div className="ak-tr ak-th" style={{ "--g": grid }}><span>Case no.</span><span>Title</span><span>Client → Lawyer</span><span>Type</span><span>Last update</span><span>Status</span><span>Actions</span></div>
            {rows.map(c => (
              <div key={c._id} className="ak-tr" style={{ "--g": grid }} data-case-row={c._id}>
                <span className="ak-mono" style={{ color: "var(--ak-teal-ink)" }}>{c.case_number || "—"}</span>
                <span style={{ minWidth: 0 }}><b data-case-title title={c.title || ""} style={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden", lineHeight: 1.3, overflowWrap: "anywhere" }}>{c.title || "Untitled case"}</b><span className="ak-faint">Filed {fmtDay(c.created_at)}</span></span>
                <span data-case-parties title={`${c.client_name || "—"} → ${c.lawyer_name || "Not hired yet"}`} style={{ minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.client_name || "—"} <span className="ak-faint">→</span> {c.lawyer_name || <span className="ak-faint">Not hired yet</span>}</span>
                <span className="ak-faint">{c.case_type || "—"}</span>
                <span>{age(c)}</span>
                <span><span className="ak-chip" style={{ "--c": sm(c.status).color }}>{sm(c.status).label}</span></span>
                <span style={{ textAlign: "right" }}><button type="button" className="ak-btn teal sm" onClick={() => openDetails(c)}>Details</button></span>
              </div>
            ))}
            <div className="ak-foot">
              <span>Showing {rows.length} of {total}</span><span style={{ flex: 1 }} />
              <label style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>Rows per page
                <select className="ak-sel" style={{ width: 76, height: 32 }} value={perPage} onChange={e => { setPerPage(Number(e.target.value)); setPage(1); }}>{[10, 25, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}</select>
              </label>
              <span>Page {page} of {Math.max(1, Math.ceil(total / perPage))}</span>
              <button type="button" className="ak-ic" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>‹</button>
              <button type="button" className="ak-ic" aria-label="Next page" disabled={page >= Math.ceil(total / perPage)} onClick={() => setPage(p => p + 1)}>›</button>
            </div>
          </section>)}

      <Drawer open={!!open} onClose={() => { if (!saving) setOpen(null); }} label="Case details">
        {open && (<>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="ak-mono" style={{ color: "var(--ak-teal-ink)", flex: 1 }}>{open.case_number || "—"}</span>
            <button type="button" className="ak-ic" aria-label="Close" onClick={() => setOpen(null)} disabled={saving}><Ic d={IC.x} size={15} /></button>
          </div>
          <h2>{open.title || "Untitled case"}</h2>
          <span className="ak-chip" style={{ "--c": sm(open.status).color }}>{sm(open.status).label}</span>
          <dl className="ak-kv">
            <dt>Type</dt><dd>{open.case_type || "—"}</dd>
            <dt>Client</dt><dd>{open.client_name || "—"}</dd>
            <dt>Lawyer</dt><dd>{open.lawyer_name || "Not hired yet"}</dd>
            <dt>Province</dt><dd>{open.province || "—"}</dd>
            <dt>Filed</dt><dd>{fmtDay(open.created_at)}</dd>
            <dt>Last update</dt><dd>{fmtDay(open.updated_at)}</dd>
            {open.closed_at && <><dt>Ended</dt><dd>{fmtDay(open.closed_at)}</dd></>}
          </dl>
          <p className="ak-faint">The case's story, documents and messages are private to the client and lawyer and are not shown here.</p>
          {!ENDED.has(open.status) && !ending && (
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button type="button" className="ak-btn fill sm" onClick={() => setEnding({ status: "closed", reason: "" })}>Close case…</button>
              <button type="button" className="ak-btn fill sm" onClick={() => setEnding({ status: "dismissed", reason: "" })}>Dismiss case…</button>
            </div>
          )}
          {ending && (
            <div className="ak-card" style={{ marginTop: 14, padding: 14, borderColor: "var(--ak-gold)" }}>
              <b>{ending.status === "closed" ? "Close this case" : "Dismiss this case"}</b>
              <p className="ak-faint" style={{ margin: "6px 0 0" }}>Use this only when the client and lawyer cannot end the case themselves. It cannot be undone here. Both will be sent your reason.</p>
              <label className="ak-lbl" htmlFor="admin-end-reason">Reason</label>
              <textarea id="admin-end-reason" className="ak-ta" value={ending.reason} maxLength={500} onChange={e => setEnding(p => ({ ...p, reason: e.target.value }))} />
              {endError && <div role="alert" className="ak-err">{endError}</div>}
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 10 }}>
                <button type="button" className="ak-btn fill sm" onClick={() => { setEnding(null); setEndError(null); }} disabled={saving}>Cancel</button>
                <button type="button" className="ak-btn red sm" onClick={submitEnd} disabled={saving}>{saving ? "Saving…" : (ending.status === "closed" ? "Close case" : "Dismiss case")}</button>
              </div>
            </div>
          )}
        </>)}
      </Drawer>
    </div>
  );
};
