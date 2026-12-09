'use client';
/* The actions an admin can take on a lawyer, at the bottom of the lawyer's
 * details form (2026-12-09). Each one is an existing server action; this only
 * puts them where the admin is already looking instead of the Users page:
 *   View cases       -> Case tracking, filtered to this lawyer
 *   Block / Unblock  -> PATCH /admin/users/{id} {is_active}
 *   Password reset   -> POST /admin/users/{id}/reset-password
 *   Sidebar modules  -> this lawyer's module switches
 *   Revoke approval  -> PATCH /admin/kyc/{id} {approved: false, reason}: hidden
 *                       from clients, upcoming appointments cancelled, both
 *                       sides told (the server does all of it). */
import { useState } from 'react';
import { adminUpdateUser, adminResetPassword, adminProcessKYC } from '@/lib/api.js';
import { UserModules } from './AdminModules.jsx';

export default function LawyerActions({ T, lawyer, go, onChanged, role = "lawyer" }) {
  const client = role === "client";
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [revoking, setRevoking] = useState(false);
  const [reason, setReason] = useState('');
  const [mods, setMods] = useState(false);
  if (!lawyer?.id) return null;
  const closed = lawyer.closed === true;
  const say = (text, ok = true) => setMsg({ text, ok });

  const toggleBlock = async () => {
    const next = !lawyer.isActive;
    if (typeof window !== 'undefined' && !window.confirm(next
      ? `Let ${lawyer.name} sign in again?`
      : `Block ${lawyer.name} from signing in? They are signed out everywhere until you unblock them.`)) return;
    setBusy('block'); setMsg(null);
    const { error } = await adminUpdateUser(lawyer.id, { is_active: next });
    setBusy(null);
    if (error) { say(error.message || 'Could not save.', false); return; }
    onChanged?.({ isActive: next });
    say(next ? `${lawyer.name} can sign in again.` : `${lawyer.name} is blocked from signing in.`);
  };
  const reset = async () => {
    setBusy('reset'); setMsg(null);
    const { data, error } = await adminResetPassword(lawyer.id);
    setBusy(null);
    if (error) { say(error.message || 'Could not send the link.', false); return; }
    say(data?.message || `A link to set a new password was sent to ${lawyer.name}.`, data?.success !== false);
  };
  const revoke = async () => {
    const why = reason.trim();
    if (why.length < 5) { say('Tell the lawyer why (at least 5 characters).', false); return; }
    setBusy('revoke'); setMsg(null);
    const { data, error } = await adminProcessKYC(lawyer.id, false, why);
    setBusy(null);
    if (error) { say(error.message || error.detail || 'Could not revoke.', false); return; }
    setRevoking(false); setReason('');
    onChanged?.({ kyc: 'rejected' });
    say(`Approval revoked: ${lawyer.name} is hidden from clients and was told why.${data?.message?.includes('cancelled') ? ` ${data.message.split('·').slice(1).join('·').trim()}.` : ''}`);
  };

  return (
    <div data-lawyer-actions style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--ak-line)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <span className="ak-lbl" style={{ margin: 0 }}>Actions</span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {go && <button type="button" className="ak-btn fill sm" data-lawyer-cases
          onClick={() => go('cases', client ? { clientId: lawyer.id, clientName: lawyer.name } : { lawyerId: lawyer.id, lawyerName: lawyer.name })}>View cases</button>}
        {go && client && <button type="button" className="ak-btn fill sm" data-client-payments onClick={() => go('payments', { search: lawyer.name })}>View payments</button>}
        {typeof lawyer.isActive === 'boolean' && !closed && (
          <button type="button" className="ak-btn fill sm" data-lawyer-block disabled={!!busy} onClick={toggleBlock}>
            {busy === 'block' ? 'Saving…' : lawyer.isActive ? 'Block sign-in' : 'Unblock'}</button>
        )}
        {!closed && <button type="button" className="ak-btn fill sm" data-lawyer-reset disabled={!!busy} onClick={reset}>{busy === 'reset' ? 'Sending…' : 'Send password reset'}</button>}
        {!closed && <button type="button" className="ak-btn fill sm" data-lawyer-modules aria-expanded={mods} onClick={() => setMods(m => !m)}>Sidebar modules</button>}
        {!client && lawyer.approved && !closed && !revoking && (
          <button type="button" className="ak-btn red sm" data-lawyer-revoke disabled={!!busy} onClick={() => { setRevoking(true); setMsg(null); }}>Revoke approval…</button>
        )}
      </div>
      {revoking && (
        <div data-revoke-form style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <textarea className="ak-ta" maxLength={500} value={reason} onChange={e => setReason(e.target.value)} aria-label="Why approval is revoked"
            placeholder="e.g. The bar council could not confirm this enrolment number." />
          <div className="ak-faint" style={{ fontSize: 12.5 }}>The lawyer is hidden from clients and told why. Their upcoming appointments are cancelled and the clients told.</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ak-btn red sm" data-revoke-confirm disabled={!!busy} onClick={revoke}>{busy === 'revoke' ? 'Revoking…' : 'Revoke & notify'}</button>
            <button type="button" className="ak-btn fill sm" disabled={!!busy} onClick={() => { setRevoking(false); setReason(''); }}>Cancel</button>
          </div>
        </div>
      )}
      {mods && <div data-lawyer-modules-panel><UserModules userId={lawyer.id} T={T} /></div>}
      {msg && <div role={msg.ok ? 'status' : 'alert'} style={{ fontSize: 13, color: msg.ok ? 'var(--ak-brand)' : 'var(--ak-red)' }}>{msg.text}</div>}
      {closed && <div className="ak-faint" style={{ fontSize: 12.5 }}>This account was closed: nothing can be changed on it.</div>}
    </div>
  );
}
