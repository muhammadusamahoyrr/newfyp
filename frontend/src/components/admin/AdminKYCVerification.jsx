'use client';
// KYC verification (2026-12-05, admin redesign phase 1): cards, ONE filter row,
// Waiting / Approved / Rejected / All pills with Download at their right end,
// then a table. "Review" opens a side drawer with the lawyer's real uploads and
// Approve / Reject. Rejecting still needs a reason the lawyer can act on.
//
// Waiting rows (and their documents) come from the KYC queue; the Approved and
// Rejected rows come from lawyer monitoring's kyc_state, which reads THE same
// pending filter, so the two lists cannot disagree.
import { useState, useEffect, useMemo, useCallback } from "react";
import LawyerActions from "./LawyerActions.jsx";
import { Avatar, Ic } from "./components.jsx";
import { IC } from "./icons.js";
import { PageHeader, StatCards, FilterBar, StatusPills, Drawer, Toast, fmtDay } from "./adminKit.jsx";
import { adminListPendingKYC, adminProcessKYC, adminOpenKycDocument, adminListLawyers } from "@/lib/api.js";
const cancelNote = msg => (typeof msg === "string" && msg.includes(" · ") ? " · " + msg.split(" · ").slice(1).join(" · ") : "");

// What the lawyer actually uploaded (lawyer_profile.kyc_documents).
const KYC_LABELS = {
  photo: "Photo",
  bar_certificate: "Bar Council Certificate",
  education: "Educational Credentials",
  professional: "Professional Certificates",
};
const kycDocs = (u) => Object.keys(u.lawyer_profile?.kyc_documents || {})
  .filter(kind => KYC_LABELS[kind])
  .map(kind => ({ kind, label: KYC_LABELS[kind] }));
const ST = { waiting: ["Waiting", "var(--ak-gold)"], approved: ["Approved", "var(--ak-brand)"], rejected: ["Rejected", "var(--ak-red)"] };

const PROVINCE = { punjab: "Punjab", sindh: "Sindh", kpk: "Khyber Pakhtunkhwa", balochistan: "Balochistan", federal: "Islamabad (Federal)" };
const pkr = n => (typeof n === "number" && Number.isFinite(n) ? `PKR ${n.toLocaleString("en-PK")}` : null);

const csv = (rows) => rows.map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");

