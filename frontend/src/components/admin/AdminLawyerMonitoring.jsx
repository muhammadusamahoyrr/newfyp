'use client';
// Lawyer monitoring (2026-12-05, admin redesign phase 1): 4 cards, ONE filter
// row, KYC-state pills, a sortable table and a details drawer.
//
// The average rating counts only reviewed lawyers, weighted by review count: a
// lawyer with no reviews has no rating, not a rating of 0 (it showed 2.79 for
// lawyers rated 4.0–4.7). KYC states come from the server (kyc_state, read from
// the same filter as the KYC queue), so "waiting" here is the queue.
import { useState, useMemo, useEffect } from "react";
import LawyerActions from "./LawyerActions.jsx";
import { Avatar, Ic } from "./components.jsx";
import { IC } from "./icons.js";
import { PageHeader, StatCards, FilterBar, StatusPills, Drawer } from "./adminKit.jsx";
import { adminListLawyers } from "@/lib/api.js";

// Where a lawyer's verification stands (kyc_state from the server).
const KYC_LABEL = {
  verified: ["Verified", "var(--ak-brand)"],
  waiting: ["Waiting for review", "var(--ak-gold)"],
  rejected: ["Rejected", "var(--ak-red)"],
  not_submitted: ["Not submitted", "var(--ak-faint)"],
  closed: ["Account closed", "var(--ak-faint)"],
};
// One entry per area (2026-12-13): profiles hold both a code and a label for
// the same area ("property" and "Property"), which read as a repeat.
const spec = s => {
  const seen = new Map();
  for (const x of s || []) {
    const label = String(x).replace(/_/g, " ").trim();
    const key = label.toLowerCase();
    if (label && (!seen.has(key) || /^[a-z]/.test(seen.get(key)))) seen.set(key, label);
  }
  return [...seen.values()].map(v => v[0].toUpperCase() + v.slice(1)).join(", ") || "—";
};

