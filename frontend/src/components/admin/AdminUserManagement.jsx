'use client';
// Users (2026-12-05, admin redesign phase 1): Lawyers / Clients / Admins tabs,
// 4 cards, ONE filter row, the Add / Download / Columns row above the table.
// Every action is the one the page already had: create (the new user is
// emailed a link to set a password), edit name/role, send a password reset,
// activate/deactivate, delete. Nothing here sees or sets a password.
import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { UserModules, SidebarCell } from "./AdminModules.jsx";
import { Avatar, Badge, Btn, Modal, Input, Ic } from "./components.jsx";
import { IC } from "./icons.js";
import { PageHeader, StatCards, FilterBar, Toast, fmtDay, Drawer } from "./adminKit.jsx";
import LawyerActions from "./LawyerActions.jsx";
import { adminListCases } from "@/lib/api.js";
import { AddUserForm } from "./AdminAddUser.jsx";
import { adminListUsers, adminUpdateUser, adminResetPassword, adminDeleteUser, adminListLawyers } from "@/lib/api.js";

const TABS = [["lawyer", "Lawyers", IC.balance], ["client", "Clients", IC.users], ["admin", "Admins", IC.shield]];
const ROLE_LABEL = { lawyer: "Lawyer", client: "Client", admin: "Admin" };
const KYC = { verified: ["Verified", "var(--ak-brand)"], waiting: ["Waiting", "var(--ak-gold)"], rejected: ["Rejected", "var(--ak-red)"], not_submitted: ["Not submitted", "var(--ak-faint)"], closed: ["Account closed", "var(--ak-faint)"] };
// Sidebar (2026-12-06): which sidebar modules this client or lawyer can open,
// changed right in the row. For lawyers it takes Joined's place (the date moves
// under the name) so the row still fits a 1280px screen; admins have no modules.
const COLS = { lawyer: [["email", "Email"], ["bar", "Bar number"], ["kyc", "KYC"], ["status", "Status"], ["sidebar", "Sidebar"]],
  client: [["email", "Email"], ["status", "Status"], ["joined", "Joined"], ["sidebar", "Sidebar"]], admin: [["email", "Email"], ["status", "Status"], ["joined", "Joined"]] };
// Name and email may shrink (they cut with …) so the row fits a 1280px screen:
// at 170px each, Reset and Delete sat past the right edge (2026-12-05).
const WIDTH = { email: "minmax(120px,1.3fr)", bar: "120px", kyc: "112px", status: "104px", joined: "96px", sidebar: "104px" };
const DAY = 864e5;
const cancelNote = msg => (typeof msg === "string" && msg.includes(" · ") ? " · " + msg.split(" · ").slice(1).join(" · ") : "");

