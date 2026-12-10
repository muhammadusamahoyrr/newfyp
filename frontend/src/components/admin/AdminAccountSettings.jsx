'use client';
// Admin account: the admin's own profile, password and signed-in devices.
//
// /admin/account-settings used to render the dashboard and this file was an
// empty stub, so an admin had no screen to change their own password. The
// server endpoint is the same one lawyers and clients use; changing the
// password ends every session, so the admin is signed out afterwards.
//
// 2026-12-10: the page only showed the name and a password form. It now also
// edits the admin's name and phone (PATCH /users/me, the same route lawyers
// and clients use) and lists the devices signed in to this admin account with
// the shared SessionsPanel (GET/DELETE /auth/sessions). The email is shown,
// not edited: it is the sign-in identity and has no verified-change flow.
import { useEffect, useState } from 'react';
import { changePassword, updateMe } from '@/lib/api.js';
import { useAuth } from '@/context/AuthContext.jsx';
import { Btn, Input, Avatar } from '@/components/admin/AdminComponent.jsx';
import { PageHeader } from '@/components/admin/adminKit.jsx';
import SessionsPanel from '@/components/shared/SessionsPanel.jsx';

/** The profile fields to send: only what changed; a blank phone clears it. */
export function profileChanges(user, form) {
  const out = {};
  const name = (form.name || '').trim();
  const phone = (form.phone || '').trim();
  if (name !== (user?.full_name || '')) out.full_name = name;
  if (phone !== (user?.phone || '')) out.phone = phone || null;
  return out;
}

export function AccountSettings({ T }) {
  const { logout, user, updateUser } = useAuth();
  const [pwd, setPwd] = useState({ current: '', next: '', confirm: '' });
  const [issue, setIssue] = useState(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({ name: user?.full_name || '', phone: user?.phone || '' });
  const [profileMsg, setProfileMsg] = useState(null);   // { ok, text }
  const [profileSaving, setProfileSaving] = useState(false);
  // The account loads after the page on a refresh: fill the form once it does.
  useEffect(() => {
    setForm({ name: user?.full_name || '', phone: user?.phone || '' });
  }, [user?._id, user?.full_name, user?.phone]);

  // Save is offered only when something differs from the stored profile.
  const dirty = Object.keys(profileChanges(user, form)).length > 0;
  const set = (k) => (e) => setPwd(p => ({ ...p, [k]: e.target.value }));
  const setF = (k) => (e) => { setProfileMsg(null); setForm(f => ({ ...f, [k]: e.target.value })); };

  const saveProfile = async () => {
    setProfileMsg(null);
    const changes = profileChanges(user, form);
    if (!Object.keys(changes).length) return;      // the button is disabled then
    if ('full_name' in changes && changes.full_name.length < 2) {
      return setProfileMsg({ ok: false, text: 'Enter your full name (at least 2 characters).' });
    }
    setProfileSaving(true);
    const { data, error } = await updateMe(changes);
    setProfileSaving(false);
    if (error) return setProfileMsg({ ok: false, text: error.message || 'Could not save your details.' });
    updateUser?.({ full_name: data?.full_name ?? changes.full_name ?? user?.full_name, phone: data?.phone ?? null });
    setProfileMsg({ ok: true, text: 'Saved.' });
  };

  const save = async () => {
    setIssue(null);
    if (!pwd.current || !pwd.next) return setIssue('Enter your current password and a new one.');
    if (pwd.next !== pwd.confirm) return setIssue('The new passwords do not match.');
    if (pwd.next === pwd.current) return setIssue('Choose a password different from the current one.');
    setSaving(true);
    const { error } = await changePassword(pwd.current, pwd.next);
    setSaving(false);
    if (error) return setIssue(error.message || 'Password change failed.');
    // Every session was revoked by the server, this one included.
    try { await logout(); } catch { /* already signed out */ }
    window.location.assign('/login');
  };

  const signedOut = async () => {
    try { await logout(); } catch { /* already signed out */ }
    window.location.assign('/login');
  };

  return (
    <div data-admin-account>
      <PageHeader title="Account" sub="Your admin details, password and the devices signed in to this account." />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 16, alignItems: 'start', maxWidth: 1040 }}>
      <div className="ak-card" style={{ padding: 22 }} data-admin-profile>
        <b style={{ fontSize: 16 }}>Your details</b>
        <div className="ak-nm" style={{ margin: '14px 0 18px' }}>
          <Avatar name={user?.full_name || user?.email || 'Admin'} size={40} />
          <span style={{ minWidth: 0 }}><b>{user?.full_name || 'Admin'}</b><small>{user?.email} · Admin</small></span>
        </div>
        <Input T={T} label="Full name" value={form.name} onChange={setF('name')} maxLength={100} autoComplete="name" />
        <Input T={T} label="Phone" type="tel" value={form.phone} onChange={setF('phone')} placeholder="03XX XXXXXXX" autoComplete="tel" />
        {profileMsg && <div role={profileMsg.ok ? 'status' : 'alert'} style={{ color: profileMsg.ok ? T.success : T.danger, fontSize: 12.5, margin: '0 0 12px' }}>{profileMsg.text}</div>}
        <Btn T={T} onClick={saveProfile} disabled={profileSaving || !dirty}>{profileSaving ? 'Saving…' : 'Save details'}</Btn>
      </div>
      <div className="ak-card" style={{ padding: 22 }}>
        <b style={{ fontSize: 16, display: 'block', marginBottom: 4 }}>Change password</b>
        <div style={{ color: T.textMuted, fontSize: 12.5, marginBottom: 14 }}>Changing it signs you out on every device.</div>
        {/* For password managers: whose password this is, so the browser does not
            put the email into a search box elsewhere (2026-12-09). */}
        <input type="text" name="username" autoComplete="username" value={user?.email || ''} readOnly hidden aria-hidden="true" tabIndex={-1} data-pw-username />
        <Input T={T} label="Current password" type="password" autoComplete="current-password" value={pwd.current} onChange={set('current')} />
        <Input T={T} label="New password" type="password" autoComplete="new-password" value={pwd.next} onChange={set('next')}
          placeholder="8+ characters, a number, a capital letter and a symbol (@ # ! -)" />
        <Input T={T} label="Confirm new password" type="password" autoComplete="new-password" value={pwd.confirm} onChange={set('confirm')} />
        {issue && <div role="alert" style={{ color: T.danger, fontSize: 12.5, margin: '0 0 12px' }}>{issue}</div>}
        <Btn T={T} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Change password'}</Btn>
      </div>
      <div className="ak-card" style={{ padding: 22, gridColumn: '1 / -1' }} data-admin-sessions>
        <b style={{ fontSize: 16, display: 'block', marginBottom: 4 }}>Signed-in devices</b>
        <SessionsPanel t={T} onSignedOut={signedOut} />
      </div>
      </div>
    </div>
  );
}