export const LawyerMonitoring = ({ T, go }) => {
  const [lawyers, setLawyers]   = useState([]);
  const [loading, setLoading]   = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [open, setOpen]         = useState(null);
  const [pill, setPill]         = useState("all");
  const [search, setSearch]     = useState("");
  const [area, setArea]         = useState("all");
  const [sort, setSort]         = useState({ field: "full_name", dir: "asc" });

  // A failed load is not "no lawyers registered": say so and offer a retry.
  const load = () => {
    setLoading(true);
    setLoadError(null);
    adminListLawyers().then(({ data, error }) => {
      if (!error && Array.isArray(data)) setLawyers(data);
      else setLoadError(error?.message || "Could not load lawyers.");
      setLoading(false);
    });
  };
  useEffect(load, []);

  const totalActive = lawyers.reduce((s, l) => s + (l.active_cases || 0), 0);
  const reviewed    = lawyers.filter(l => (l.total_reviews || 0) > 0);
  const reviewCount = reviewed.reduce((s, l) => s + l.total_reviews, 0);
  const avgRating   = reviewCount ? (reviewed.reduce((s, l) => s + (l.rating || 0) * l.total_reviews, 0) / reviewCount).toFixed(2) : "—";
  const n = k => lawyers.filter(l => l.kyc_state === k).length;
  const verified = n("verified"), waiting = n("waiting");
  const areas = useMemo(() => [...new Set(lawyers.flatMap(l => l.specializations || []))].sort(), [lawyers]);

  const rows = useMemo(() => {
    const q = search.toLowerCase();
    const list = lawyers.filter(l =>
      (pill === "all" || l.kyc_state === pill) &&
      (area === "all" || (l.specializations || []).includes(area)) &&
      `${l.full_name} ${l.email} ${l.bar_number || ""}`.toLowerCase().includes(q));
    return list.sort((a, b) => {
      const av = a[sort.field], bv = b[sort.field];
      if (typeof av === "number") return sort.dir === "asc" ? av - bv : bv - av;
      return sort.dir === "asc" ? String(av ?? "").localeCompare(String(bv ?? "")) : String(bv ?? "").localeCompare(String(av ?? ""));
    });
  }, [lawyers, pill, area, search, sort]);
  const sortBy = f => setSort(p => ({ field: f, dir: p.field === f && p.dir === "asc" ? "desc" : "asc" }));
  const th = (label, f) => <button type="button" onClick={() => sortBy(f)} style={{ all: "unset", cursor: "pointer" }}>{label}{sort.field === f ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}</button>;
  const rateColor = r => r >= 4.5 ? "var(--ak-brand)" : r >= 3.5 ? "var(--ak-gold)" : "var(--ak-red)";
  // Actions is wide enough for its heading (it was cut at the right edge, 2026-12-09).
  const grid = "minmax(210px,1.5fr) minmax(120px,1fr) 104px 116px 130px 96px 76px";

  return (
    <div data-admin-lawyers>
      <PageHeader title="Lawyer monitoring" sub="How each lawyer is doing: cases, rating and verification." />
      <StatCards items={[
        { label: "Total Active Cases", value: loading ? "…" : totalActive, color: "var(--ak-teal-ink)", icon: IC.briefcase, a: [`Across ${lawyers.length} lawyers`, "var(--ak-teal-ink)"] },
        { label: "Avg. Rating", value: loading ? "…" : avgRating, color: "var(--ak-gold)", icon: IC.star, a: [`${reviewed.length} lawyers · ${reviewCount} reviews`, "var(--ak-gold)"] },
        { label: "KYC Verified", value: loading ? "…" : verified, color: "var(--ak-brand)", icon: IC.checkCircle, onClick: () => setPill("verified"),
          a: [waiting ? `${waiting} waiting for review` : "None waiting for review", waiting ? "var(--ak-gold)" : "var(--ak-brand)"] },
        { label: "Total Lawyers", value: loading ? "…" : lawyers.length, color: "var(--ak-blue)", icon: IC.balance, a: [`${n("closed")} closed account${n("closed") === 1 ? "" : "s"}`, "var(--ak-faint)"] },
      ]} />
      <FilterBar search={search} onSearch={setSearch} placeholder="Name, email or bar number"
        selects={[{ label: "Practice area", value: area, onChange: setArea, options: [["all", "All areas"], ...areas.map(a => [a, spec([a])])] }]}
        onClear={() => { setSearch(""); setArea("all"); setPill("all"); }} />
      <StatusPills value={pill} onChange={setPill}
        items={[["all", "All", lawyers.length, "#5B6B70"], ...Object.entries(KYC_LABEL).map(([k, [l, c]]) => [k, l, n(k), c])]} />

      {loading ? <div className="ak-card ak-empty">Loading lawyers…</div>
        : loadError ? <div role="alert" className="ak-card ak-empty"><b style={{ color: "var(--ak-red)" }}>{loadError}</b><button className="ak-btn fill sm" onClick={load}>Retry</button></div>
        : rows.length === 0 ? <div className="ak-card ak-empty"><b>No lawyers match</b>Try another search, filter or pill.</div>
        : (
          <section className="ak-tbl" data-lawyers-table style={{ "--mw": "980px" }}>
            <div className="ak-tr ak-th" style={{ "--g": grid }}>{th("Lawyer", "full_name")}<span>Practice</span>{th("Active / done", "active_cases")}{th("Rating", "rating")}<span>KYC</span>{th("Experience", "experience_years")}<span style={{ textAlign: "center" }}>Actions</span></div>
            {rows.map(l => (
              <div key={l._id} className="ak-tr" style={{ "--g": grid }} data-lawyer-row={l._id}>
                <span className="ak-nm"><Avatar name={l.full_name} size={32} /><span style={{ minWidth: 0 }}><b>{l.full_name}</b><small className="ak-mono">{l.bar_number ? `Bar ${l.bar_number}` : "No bar number"}</small></span></span>
                <span className="ak-faint">{spec(l.specializations)}</span>
                <span><b>{l.active_cases || 0}</b> <span className="ak-faint">/ {l.completed_cases || 0}</span></span>
                <span>{l.total_reviews > 0
                  ? <span style={{ color: rateColor(l.rating), fontWeight: 800 }}>★ {l.rating.toFixed(1)} <span className="ak-faint">({l.total_reviews})</span></span>
                  : <span className="ak-faint">No reviews</span>}</span>
                <span><span className="ak-chip" style={{ "--c": KYC_LABEL[l.kyc_state]?.[1] || "var(--ak-faint)" }}>{KYC_LABEL[l.kyc_state]?.[0] || "Not submitted"}</span></span>
                <span className="ak-faint">{l.experience_years > 0 ? `${l.experience_years} yr${l.experience_years !== 1 ? "s" : ""}` : "—"}</span>
                <span style={{ textAlign: "center" }}><button type="button" className="ak-ic" aria-label={`View ${l.full_name}`} onClick={() => setOpen(l)}><Ic d={IC.eye} size={15} /></button></span>
              </div>
            ))}
            <div className="ak-foot">Showing {rows.length} of {lawyers.length}</div>
          </section>)}

      <Drawer open={!!open} onClose={() => setOpen(null)} label="Lawyer details">
        {open && (<>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Avatar name={open.full_name} size={40} />
            <div style={{ flex: 1, minWidth: 0 }}><h2 style={{ margin: 0 }}>{open.full_name}</h2><div className="ak-faint">{open.email}</div></div>
            <button type="button" className="ak-ic" aria-label="Close" onClick={() => setOpen(null)}><Ic d={IC.x} size={15} /></button>
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
            <span className="ak-chip" style={{ "--c": KYC_LABEL[open.kyc_state]?.[1] || "var(--ak-faint)" }}>{KYC_LABEL[open.kyc_state]?.[0] || "Not submitted"}</span>
            <span className="ak-chip" style={{ "--c": open.is_active ? "var(--ak-blue)" : "var(--ak-faint)" }}>{open.is_active ? "Can sign in" : "Blocked or closed"}</span>
          </div>
          <dl className="ak-kv">
            <dt>Bar number</dt><dd className="ak-mono">{open.bar_number || "—"}</dd>
            <dt>Active cases</dt><dd>{open.active_cases}</dd>
            <dt>Completed cases</dt><dd>{open.completed_cases}</dd>
            <dt>Rating</dt><dd>{open.total_reviews > 0 ? `${open.rating.toFixed(1)}/5.0 (${open.total_reviews} reviews)` : "No reviews yet"}</dd>
            <dt>Experience</dt><dd>{open.experience_years > 0 ? `${open.experience_years} years` : "—"}</dd>
            <dt>Practice</dt><dd>{spec(open.specializations)}</dd>
          </dl>
          <LawyerActions T={T} go={go}
            lawyer={{ id: open._id || open.id, name: open.full_name, isActive: open.is_active,
                      approved: open.kyc_state === "verified", closed: open.kyc_state === "closed" }}
            onChanged={p => {
              const patch = { ...(p.isActive !== undefined ? { is_active: p.isActive } : {}), ...(p.kyc ? { kyc_state: p.kyc, kyc_verified: false } : {}) };
              setOpen(o => ({ ...o, ...patch }));
              setLawyers(ls => ls.map(l => ((l._id || l.id) === (open._id || open.id) ? { ...l, ...patch } : l)));
            }} />
        </>)}
      </Drawer>
    </div>
  );
};