const csv = (rows) => rows.map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const UserManagement = ({ T, go, args }) => {
  // The dashboard search can open a tab directly (2026-12-09).
  const [tab, setTab]       = useState(TABS.some(([k]) => k === args?.tab) ? args.tab : "lawyer");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [kyc, setKyc]       = useState("all");
  const [area, setArea]     = useState("all");
  const [modal, setModal]   = useState(null);
  const [sel, setSel]       = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);
  const [toast, setToast]   = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [users, setUsers]   = useState([]);
  const [total, setTotal]   = useState(0);
  const [page, setPage]     = useState(1);
  const [perPage, setPerPage] = useState(10);
  const [picked, setPicked] = useState(() => new Set());
  const [hidden, setHidden] = useState(() => new Set());
  const [colsOpen, setColsOpen] = useState(false);
  const [counts, setCounts] = useState({ lawyer: null, client: null, admin: null });
  const [stats, setStats]   = useState(null);           // the role's first 100 users, for the cards
  const [lawyerInfo, setLawyerInfo] = useState({});     // id -> monitoring row (kyc_state, specializations)

  const [formName, setFormName]     = useState("");
  const [formEmail, setFormEmail]   = useState("");
  const [formRole, setFormRole]     = useState("client");
  const [formSaving, setFormSaving] = useState(false);
  // Promoting someone to admin asks what creating one asks (2026-12-05); the
  // server enforces the same two things.
  const [formReason, setFormReason] = useState("");
  const [formConfirm, setFormConfirm] = useState(false);
  const colsRef = useRef(null);

  const showToast = (text, ok = true) => { setToast({ text, ok }); setTimeout(() => setToast(null), ok ? 2800 : 5000); };

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const { data, error } = await adminListUsers({ page, pageSize: perPage, role: tab, search: search || undefined });
    if (!error && data) { setUsers(data.items || []); setTotal(data.total || 0); }
    else setLoadError(error?.message || "Could not load users.");
    setLoading(false);
  }, [page, perPage, tab, search]);
  useEffect(() => { fetchUsers(); }, [fetchUsers]);
  // The Edit dialog can change this person's modules too: if it did, re-read
  // the rows when it closes, so the Sidebar column does not show the old count.
  const modulesTouched = useRef(false);
  useEffect(() => {
    if (modal !== "edit" && modulesTouched.current) { modulesTouched.current = false; fetchUsers(); }
  }, [modal, fetchUsers]);
  useEffect(() => { setPage(1); setPicked(new Set()); }, [tab, search]);

  // Tab counts and the cards: one small read per role (the list API caps a page at 100).
  const loadCounts = useCallback(async () => {
    const res = await Promise.all(TABS.map(([r]) => adminListUsers({ page: 1, pageSize: 1, role: r })));
    setCounts(Object.fromEntries(TABS.map(([r], i) => [r, res[i]?.data?.total ?? null])));
  }, []);
  useEffect(() => { loadCounts(); }, [loadCounts]);
  useEffect(() => {
    let live = true;
    adminListUsers({ page: 1, pageSize: 100, role: tab }).then(({ data }) => { if (live) setStats(data?.items || null); });
    if (tab === "lawyer") adminListLawyers().then(({ data }) => {
      if (live && Array.isArray(data)) setLawyerInfo(Object.fromEntries(data.map(l => [l._id, l])));
    });
    return () => { live = false; };
  }, [tab]);

  useEffect(() => {
    if (!colsOpen) return;
    const away = e => { if (colsRef.current && !colsRef.current.contains(e.target)) setColsOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [colsOpen]);

  const kycOf = u => lawyerInfo[u._id]?.kyc_state || (u.is_closed ? "closed" : u.lawyer_profile?.kyc_verified ? "verified" : "not_submitted");
  const areas = useMemo(() => [...new Set(Object.values(lawyerInfo).flatMap(l => l.specializations || []))].sort(), [lawyerInfo]);
  // Status / KYC / practice area narrow the page that was loaded (the server filters role and search).
  const rows = useMemo(() => users.filter(u => {
    if (status === "active" && (!u.is_active || u.is_closed)) return false;
    if (status === "blocked" && u.is_active && !u.is_closed) return false;
    if (tab === "lawyer" && kyc !== "all" && kycOf(u) !== kyc) return false;
    if (tab === "lawyer" && area !== "all" && !(lawyerInfo[u._id]?.specializations || u.lawyer_profile?.specializations || []).includes(area)) return false;
    return true;
  }), [users, status, kyc, area, tab, lawyerInfo]);   // eslint-disable-line react-hooks/exhaustive-deps

  const toggleStatus = async (u) => {
    const next = !u.is_active;
    setUsers(p => p.map(x => x._id === u._id ? { ...x, is_active: next } : x));
    const { data, error } = await adminUpdateUser(u._id, { is_active: next });
    if (error) {
      setUsers(p => p.map(x => x._id === u._id ? { ...x, is_active: u.is_active } : x));
      showToast(error.message || "Failed to update status", false);
    } else {
      const n = data?.cancelled_appointments || 0;
      showToast(`${u.full_name} account ${next ? "activated" : "deactivated"}${n ? ` · ${n} upcoming appointment${n === 1 ? "" : "s"} cancelled and the other side told` : ""}`);
    }
  };
  const deleteUser = async (u) => {
    setConfirmDel(null);
    setUsers(p => p.filter(x => x._id !== u._id));
    setTotal(p => p - 1);
    const { data, error } = await adminDeleteUser(u._id);
    if (error) { showToast(error.message || "Failed to delete user", false); fetchUsers(); }
    else { showToast(`${u.full_name} deleted${cancelNote(data?.message)}`); loadCounts(); }
  };
  const openAdd = () => { setSel(null); setModal("add"); };
  const openEdit = (u) => { setSel(u); setFormName(u.full_name); setFormEmail(u.email); setFormRole(u.role); setFormReason(""); setFormConfirm(false); setModal("edit"); };
  const promoting = !!sel && formRole === "admin" && sel.role !== "admin";
  const promotionReady = !promoting || (formReason.trim().length >= 10 && formConfirm);
  const openPw = (u) => { setSel(u); setModal("pw"); };
  // A person's details, with what the admin can do about them (2026-12-09).
  const [viewing, setViewing] = useState(null);
  const [viewCases, setViewCases] = useState(null);
  const openView = (u) => {
    setViewing(u); setViewCases(null);
    if (u.role === "client" || u.role === "lawyer") {
      Promise.resolve(adminListCases({ page: 1, pageSize: 1, ...(u.role === "client" ? { clientId: u._id } : { lawyerId: u._id }) }))
        .then(r => setViewCases(r?.error ? "—" : (r?.data?.total ?? 0))).catch(() => setViewCases("—"));
    }
  };
  const onCreated = (data, name) => {
    showToast(data?.setup_link_sent
      ? `${name} created. A link to set their password was emailed.`
      : `${name} created, but the email could not be sent. Ask them to use "Forgot password".`, !!data?.setup_link_sent);
    setModal(null); fetchUsers(); loadCounts();
  };
  const saveEdit = async () => {
    if (!sel) return;
    // Checked BEFORE the saving flag (2026-12-08): returning after it left the
    // dialog stuck on "Saving" with every button disabled.
    if (!promotionReady) return;
    const name = (formName || "").trim();
    if (name.length < 2 || name.length > 100) { showToast("The name must be 2 to 100 characters.", false); return; }
    setFormSaving(true);
    const { error } = await adminUpdateUser(sel._id, { full_name: name, role: formRole,
      ...(promoting ? { reason: formReason.trim(), confirm_access: formConfirm } : {}) });
    setFormSaving(false);
    if (error) { showToast(`Failed: ${error?.message || "server error"}`, false); return; }
    setUsers(p => p.map(u => u._id === sel._id ? { ...u, full_name: name, role: formRole } : u));
    showToast("Changes saved"); setModal(null);
  };
  const savePw = async () => {
    if (!sel) return;
    setFormSaving(true);
    const { data, error } = await adminResetPassword(sel._id);
    setFormSaving(false);
    if (error) { showToast(`Failed: ${error?.message || "server error"}`, false); return; }
    showToast(data?.message || `Reset link sent to ${sel.full_name}`, data?.success !== false);
    setModal(null);
  };
  const copyEmail = async (email) => {
    try { await navigator.clipboard.writeText(email); showToast("Email copied"); } catch { showToast("Could not copy", false); }
  };
  const exportRows = (list, which) => {
    const head = ["Name", "Email", "Role", ...(tab === "lawyer" ? ["Bar number", "KYC"] : []), "Status", "Joined"];
    const body = list.map(u => [u.full_name, u.email, ROLE_LABEL[u.role] || u.role, ...(tab === "lawyer" ? [u.lawyer_profile?.bar_number || "", KYC[kycOf(u)]?.[0] || ""] : []),
      u.is_closed ? "Deleted" : u.is_active ? "Active" : "Blocked", fmtDay(u.created_at)]);
    download(`attorneyai-${tab}s-${which}.csv`, csv([head, ...body]));
  };

  // Cards (from the role's first 100 users; the tab counts are exact).
  const s = stats || [];
  const blocked = s.filter(u => !u.is_active || u.is_closed).length;
  const closed = s.filter(u => u.is_closed).length;
  const recent = s.filter(u => u.created_at && Date.now() - new Date(u.created_at) < 30 * DAY).length;
  const L = Object.values(lawyerInfo);
  const cards = tab === "lawyer" ? [
    { label: "Total lawyers", value: counts.lawyer ?? "…", color: "var(--ak-teal-ink)", icon: IC.balance,
      a: [`Verified ${L.filter(l => l.kyc_state === "verified").length}`, "var(--ak-brand)"], b: [`Not verified ${L.filter(l => l.kyc_state !== "verified").length}`, "var(--ak-gold)"] },
    { label: "Verified", value: L.filter(l => l.kyc_state === "verified").length, color: "var(--ak-brand)", icon: IC.verify, onClick: () => setKyc("verified") },
    { label: "KYC waiting", value: L.filter(l => l.kyc_state === "waiting").length, color: "var(--ak-gold)", icon: IC.clock, onClick: () => setKyc("waiting") },
    { label: "Blocked or closed", value: L.filter(l => !l.is_active).length, color: "var(--ak-red)", icon: IC.lock, onClick: () => setStatus("blocked"),
      a: [`Closed ${L.filter(l => l.kyc_state === "closed").length}`, "var(--ak-faint)"] },
  ] : [
    { label: tab === "client" ? "Total clients" : "Total admins", value: counts[tab] ?? "…", color: "var(--ak-blue)", icon: tab === "client" ? IC.users : IC.shield },
    { label: "Can sign in", value: s.length - blocked, color: "var(--ak-brand)", icon: IC.checkCircle, onClick: () => setStatus("active") },
    { label: "New this month", value: recent, color: "var(--ak-violet)", icon: IC.calendar },
    { label: "Blocked or closed", value: blocked, color: "var(--ak-red)", icon: IC.lock, onClick: () => setStatus("blocked"),
      a: [`Closed ${closed}`, "var(--ak-faint)"] },
  ];

  const cols = COLS[tab].filter(([k]) => !hidden.has(k));
  const grid = ["24px", "26px", "minmax(120px,1.3fr)", ...cols.map(([k]) => WIDTH[k]), "148px"].join(" ");
  const allPicked = rows.length > 0 && rows.every(u => picked.has(u._id));
  const tick = <Ic d={IC.check} size={12} color="currentColor" sw={3} />;
  const Check = ({ on, onClick, label }) => (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} onClick={onClick}
      style={{ width: 18, height: 18, borderRadius: 5, padding: 0, cursor: "pointer", display: "grid", placeItems: "center", border: on ? 0 : "1.5px solid var(--ak-line-hi)", background: on ? "var(--ak-mint)" : "none", color: "var(--ak-on-mint)" }}>{on && tick}</button>
  );
  const tabLabel = TABS.find(t => t[0] === tab)[1];
  const filterSelects = [
    ...(tab === "lawyer" ? [{ label: "KYC", value: kyc, onChange: setKyc, options: [["all", "All states"], ...Object.entries(KYC).map(([k, [l]]) => [k, l])] }] : []),
    { label: "Status", value: status, onChange: setStatus, options: [["all", "Active or blocked"], ["active", "Can sign in"], ["blocked", "Blocked or closed"]] },
    ...(tab === "lawyer" ? [{ label: "Practice area", value: area, onChange: setArea, options: [["all", "All areas"], ...areas.map(a => [a, a])] }] : []),
  ];

  return (
    <div data-admin-users>
      <Toast toast={toast} />

      {/* A person's details and the admin's actions (2026-12-09). */}
      <Drawer open={!!viewing} onClose={() => setViewing(null)} label="User details">
        {viewing && (<>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Avatar name={viewing.full_name} size={40} />
            <div style={{ flex: 1, minWidth: 0 }}><h2 style={{ margin: 0 }}>{viewing.full_name}</h2><div className="ak-faint">{viewing.email}</div></div>
            <button type="button" className="ak-ic" aria-label="Close" onClick={() => setViewing(null)}><Ic d={IC.x} size={15} /></button>
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
            <span className="ak-chip" style={{ "--c": "var(--ak-teal-ink)" }}>{viewing.role === "client" ? "Client" : viewing.role === "lawyer" ? "Lawyer" : "Admin"}</span>
            <span className="ak-chip" style={{ "--c": viewing.is_closed ? "var(--ak-faint)" : viewing.is_active ? "var(--ak-blue)" : "var(--ak-red)" }}>
              {viewing.is_closed ? "Deleted account" : viewing.is_active ? "Can sign in" : "Blocked"}</span>
          </div>
          <dl className="ak-kv" data-user-details>
            <dt>Phone</dt><dd className="ak-mono">{viewing.phone || <span className="ak-faint">Not given</span>}</dd>
            <dt>Province</dt><dd>{viewing.province ? viewing.province.charAt(0).toUpperCase() + viewing.province.slice(1) : <span className="ak-faint">Not given</span>}</dd>
            <dt>Joined</dt><dd>{fmtDay(viewing.created_at)}</dd>
            {(viewing.role === "client" || viewing.role === "lawyer") && (<><dt>Cases</dt><dd data-user-cases>{viewCases ?? "…"}</dd></>)}
          </dl>
          {(viewing.role === "client" || viewing.role === "lawyer") && (
            <LawyerActions T={T} go={go} role={viewing.role}
              lawyer={{ id: viewing._id, name: viewing.full_name, isActive: !!viewing.is_active, closed: !!viewing.is_closed,
                        approved: viewing.role === "lawyer" && kycOf(viewing) === "verified" }}
              onChanged={p => {
                if (p.isActive !== undefined) {
                  setViewing(v => ({ ...v, is_active: p.isActive }));
                  setUsers(list => list.map(x => (x._id === viewing._id ? { ...x, is_active: p.isActive } : x)));
                }
                if (p.kyc) fetchUsers();
              }} />
          )}
        </>)}
      </Drawer>
      {confirmDel && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 998, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={() => setConfirmDel(null)}>
          <div className="ak-card" style={{ padding: 28, maxWidth: 400, width: "90%" }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>Delete account?</div>
            <div className="ak-muted" style={{ fontSize: 13, marginBottom: 20, lineHeight: 1.65 }}>
              This closes <strong style={{ color: "var(--ak-ink)" }}>{confirmDel.full_name}</strong>'s account and erases their personal details. It is refused while they have open engagements or payments. This cannot be undone.
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button className="ak-btn fill" style={{ flex: 1, justifyContent: "center" }} onClick={() => setConfirmDel(null)}>Cancel</button>
              <button className="ak-btn red" style={{ flex: 1, justifyContent: "center" }} onClick={() => deleteUser(confirmDel)}>Delete permanently</button>
            </div>
          </div>
        </div>
      )}

      <div className="ak-seg" role="tablist" aria-label="User type">
        {TABS.map(([k, l, ic]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} data-user-tab={k} onClick={() => { setTab(k); setKyc("all"); setArea("all"); setStatus("all"); }}>
            <Ic d={ic} size={18} />{l}<span className="n">{counts[k] ?? "…"}</span>
          </button>
        ))}
      </div>
      <PageHeader title={tabLabel} sub={tab === "lawyer" ? "Every lawyer account, their verification and whether they can sign in." : tab === "client" ? "Every client account and whether they can sign in." : "People who run this admin panel."} />
      <StatCards items={cards} />
      <FilterBar search={search} onSearch={v => setSearch(v)} placeholder={tab === "lawyer" ? "Name or email" : "Name or email"} selects={filterSelects}
        onClear={() => { setSearch(""); setStatus("all"); setKyc("all"); setArea("all"); }} />

      <div className="ak-row" data-users-actions>
        <button type="button" className="ak-btn mint sm" onClick={openAdd} data-add-user><Ic d={IC.plus} size={14} sw={2.4} />Add {ROLE_LABEL[tab].toLowerCase()}</button>
        <span className="ak-faint" data-selection>{picked.size} of {rows.length} row(s) selected</span>
        {picked.size > 0 && <button type="button" className="ak-btn fill sm" onClick={() => exportRows(rows.filter(u => picked.has(u._id)), "selected")}>Download selected</button>}
        <span className="ak-grow" style={{ flex: 1 }} />
        <button type="button" className="ak-btn teal sm" onClick={() => exportRows(rows, "page")} data-download title="Download the rows on this page as CSV"><Ic d={IC.download} size={14} />Download</button>
        <div ref={colsRef} style={{ position: "relative" }}>
          <button type="button" className="ak-btn fill sm" onClick={() => setColsOpen(o => !o)} aria-expanded={colsOpen} data-cols-btn><Ic d={IC.dashboard} size={14} />Columns ▾</button>
          {colsOpen && (
            <div data-cols-menu className="ak-card" style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 30, padding: 6, minWidth: 170, boxShadow: "0 16px 36px -14px rgba(0,0,0,.5)" }}>
              {COLS[tab].map(([k, l]) => (
                <label key={k} style={{ display: "flex", alignItems: "center", gap: 10, height: 34, padding: "0 10px", borderRadius: 8, fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}>
                  <input type="checkbox" data-col={k} checked={!hidden.has(k)} onChange={() => setHidden(h => { const n = new Set(h); n.has(k) ? n.delete(k) : n.add(k); return n; })} style={{ accentColor: "#1C8F6A", width: 16, height: 16 }} />{l}
                </label>
              ))}
              <div style={{ borderTop: "1px solid var(--ak-line)", marginTop: 4, paddingTop: 6 }}>
                <button type="button" className="ak-btn fill sm" style={{ width: "100%" }} data-cols-all onClick={() => setHidden(hidden.size < COLS[tab].length ? new Set(COLS[tab].map(([k]) => k)) : new Set())}>
                  {hidden.size < COLS[tab].length ? "Deselect all" : "Select all"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <section className="ak-tbl" data-users-table>
        <div className="ak-tr ak-th" style={{ "--g": grid }}>
          <Check on={allPicked} label="Select all rows" onClick={() => setPicked(p => { const n = new Set(p); rows.forEach(u => allPicked ? n.delete(u._id) : n.add(u._id)); return n; })} />
          <span>#</span><span>Name</span>{cols.map(([k, l]) => <span key={k}>{l}</span>)}<span style={{ textAlign: "right" }}>Actions</span>
        </div>
        {loading ? <div className="ak-empty">Loading users…</div>
          : loadError ? <div role="alert" className="ak-empty"><b style={{ color: "var(--ak-red)" }}>{loadError}</b><button className="ak-btn fill sm" onClick={fetchUsers}>Retry</button></div>
          : rows.length === 0 ? <div className="ak-empty"><b>No users found</b>Try another search or filter.</div>
          : rows.map((u, i) => {
            const k = kycOf(u);
            return (
              <div key={u._id} className="ak-tr" style={{ "--g": grid }} data-user-row={u._id}>
                <Check on={picked.has(u._id)} label={`Select ${u.full_name}`} onClick={() => setPicked(p => { const n = new Set(p); n.has(u._id) ? n.delete(u._id) : n.add(u._id); return n; })} />
                <span className="ak-faint ak-mono">{(page - 1) * perPage + i + 1}</span>
                <span className="ak-nm"><Avatar name={u.full_name} size={32} /><span style={{ minWidth: 0 }}><b>{u.full_name}</b>{u.is_closed && <small>Deleted account</small>}{!u.is_closed && u.activation_pending && <small data-not-activated style={{ color: "var(--ak-gold)", fontWeight: 700 }} title="Made by an admin. Clients cannot find, book or hire them until they set a password and sign in.">Not activated yet</small>}{tab === "lawyer" && !u.is_closed && !u.activation_pending && u.created_at && <small data-joined>Joined {fmtDay(u.created_at)}</small>}</span></span>
                {cols.map(([c]) => c === "email" ? (
                  <span key={c} className="ak-muted" style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.email}</span>
                    {!u.is_closed && <button type="button" className="ak-ic" style={{ width: 26, height: 26 }} aria-label={`Copy ${u.email}`} onClick={() => copyEmail(u.email)}><Ic d={IC.fileDoc} size={13} /></button>}
                  </span>
                ) : c === "bar" ? <span key={c} className="ak-mono">{u.lawyer_profile?.bar_number || <span className="ak-faint">—</span>}</span>
                  : c === "kyc" ? <span key={c}><span className="ak-chip" style={{ "--c": KYC[k][1] }}>{KYC[k][0]}</span></span>
                  : c === "status" ? (
                    <span key={c} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {u.is_closed ? <Badge label="Deleted" type="danger" T={T} /> : (<>
                        <button type="button" className="ak-tog" role="switch" aria-checked={!!u.is_active} aria-label={`${u.full_name} can sign in`} onClick={() => toggleStatus(u)} />
                        <span className="ak-faint">{u.is_active ? "Active" : "Blocked"}</span>
                      </>)}
                    </span>)
                  : c === "sidebar" ? <SidebarCell key={c} user={u} onChange={offs => setUsers(p => p.map(x => x._id === u._id ? { ...x, modules_off: offs } : x))} />
                  : <span key={c} className="ak-faint">{fmtDay(u.created_at)}</span>)}
                <span style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
                  <button type="button" className="ak-ic" aria-label={`View ${u.full_name}`} title="View details and actions" data-user-view={u._id} onClick={() => openView(u)}><Ic d={IC.eye} size={15} /></button>
                  {!u.is_closed && (<>
                    <button type="button" className="ak-ic" aria-label={`Edit ${u.full_name}`} title="Edit user" onClick={() => openEdit(u)}><Ic d={IC.edit} size={15} /></button>
                    <button type="button" className="ak-ic" aria-label={`Send ${u.full_name} a password reset`} title="Send password reset" onClick={() => openPw(u)}><Ic d={IC.key} size={15} /></button>
                    <button type="button" className="ak-ic danger" aria-label={`Delete ${u.full_name}`} title="Delete user" onClick={() => setConfirmDel(u)}><Ic d={IC.trash} size={15} /></button>
                  </>)}
                </span>
              </div>
            );
          })}
        <div className="ak-foot">
          <span>Showing {rows.length} of {total}</span><span style={{ flex: 1 }} />
          <label style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>Rows per page
            <select className="ak-sel" style={{ width: 76, height: 32 }} value={perPage} onChange={e => { setPerPage(Number(e.target.value)); setPage(1); }}>{[10, 25, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}</select>
          </label>
          <span>Page {page} of {Math.max(1, Math.ceil(total / perPage))}</span>
          <button type="button" className="ak-ic" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>‹</button>
          <button type="button" className="ak-ic" aria-label="Next page" disabled={page >= Math.ceil(total / perPage)} onClick={() => setPage(p => p + 1)}>›</button>
        </div>
      </section>

      <AddUserForm open={modal === "add"} initialRole={tab} adminCount={counts.admin} onClose={() => setModal(null)} onCreated={onCreated} />

      <Modal open={modal === "edit"} onClose={() => setModal(null)} title="Edit user" T={T}>
        <Input label="Full Name" value={formName} maxLength={100} onChange={e => setFormName(e.target.value)} T={T} placeholder="Full name" />
        {(
          // Read-only: the email is the sign-in and reset address; only the user changes it.
          <div style={{ marginBottom: 14 }}>
            <label style={{ display: "block", color: T.textMuted, fontSize: 11.5, fontWeight: 700, marginBottom: 5, textTransform: "uppercase", letterSpacing: 0.6 }}>Email</label>
            <div style={{ padding: "9px 13px", borderRadius: 9, border: `1px solid ${T.border}`, color: T.textMuted, fontSize: 13.5 }}>{formEmail}</div>
            <div style={{ marginTop: 5, fontSize: 11.5, color: T.textFaint }}>Only the user can change their email.</div>
          </div>
        )}
        <div style={{ marginBottom: 14 }}>
          <label style={{ display: "block", color: T.textMuted, fontSize: 11.5, fontWeight: 700, marginBottom: 5, textTransform: "uppercase", letterSpacing: 0.6 }}>Role</label>
          <select value={formRole} onChange={e => setFormRole(e.target.value)} className="ak-sel">
            <option value="client">Client</option><option value="lawyer">Lawyer</option><option value="admin">Admin</option>
          </select>
          {modal === "edit" && sel && formRole !== sel.role && (
            <div style={{ marginTop: 6, fontSize: 12, color: T.warn, display: "flex", alignItems: "center", gap: 5 }}>
              <Ic d="M12 9v4M12 17h.01" size={13} color={T.warn} /> Role will change from <strong>{sel.role}</strong> → <strong>{formRole}</strong>
            </div>
          )}
          {modal === "edit" && sel && formRole !== sel.role && sel.role !== "admin" && (
            <div style={{ marginTop: 4, fontSize: 11.5, color: T.textFaint }} data-role-open-work-note>
              Not possible while they still have open engagements, cases, payments or upcoming appointments as a {sel.role}.
            </div>
          )}
        </div>
        {promoting && (
          <div data-promote-admin style={{ marginBottom: 14, padding: 12, borderRadius: 12, border: `1px solid ${T.border}`, background: T.fill }}>
            <div style={{ fontSize: 12.5, color: T.textDim, marginBottom: 10, lineHeight: 1.45 }}>
              <strong>An admin sees every user, case, document and report.</strong> Only give this to people who run Attorney.AI.
            </div>
            <label style={{ display: "block", color: T.textMuted, fontSize: 11.5, fontWeight: 700, marginBottom: 5, textTransform: "uppercase", letterSpacing: 0.6 }}>Reason <span style={{ color: T.danger }}>*</span> <span style={{ textTransform: "none", letterSpacing: 0, fontWeight: 600, color: T.textFaint }}>saved in the audit log</span></label>
            <textarea data-promote-reason value={formReason} onChange={e => setFormReason(e.target.value)} maxLength={500} rows={3}
              placeholder="e.g. New team member who will review KYC requests."
              style={{ width: "100%", boxSizing: "border-box", padding: "9px 12px", borderRadius: 10, border: `1px solid ${T.border}`, background: T.inputBg, color: T.text, font: "inherit", fontSize: 13.5, resize: "vertical" }} />
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 10, fontSize: 12.5, color: T.textDim, cursor: "pointer" }}>
              <input type="checkbox" data-promote-confirm checked={formConfirm} onChange={e => setFormConfirm(e.target.checked)} style={{ marginTop: 2 }} />
              I understand this person will see all users, cases and documents.
            </label>
          </div>
        )}
        {sel && sel.role !== "admin" && <UserModules userId={sel._id} T={T} onChange={() => { modulesTouched.current = true; }} />}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Btn T={T} variant="ghost" onClick={() => setModal(null)}>Cancel</Btn>
          <Btn T={T} onClick={saveEdit} disabled={formSaving || !promotionReady}>{formSaving ? "Saving…" : "Save changes"}</Btn>
        </div>
      </Modal>

      <Modal open={modal === "pw"} onClose={() => setModal(null)} title="Send password reset" T={T}>
        <div style={{ fontSize: 13, color: T.textDim, lineHeight: 1.6, marginBottom: 18 }}>
          <strong style={{ color: T.text }}>{sel?.full_name}</strong> will be signed out on every device, their current
          password will stop working, and they will be emailed a link to set a new one. You will not see or choose the password.
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Btn T={T} variant="ghost" onClick={() => setModal(null)}>Cancel</Btn>
          <Btn T={T} icon={IC.key} onClick={savePw} disabled={formSaving}>{formSaving ? "Sending…" : "Sign out and send link"}</Btn>
        </div>
      </Modal>
    </div>
  );
};
