'use client';
// "Add a user" (2026-12-05, preview v14; compacted after review): the role is
// the Users tab the admin is on (Lawyers / Clients / Admins), so the form
// shows only that role's fields:
//  - lawyer: account, professional (bar number + practice areas required, the
//    same minimum as the lawyer's own onboarding), office & fees (optional);
//  - client: account, and why the admin is adding them (admin-only note);
//  - admin:  account, a written reason and an "I understand" box.
// The server enforces the same rules (AdminUserCreate). No password is ever
// typed: the new user is emailed a link to set their own.
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Ic } from "./components.jsx";
import { IC } from "./icons.js";
import { adminCreateUser } from "@/lib/api.js";
import { toPkPhone } from "@/lib/phone.js";

const AREAS = ["civil", "criminal", "family", "constitutional", "property", "corporate", "banking", "tax", "labour", "cyber"];
const PROVINCES = [["punjab", "Punjab"], ["sindh", "Sindh"], ["kpk", "KPK"], ["balochistan", "Balochistan"], ["federal", "Federal (Islamabad)"]];
const SOURCES = [["office", "Walked into an office"], ["phone", "Phone call"], ["referral", "Referred by a lawyer"], ["cannot_sign_up", "Could not sign up"], ["other", "Other"]];
const ROLES = [
  ["lawyer", "Lawyer", "Shown to clients once their profile is complete", IC.balance, "var(--ak-teal-ink)"],
  ["client", "Client", "Can post cases and hire lawyers", IC.users, "var(--ak-blue)"],
  ["admin", "Admin", "Full access to this panel", IC.shield, "var(--ak-violet)"],
];
const NEXT = {
  lawyer: ["We email a link to set a password. You never see it.",
    "Clients can find, book or hire them only after they set a password and sign in.",
    "They upload bar card and CNIC on their profile; you review them in KYC."],
  client: ["We email a link to set a password. You never see it.",
    "Anything you leave empty, they are asked to add on their profile.",
    "They can post a case and hire a lawyer right away."],
  admin: ["We email a link to set a password. You never see it.",
    "Your name, the reason and the time go into the audit log.",
    "Switch them off any time in Users → Admins."],
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BAR_RE = /^[A-Za-z0-9][A-Za-z0-9\-/ .]*[A-Za-z0-9]$/;
const EMPTY = { name: "", email: "", phone: "", province: "", bar: "", exp: "", areas: [], city: "", fee: "", address: "", bio: "", source: "", note: "", reason: "", confirm: false };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

const CSS = `
.au-shade{position:fixed;inset:0;z-index:80;background:rgba(10,12,14,.5);display:flex;align-items:center;justify-content:center;padding:16px}
.au{width:min(960px,100%);max-height:100%;display:flex;flex-direction:column;overflow:hidden;border-radius:18px;background:var(--ak-bg);border:1px solid var(--ak-line);box-shadow:0 30px 70px -20px rgba(0,0,0,.55);color:var(--ak-ink)}
.au-h{background:var(--ak-card);padding:12px 18px;border-bottom:1px solid var(--ak-line)}
.au-top{display:flex;align-items:center;gap:12px}.au-top h2{margin:0;font-size:18px;font-weight:800;line-height:1.2}.au-top p{margin:2px 0 0;color:var(--ak-muted);font-size:12.5px}
.au-ri{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;flex:none;background:var(--ak-fill)}
.au-x{margin-left:auto;width:32px;height:32px;border-radius:50%;border:0;background:var(--ak-fill-h);color:var(--ak-ink);display:grid;place-items:center;cursor:pointer;flex:none}
.au-b{flex:1 1 auto;min-height:0;display:grid;grid-template-columns:1fr 240px;gap:12px;padding:12px 18px;overflow:hidden}
.au-form,.au-side{min-height:0;overflow:auto;display:grid;gap:10px;align-content:start;padding-right:2px}
.au-sec{background:var(--ak-card);border:1px solid var(--ak-line);border-radius:14px;padding:12px 14px}
.au-sh{display:flex;align-items:baseline;gap:8px;margin-bottom:9px}
.au-sh .n{font-size:11px;font-weight:800;color:#C2643A;letter-spacing:.06em}.au-sh b{font-size:11.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase}
.au-sh small{margin-left:auto;color:var(--ak-faint);font-size:11.5px}
.au-ok{margin-left:auto;font-size:11px;font-weight:800;color:var(--ak-brand);background:color-mix(in srgb,var(--ak-brand) 12%,transparent);border-radius:999px;padding:2px 8px}
.au-g2{display:grid;grid-template-columns:1fr 1fr;gap:10px}.au-mt{margin-top:10px}
.au-f>label,.au-lab{display:block;font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--ak-muted);margin-bottom:5px}
.au-f>label em{color:var(--ak-red);font-style:normal}.au-f>label span{text-transform:none;letter-spacing:0;font-weight:600;color:var(--ak-faint);margin-left:4px}
.au-in{display:flex;align-items:center;height:36px;border:1.5px solid var(--ak-line);border-radius:10px;background:var(--ak-input);padding:0 11px;gap:8px}
.au-in:focus-within{border-color:var(--ak-brand);box-shadow:0 0 0 3px color-mix(in srgb,var(--ak-brand) 14%,transparent)}
.au-in input,.au-in select{flex:1;min-width:0;border:0;background:transparent;font:inherit;font-size:13.5px;color:var(--ak-ink);outline:0;height:100%}
.au-in select option{color:#1E1C21}
.au-in .pre{font-weight:700;color:var(--ak-dim);padding-right:8px;border-right:1px solid var(--ak-line);font-size:12.5px}
.au-in .post{color:var(--ak-faint);font-size:12px;font-weight:700}
.au-in[data-good="true"]{border-color:color-mix(in srgb,var(--ak-brand) 55%,transparent)}
.au-hint{font-size:11.5px;color:var(--ak-faint);margin-top:4px}.au-hint.ok{color:var(--ak-brand)}
.au textarea{width:100%;min-height:58px;border:1.5px solid var(--ak-line);border-radius:10px;background:var(--ak-input);padding:8px 11px;font:inherit;font-size:13.5px;color:var(--ak-ink);resize:vertical;outline:0}
.au textarea:focus{border-color:var(--ak-brand)}
.au-areas{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.au-area{height:32px;border-radius:9px;border:1.5px solid var(--ak-line);background:var(--ak-card);font:inherit;font-weight:700;font-size:12.5px;cursor:pointer;color:var(--ak-dim)}
.au-area[aria-pressed="true"]{background:var(--ak-mint);border-color:transparent;color:var(--ak-on-mint)}
.au-seg{display:flex;flex-wrap:wrap;gap:6px}
.au-seg button{height:30px;padding:0 12px;border-radius:999px;border:0;background:var(--ak-fill-h);font:inherit;font-weight:700;font-size:12.5px;cursor:pointer;color:var(--ak-ink)}
.au-seg button[aria-pressed="true"]{background:var(--ak-mint);color:var(--ak-on-mint)}
.au-warn{display:flex;gap:10px;padding:10px 12px;border-radius:12px;background:color-mix(in srgb,var(--ak-gold) 14%,transparent);border:1px solid color-mix(in srgb,var(--ak-gold) 40%,transparent);font-size:12.5px;color:var(--ak-dim);line-height:1.45}
.au-who{margin-top:8px;padding:8px 12px;border-radius:10px;background:color-mix(in srgb,var(--ak-violet) 10%,transparent);color:var(--ak-dim);font-size:12.5px}
.au-cb{display:flex;gap:8px;align-items:flex-start;margin-top:10px;font-size:12.5px;color:var(--ak-dim);cursor:pointer}.au-cb input{width:16px;height:16px;accent-color:#0E8A5F;margin-top:1px}
.au-card{background:var(--ak-card);border:1px solid var(--ak-line);border-radius:14px;padding:12px 14px}
.au-card h4{margin:0 0 8px;font-size:10.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--ak-muted)}
.au-pct{display:flex;align-items:baseline;gap:6px}.au-pct b{font-size:22px;font-weight:800;color:var(--ak-teal-ink)}.au-pct span{color:var(--ak-muted);font-size:12px}
.au-bar{height:6px;border-radius:999px;background:var(--ak-fill);overflow:hidden;margin-top:6px}.au-bar div{height:100%;border-radius:999px;background:linear-gradient(90deg,#C9962B,#0E8A5F);transition:width .3s}
.au-chk{display:grid;gap:5px;margin-top:9px;font-size:12.5px}.au-chk div{display:flex;gap:7px;align-items:center;color:var(--ak-muted)}
.au-chk i{width:15px;height:15px;border-radius:50%;border:1.5px solid var(--ak-line-hi);display:grid;place-items:center;flex:none}
.au-chk .d{color:var(--ak-ink)}.au-chk .d i{background:var(--ak-brand);border-color:var(--ak-brand);color:#fff}
.au-pv .cv{height:34px;border-radius:10px 10px 0 0;background:var(--ak-mint)}.au-pv .pb{border:1px solid var(--ak-line);border-top:0;border-radius:0 0 10px 10px;padding:0 11px 10px}
.au-pv .pa{width:36px;height:36px;border-radius:50%;background:#1F5C60;color:#fff;display:grid;place-items:center;font-weight:800;font-size:12.5px;margin-top:-18px;border:3px solid var(--ak-card)}
.au-pv b{display:block;margin-top:4px;font-size:13.5px}.au-pv small{display:block;color:var(--ak-muted);font-size:11.5px;margin-top:1px}
.au-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}.au-tags span{font-size:11px;font-weight:700;padding:2px 7px;border-radius:999px;background:color-mix(in srgb,var(--ak-teal-ink) 14%,transparent);color:var(--ak-teal-ink)}
.au-st{display:inline-block;margin-top:6px;font-size:10.5px;font-weight:800;padding:2px 8px;border-radius:999px;background:var(--ak-fill);color:var(--ak-muted)}
.au-rows{display:grid;gap:5px;font-size:12.5px}.au-rows div{display:flex;justify-content:space-between;gap:8px;padding:6px 9px;border-radius:8px;background:var(--ak-bg)}
.au-rows span{color:var(--ak-muted)}.au-rows b{text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.au-rows .no{color:var(--ak-gold)}
.au-steps{display:grid;gap:7px;font-size:12px;color:var(--ak-dim);line-height:1.4}.au-steps div{display:flex;gap:7px}
.au-steps i{font-style:normal;flex:none;width:17px;height:17px;border-radius:50%;background:var(--ak-bg);font-size:10px;font-weight:800;display:grid;place-items:center}
.au-f2{display:flex;align-items:center;gap:8px;padding:9px 18px;background:var(--ak-card);border-top:1px solid var(--ak-line)}
.au-f2 p{margin:0;flex:1;font-size:12.5px;color:var(--ak-muted)}.au-f2 p.err{color:var(--ak-red);font-weight:700}
.au-btn{height:36px;padding:0 18px;border:0;border-radius:999px;font:inherit;font-weight:800;font-size:13.5px;cursor:pointer}
.au-btn.gray{background:var(--ak-fill-h);color:var(--ak-ink)}.au-btn.mint{background:var(--ak-mint);color:var(--ak-on-mint)}.au-btn[disabled]{opacity:.5;cursor:not-allowed}
`;

function Field({ label, req, note, children, hint, hintOk }) {
  return (
    <div className="au-f">
      <label>{label}{req && <em> *</em>}{note && <span>{note}</span>}</label>
      {children}
      {hint && <div className={`au-hint${hintOk ? " ok" : ""}`}>{hint}</div>}
    </div>
  );
}

export function AddUserForm({ open, initialRole = "client", adminCount = null, onClose, onCreated }) {
  const role = initialRole;
  const meta = ROLES.find(x => x[0] === role) || ROLES[1];
  const [f, setF] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { if (open) { setF(EMPTY); setError(null); } }, [open, initialRole]);
  useEffect(() => {
    if (!open) return;
    const esc = e => { if (e.key === "Escape" && !saving) onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open, saving, onClose]);
  const set = (k, v) => { setF(p => ({ ...p, [k]: v })); setError(null); };

  const emailOk = EMAIL_RE.test(f.email.trim());
  const barOk = f.bar.trim().length >= 4 && BAR_RE.test(f.bar.trim());
  const req = useMemo(() => {
    const r = [["Full name", !!f.name.trim()], ["Email", emailOk]];
    if (role === "lawyer") r.push(["Bar license number", barOk], ["Practice area", f.areas.length > 0]);
    if (role === "admin") r.push(["Reason (10+ letters)", f.reason.trim().length >= 10], ["Access confirmed", f.confirm]);
    return r;
  }, [role, f, emailOk, barOk]);
  const optional = role === "lawyer" ? [f.phone, f.province, f.exp, f.city, f.fee] : role === "client" ? [f.phone, f.province, f.source] : [];
  const done = req.filter(r => r[1]).length + optional.filter(Boolean).length;
  const pct = Math.round(done / (req.length + optional.length) * 100);
  const ready = req.every(r => r[1]);
  const initials = (f.name.replace(/^adv\.?\s*/i, "").trim().split(/\s+/).map(w => w[0]).slice(0, 2).join("") || "?").toUpperCase();

  const submit = async () => {
    if (!ready || saving) return;
    const body = { full_name: f.name.trim(), email: f.email.trim(), role };
    if (role !== "admin") {
      const phone = toPkPhone(f.phone);
      if (phone) body.phone = phone;
      if (f.province) body.province = f.province;
    }
    if (role === "lawyer") {
      Object.assign(body, { bar_number: f.bar.trim(), specializations: f.areas });
      if (f.exp !== "") body.experience_years = parseInt(f.exp, 10);
      const fee = parseInt(String(f.fee).replace(/[^\d]/g, ""), 10);
      if (!Number.isNaN(fee)) body.hourly_rate = fee;
      if (f.city.trim()) body.city = f.city.trim();
      if (f.address.trim()) body.address = f.address.trim();
      if (f.bio.trim()) body.bio = f.bio.trim();
    }
    if (role === "client") {
      if (f.source) body.source = f.source;
      if (f.note.trim()) body.note = f.note.trim();
    }
    if (role === "admin") Object.assign(body, { reason: f.reason.trim(), confirm_access: f.confirm });
    setSaving(true);
    const { data, error: err } = await adminCreateUser(body);
    setSaving(false);
    if (err) { setError(err.message || "Could not create the account."); return; }
    onCreated?.(data, body.full_name);
  };

  if (!open) return null;
  // Drawn at the top of the admin app (which carries the theme variables), so
  // the sidebar cannot sit over it. Outside the app (tests) it renders in place.
  const host = typeof document !== "undefined" ? document.querySelector("[data-admin-app]") : null;
  const form = (
    <div className="au-shade" onMouseDown={e => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <style>{CSS}</style>
      <div className="au" role="dialog" aria-modal="true" aria-label={`Add ${role}`} data-add-form data-add-role={role}>
        <div className="au-h">
          <div className="au-top">
            <span className="au-ri" style={{ color: meta[4] }}><Ic d={meta[3]} size={18} color={meta[4]} /></span>
            <div><h2>Add {role}</h2><p>{meta[2]}. They get an email to set their own password.</p></div>
            <button type="button" className="au-x" aria-label="Close" onClick={onClose} disabled={saving}><Ic d={IC.x} size={16} /></button>
          </div>
        </div>

        <div className="au-b">
          <div className="au-form" data-lenis-prevent>
            <section className="au-sec">
              <div className="au-sh"><span className="n">01</span><b>Account</b>{f.name.trim() && emailOk && <span className="au-ok">✓ Done</span>}</div>
              <div className="au-g2">
                <Field label="Full name" req><div className="au-in"><input data-f="name" value={f.name} onChange={e => set("name", e.target.value)} placeholder={role === "lawyer" ? "Adv. Ahmad Khan" : "Full name"} maxLength={120} /></div></Field>
                <Field label="Email" req hint={emailOk ? `The link will go to ${f.email.trim()}` : "The set-password link goes here"} hintOk={emailOk}>
                  <div className="au-in" data-good={emailOk}><input data-f="email" type="email" value={f.email} onChange={e => set("email", e.target.value)} placeholder="name@example.com" /></div>
                </Field>
              </div>
              {role !== "admin" && (
                <div className="au-g2 au-mt">
                  <Field label="Phone" note="optional" hint={role === "client" ? "So their lawyer can call them" : null}>
                    <div className="au-in"><span className="pre">+92</span><input data-f="phone" inputMode="tel" value={f.phone} onChange={e => set("phone", e.target.value)} placeholder="300 1234567" /></div>
                  </Field>
                  <Field label="Province" hint={role === "client" ? "Picks the right laws and lawyers for them" : null}>
                    <div className="au-in"><select data-f="province" value={f.province} onChange={e => set("province", e.target.value)}>
                      <option value="">Choose…</option>{PROVINCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select></div>
                  </Field>
                </div>
              )}
            </section>

            {role === "lawyer" && (<>
              <section className="au-sec">
                <div className="au-sh"><span className="n">02</span><b>Professional</b><small>what clients see</small>{barOk && f.areas.length > 0 && <span className="au-ok">✓ Done</span>}</div>
                <div className="au-g2">
                  <Field label="Bar license number" req hint="At least 4 letters or digits. Adding it here does not verify it.">
                    <div className="au-in" data-good={barOk}><input data-f="bar" value={f.bar} onChange={e => set("bar", e.target.value)} placeholder="PBC/12345/2019" maxLength={64} /></div>
                  </Field>
                  <Field label="Years of experience">
                    <div className="au-in"><input data-f="exp" type="number" min="0" max="70" value={f.exp} onChange={e => set("exp", e.target.value)} placeholder="e.g. 8" /><span className="post">years</span></div>
                  </Field>
                </div>
                <div className="au-f au-mt"><span className="au-lab">Practice areas <em style={{ color: "var(--ak-red)", fontStyle: "normal" }}>*</em> <span style={{ textTransform: "none", letterSpacing: 0, fontWeight: 600, color: "var(--ak-faint)" }}>pick at least one</span></span>
                  <div className="au-areas">
                    {AREAS.map(a => (
                      <button key={a} type="button" className="au-area" data-area={a} aria-pressed={f.areas.includes(a)}
                        onClick={() => set("areas", f.areas.includes(a) ? f.areas.filter(x => x !== a) : [...f.areas, a])}>{cap(a)}</button>
                    ))}
                  </div>
                </div>
              </section>
              <section className="au-sec">
                <div className="au-sh"><span className="n">03</span><b>Office &amp; fees</b><small>optional · the lawyer can fill this later</small></div>
                <div className="au-g2">
                  <Field label="City"><div className="au-in"><input data-f="city" value={f.city} onChange={e => set("city", e.target.value)} placeholder="Lahore" maxLength={80} /></div></Field>
                  <Field label="Starting consultation fee"><div className="au-in"><span className="pre">PKR</span><input data-f="fee" inputMode="numeric" value={f.fee} onChange={e => set("fee", e.target.value)} placeholder="5,000" /></div></Field>
                </div>
                <div className="au-mt"><Field label="Office address"><div className="au-in"><input data-f="address" value={f.address} onChange={e => set("address", e.target.value)} placeholder="e.g. 14 Fane Road, near Lahore High Court" maxLength={200} /></div></Field></div>
                <div className="au-mt"><Field label="About fees" note="shown on their profile"><textarea data-f="bio" value={f.bio} onChange={e => set("bio", e.target.value)} maxLength={1000} placeholder="e.g. First consultation includes a review of your documents." /></Field></div>
              </section>
            </>)}

            {role === "client" && (
              <section className="au-sec">
                <div className="au-sh"><span className="n">02</span><b>Why you are adding them</b><small>optional · only admins see this</small></div>
                <span className="au-lab">How they reached us</span>
                <div className="au-seg">
                  {SOURCES.map(([v, l]) => <button key={v} type="button" data-source={v} aria-pressed={f.source === v} onClick={() => set("source", f.source === v ? "" : v)}>{l}</button>)}
                </div>
                <div className="au-mt"><Field label="Note" note="saved in the audit log"><textarea data-f="note" value={f.note} onChange={e => set("note", e.target.value)} maxLength={500} placeholder="e.g. Elderly client, their son will help them sign in." /></Field></div>
              </section>
            )}

            {role === "admin" && (
              <section className="au-sec">
                <div className="au-sh"><span className="n">02</span><b>Access</b>{f.reason.trim().length >= 10 && f.confirm && <span className="au-ok">✓ Done</span>}</div>
                <div className="au-warn"><Ic d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" size={18} color="var(--ak-gold)" />
                  <span><b>An admin sees every user, case, document and report</b>, can approve KYC, end cases and switch accounts off. There is one admin level only.</span></div>
                {adminCount != null && <div className="au-who" data-admin-count><b>{adminCount} {adminCount === 1 ? "person has" : "people have"}</b> admin access now. This makes <b>{adminCount + 1}</b>.</div>}
                <div className="au-mt"><Field label="Reason" req note="saved in the audit log"><textarea data-f="reason" value={f.reason} onChange={e => set("reason", e.target.value)} maxLength={500} placeholder="e.g. New team member who will review KYC requests." /></Field></div>
                <label className="au-cb"><input type="checkbox" data-f="confirm" checked={f.confirm} onChange={e => set("confirm", e.target.checked)} /><span>I understand this person will see all users, cases and documents.</span></label>
              </section>
            )}
          </div>

          <aside className="au-side" data-lenis-prevent>
            <div className="au-card"><h4>Completion</h4>
              <div className="au-pct"><b data-pct>{pct}%</b><span>of the form filled</span></div>
              <div className="au-bar"><div style={{ width: `${pct}%` }} /></div>
              <div className="au-chk">{req.map(([l, ok]) => <div key={l} className={ok ? "d" : ""} data-req={l}><i>{ok && <Ic d={IC.check} size={11} sw={3} color="#fff" />}</i>{l}</div>)}</div>
            </div>
            {role === "lawyer" && (
              <div className="au-card au-pv"><h4>Clients will see</h4><div className="cv" />
                <div className="pb"><div className="pa">{initials}</div><b>{f.name.trim() || "Full name"}</b>
                  <small>{f.exp ? `${f.exp} years` : "Experience"} · {f.city.trim() || "City"}{f.fee ? ` · from PKR ${f.fee}` : ""}</small>
                  <div className="au-tags">{f.areas.map(a => <span key={a}>{cap(a)}</span>)}</div>
                  <span className="au-st">Bar license not checked</span></div>
              </div>
            )}
            {role === "client" && (
              <div className="au-card"><h4>Their profile on first sign-in</h4>
                <div className="au-rows">{[["Name", f.name.trim()], ["Email", f.email.trim()], ["Phone", toPkPhone(f.phone)], ["Province", (PROVINCES.find(p => p[0] === f.province) || [])[1]]].map(([k, v]) =>
                  <div key={k}><span>{k}</span>{v ? <b>{v}</b> : <b className="no">They will add it</b>}</div>)}</div>
              </div>
            )}
            <div className="au-card"><h4>What happens next</h4>
              <div className="au-steps">{NEXT[role].map((s, i) => <div key={s}><i>{i + 1}</i><span>{s}</span></div>)}</div>
            </div>
          </aside>
        </div>

        <div className="au-f2">
          <p className={error ? "err" : ""} data-add-msg>{error || (ready ? "Ready. They will get the email now." : "Fill the starred fields to continue.")}</p>
          <button type="button" className="au-btn gray" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="au-btn mint" onClick={submit} disabled={!ready || saving} data-add-submit>
            {saving ? "Adding…" : `Add ${role} & send link`}
          </button>
        </div>
      </div>
    </div>
  );
  return host ? createPortal(form, host) : form;
}