export const KYCVerification = ({ T, args, onCounts, go }) => {
  const [queue, setQueue]   = useState([]);       // waiting lawyers, with documents
  const [others, setOthers] = useState([]);       // approved / rejected (monitoring)
  const [loading, setLoading] = useState(true);
  // A failed read is NOT an empty queue: an error with a retry.
  const [loadError, setLoadError] = useState(null);
  const [pill, setPill]     = useState("waiting");
  const [search, setSearch] = useState("");
  const [area, setArea]     = useState("all");
  const [open, setOpen]     = useState(null);     // the row in the drawer
  const [reason, setReason] = useState("");
  const [rejectError, setRejectError] = useState(null);
  const [busy, setBusy]     = useState(false);
  const [toast, setToast]   = useState(null);
  const showToast = (text, ok = true) => { setToast({ text, ok }); setTimeout(() => setToast(null), ok ? 4000 : 9000); };

  const load = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    adminListPendingKYC().then(({ data, error }) => {
      if (error || !Array.isArray(data)) {
        setLoadError(error?.message || "The server did not return the queue.");
        setLoading(false);
        return;
      }
      setQueue(data.map(u => {
        const lp = u.lawyer_profile || {};
        return {
          id: u._id, name: u.full_name, email: u.email, bar: lp.bar_number || "—",
          areas: lp.specializations || [], docs: kycDocs(u), status: "waiting", joined: u.created_at,
          // Everything the lawyer filled in during onboarding, for the admin to check.
          phone: u.phone || null, province: PROVINCE[u.province] || null, address: lp.address || null,
          exp: typeof lp.experience_years === "number" ? lp.experience_years : null,
          fee: pkr(lp.hourly_rate), bio: lp.bio || null,
        };
      }));
      setLoading(false);
    });
    adminListLawyers().then(res => {
      const list = Array.isArray(res?.data) ? res.data : [];
      setOthers(list.filter(l => l.kyc_state === "verified" || l.kyc_state === "rejected").map(l => ({
        id: l._id, name: l.full_name, email: l.email, bar: l.bar_number || "—", areas: l.specializations || [],
        docs: null, status: l.kyc_state === "verified" ? "approved" : "rejected", joined: null, isActive: l.is_active,
      })));
    });
  }, []);
  useEffect(load, [load]);

  // Opened from a notification: THAT lawyer's review. Read the queue again
  // first, since the lawyer may have arrived after this page loaded.
  const [wanted, setWanted] = useState(null);
  useEffect(() => {
    if (!args?.lawyerId) return;
    setWanted(args.lawyerId);
    setPill("waiting"); setSearch(""); setArea("all");
    load();
  }, [args, load]);
  useEffect(() => {
    if (!wanted || loading) return;
    const row = queue.find(l => l.id === wanted) || others.find(l => l.id === wanted);
    setWanted(null);
    if (row) { setPill(row.status); setOpen(row); setReason(""); setRejectError(null); }
    else if (!loadError) showToast("That lawyer is no longer waiting for review — someone may have decided already.", false);
  }, [wanted, loading, queue, others, loadError]);  // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => [...queue, ...others], [queue, others]);
  const count = k => k === "all" ? all.length : all.filter(l => l.status === k).length;
  const areas = useMemo(() => [...new Set(all.flatMap(l => l.areas))].sort(), [all]);
  const rows = useMemo(() => all.filter(l =>
    (pill === "all" || l.status === pill) &&
    (area === "all" || l.areas.includes(area)) &&
    (l.name + l.email + l.bar).toLowerCase().includes(search.toLowerCase())
  ), [all, pill, area, search]);

  // Opens the file the lawyer uploaded (authorised fetch, shown in a new tab).
  const openDoc = async (lawyer, kind) => {
    const { error } = await adminOpenKycDocument(lawyer.id, kind);
    if (error) showToast(`Could not open the file: ${error.message || error}`, false);
  };
  const DocLinks = ({ lawyer }) => (lawyer.docs == null ? <span className="ak-faint">—</span>
    : lawyer.docs.length ? lawyer.docs.map(d => (
        <button key={d.kind} type="button" onClick={() => openDoc(lawyer, d.kind)} title={`Open ${d.label}`} className="ak-chip"
          style={{ "--c": "var(--ak-blue)", border: 0, cursor: "pointer", font: "inherit", fontSize: 12, fontWeight: 800 }}>{d.label} ↗</button>
      ))
    : <span className="ak-chip" style={{ "--c": "var(--ak-faint)" }}>No documents uploaded</span>);

  const decide = async (lawyer, approved, why = null) => {
    setBusy(true);
    const { data, error } = await adminProcessKYC(lawyer.id, approved, why);
    setBusy(false);
    if (error) {
      // The server says WHY (e.g. approval refused for a profile with no
      // province or specialization, which could never be matched).
      showToast(`Could not update ${lawyer.name}: ${error.message || error.detail || "the server rejected the change."}`, false);
      return;
    }
    setQueue(q => q.filter(l => l.id !== lawyer.id));
    onCounts?.();   // the sidebar's gold KYC count, at once
    setOthers(o => [...o, { ...lawyer, docs: null, status: approved ? "approved" : "rejected" }]);
    showToast(`${lawyer.name} ${approved ? "approved" : "rejected"} — they were notified by email and in the app.${cancelNote(data?.message)}`);
    setOpen(null); setReason(""); setRejectError(null);
  };
  const reject = (lawyer) => {
    const text = reason.trim();
    if (text.length < 5) { setRejectError("Tell the lawyer what to fix (at least 5 characters)."); return; }
    decide(lawyer, false, text);
  };
  const downloadCsv = () => {
    const body = [["Name", "Email", "Bar number", "Practice", "Status"], ...rows.map(l => [l.name, l.email, l.bar, l.areas.join("; "), ST[l.status][0]])];
    const url = URL.createObjectURL(new Blob([csv(body)], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `attorneyai-kyc-${pill}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const grid = "28px minmax(190px,1.3fr) 130px 120px minmax(190px,1.4fr) 100px 190px";
  return (
    <div data-admin-kyc>
      <Toast toast={toast} />
      <PageHeader title="KYC verification" sub="Check each lawyer's uploads, then approve or reject. The lawyer is told either way." />
      <StatCards items={[
        { label: "Waiting for review", value: count("waiting"), color: "var(--ak-gold)", icon: IC.clock, onClick: () => setPill("waiting"),
          a: [count("waiting") ? "Needs your decision" : "Nothing waiting", count("waiting") ? "var(--ak-gold)" : "var(--ak-brand)"] },
        { label: "Approved", value: count("approved"), color: "var(--ak-brand)", icon: IC.verify, onClick: () => setPill("approved"), a: ["Can be matched to clients", "var(--ak-brand)"] },
        { label: "Rejected", value: count("rejected"), color: "var(--ak-red)", icon: IC.xCircle, onClick: () => setPill("rejected"), a: ["Told what to fix", "var(--ak-faint)"] },
        { label: "Documents to check", value: queue.reduce((n, l) => n + l.docs.length, 0), color: "var(--ak-blue)", icon: IC.fileDoc,
          a: [`${queue.filter(l => !l.docs.length).length} sent nothing yet`, "var(--ak-faint)"] },
      ]} />
      <FilterBar search={search} onSearch={setSearch} placeholder="Name, email or bar number"
        selects={[{ label: "Practice area", value: area, onChange: setArea, options: [["all", "All areas"], ...areas.map(a => [a, a])] }]}
        onClear={() => { setSearch(""); setArea("all"); }} />
      <StatusPills value={pill} onChange={setPill}
        items={[["waiting", "Waiting", count("waiting"), "var(--ak-gold)"], ["approved", "Approved", count("approved"), "var(--ak-brand)"], ["rejected", "Rejected", count("rejected"), "var(--ak-red)"], ["all", "All", count("all"), "#5B6B70"]]}
        right={<button type="button" className="ak-btn teal sm" onClick={downloadCsv} data-download><Ic d={IC.download} size={14} />Download</button>} />

      {loading ? <div className="ak-card ak-empty">Loading pending KYC submissions…</div>
        : loadError ? (
          <div role="alert" className="ak-card ak-empty">
            <b>Could not load KYC submissions</b><div style={{ marginBottom: 12 }}>{loadError}</div>
            <button type="button" className="ak-btn fill sm" onClick={load}>Retry</button>
          </div>)
        : rows.length === 0 ? (
          <div className="ak-card ak-empty"><b>{pill === "waiting" && !search && area === "all" ? "No pending KYC submissions" : "No lawyers match"}</b>
            {pill === "waiting" && !search ? "Every lawyer who sent documents has been reviewed." : "Try another search, filter or pill."}</div>)
        : (
          <section className="ak-tbl" data-kyc-table>
            <div className="ak-tr ak-th" style={{ "--g": grid }}><span>#</span><span>Lawyer</span><span>Bar number</span><span>Practice</span><span>Documents</span><span>Status</span><span style={{ textAlign: "right" }}>Actions</span></div>
            {rows.map((l, i) => (
              <div key={l.id} className="ak-tr" style={{ "--g": grid }} data-kyc-row={l.id}>
                <span className="ak-faint ak-mono">{i + 1}</span>
                <span className="ak-nm"><Avatar name={l.name} size={32} /><span style={{ minWidth: 0 }}><b>{l.name}</b><small>{l.email}</small></span></span>
                <span className="ak-mono">{l.bar}</span>
                <span className="ak-faint">{l.areas.join(", ") || "—"}</span>
                <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><DocLinks lawyer={l} /></span>
                <span><span className="ak-chip" style={{ "--c": ST[l.status][1] }}>{ST[l.status][0]}</span></span>
                <span style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                  <button type="button" className="ak-btn teal sm" onClick={() => { setOpen(l); setReason(""); setRejectError(null); }}><Ic d={IC.eye} size={14} />Review</button>
                  {l.status === "waiting" && (<>
                    <button type="button" className="ak-ic" style={{ color: "var(--ak-brand)" }} aria-label={`Approve ${l.name}`} title="Approve" disabled={busy} onClick={() => decide(l, true)}><Ic d={IC.check} size={15} sw={2.4} /></button>
                    <button type="button" className="ak-ic danger" aria-label={`Reject ${l.name}`} title="Reject (opens the reason)" onClick={() => { setOpen(l); setReason(""); setRejectError(null); }}><Ic d={IC.x} size={15} sw={2.4} /></button>
                  </>)}
                </span>
              </div>
            ))}
            <div className="ak-foot">Showing {rows.length} of {count(pill)}</div>
          </section>)}

      <Drawer open={!!open} onClose={() => setOpen(null)} label="Review lawyer">
        {open && (<>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Avatar name={open.name} size={40} />
            <div style={{ flex: 1, minWidth: 0 }}><h2 style={{ margin: 0 }}>{open.name}</h2><div className="ak-faint">{open.email}</div></div>
            <button type="button" className="ak-ic" aria-label="Close" onClick={() => setOpen(null)}><Ic d={IC.x} size={15} /></button>
          </div>
          <dl className="ak-kv">
            <dt>Bar number</dt><dd className="ak-mono">{open.bar}</dd>
            <dt>Practice</dt><dd>{open.areas.join(", ") || "—"}</dd>
            {open.province !== undefined && (<>
              <dt>Province</dt><dd>{open.province || <span className="ak-faint">Not given</span>}</dd>
              <dt>Office</dt><dd>{open.address || <span className="ak-faint">Not given</span>}</dd>
              <dt>Phone</dt><dd className="ak-mono">{open.phone || <span className="ak-faint">Not given</span>}</dd>
              <dt>Experience</dt><dd>{open.exp != null ? `${open.exp} year${open.exp === 1 ? "" : "s"}` : <span className="ak-faint">Not given</span>}</dd>
              <dt>Fee from</dt><dd>{open.fee || <span className="ak-faint">Not given</span>}</dd>
            </>)}
            <dt>Status</dt><dd><span className="ak-chip" style={{ "--c": ST[open.status][1] }}>{ST[open.status][0]}</span></dd>
            {open.joined && <><dt>Joined</dt><dd>{fmtDay(open.joined)}</dd></>}
          </dl>
          {open.bio && (<>
            <span className="ak-lbl">About</span>
            <p style={{ margin: "0 0 4px", lineHeight: 1.5, whiteSpace: "pre-wrap" }} data-kyc-bio>{open.bio}</p>
          </>)}
          <span className="ak-lbl">Documents</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><DocLinks lawyer={open} /></div>
          {open.status === "waiting" && !open.province && (
            <div role="note" className="ak-err" style={{ marginTop: 10 }}>No province yet: approval is refused until the lawyer adds one, or they could never be matched.</div>)}
          {open.status === "waiting" ? (<>
            <span className="ak-lbl">Reason (sent to the lawyer if you reject)</span>
            <textarea className="ak-ta" maxLength={500} value={reason} onChange={e => { setReason(e.target.value); setRejectError(null); }}
              placeholder="e.g. The bar council certificate is unreadable — please upload a clear scan." aria-label="Reason" />
            {rejectError && <div role="alert" className="ak-err">{rejectError}</div>}
            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <button type="button" className="ak-btn mint" disabled={busy} onClick={() => decide(open, true)}>Approve &amp; notify</button>
              <button type="button" className="ak-btn red" disabled={busy} onClick={() => reject(open)}>Reject &amp; notify</button>
            </div>
            <p className="ak-faint" style={{ marginTop: 12 }}>Either way the lawyer gets an email and an in-app notice.</p>
          </>) : (<>
            <p className="ak-faint" style={{ marginTop: 14 }}>Already {ST[open.status][0].toLowerCase()}.</p>
            <LawyerActions T={T} go={go}
              lawyer={{ id: open.id, name: open.name, approved: open.status === "approved",
                        ...(typeof open.isActive === "boolean" ? { isActive: open.isActive } : {}) }}
              onChanged={p => {
                if (p.kyc === "rejected") {
                  setOthers(o => o.map(l => (l.id === open.id ? { ...l, status: "rejected" } : l)));
                  setOpen(o => ({ ...o, status: "rejected" }));
                  onCounts?.();
                }
                if (p.isActive !== undefined) setOpen(o => ({ ...o, isActive: p.isActive }));
              }} />
          </>)}
        </>)}
      </Drawer>
    </div>
  );
};
