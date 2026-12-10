'use client';
// Admin account: change the admin's own password.
//
// /admin/account-settings used to render the dashboard and this file was an
// empty stub, so an admin had no screen to change their own password. The
// server endpoint is the same one lawyers and clients use; changing the
// password ends every session, so the admin is signed out afterwards.
import { useState } from 'react';
import { changePassword } from '@/lib/api.js';
import { useAuth } from '@/context/AuthContext.jsx';
import { Btn, Input, Avatar } from '@/components/admin/AdminComponent.jsx';
import { PageHeader } from '@/components/admin/adminKit.jsx';

export function AccountSettings({ T }) {
  const { logout, user } = useAuth();
  const [pwd, setPwd] = useState({ current: '', next: '', confirm: '' });
  const [issue, setIssue] = useState(null);
  const [saving, setSaving] = useState(false);

  const set = (k) => (e) => setPwd(p => ({ ...p, [k]: e.target.value }));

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

  return (
    <div data-admin-account>
      <PageHeader title="Account" sub="Your admin sign-in. Changing the password signs you out on every device." />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 16, alignItems: 'start', maxWidth: 1040 }}>
      <div className="ak-card" style={{ padding: 22 }}>
        <b style={{ fontSize: 16 }}>Signed in as</b>
        <div className="ak-nm" style={{ marginTop: 14 }}>
          <Avatar name={user?.full_name || user?.email || 'Admin'} size={40} />
          <span style={{ minWidth: 0 }}><b>{user?.full_name || 'Admin'}</b><small>{user?.email} · Admin</small></span>
        </div>
      </div>
      <div className="ak-card" style={{ padding: 22 }}>
        <b style={{ fontSize: 16, display: 'block', marginBottom: 14 }}>Change password</b>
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
      </div>
    </div>
  );
}

export default AccountSettings;
