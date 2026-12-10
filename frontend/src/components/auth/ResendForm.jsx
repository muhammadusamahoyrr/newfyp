'use client';
import React, { useState } from 'react';
import { authResendVerification, authVerifyEmailCode } from '@/lib/api.js';
import { Icon, Notice, PillInput, PrimaryButton } from '@/components/auth/AuthShell.jsx';

// Ask for a new email-confirmation link. The server answers the same for every
// address, so `onSent` never means "this account exists".
export function ResendForm({ initialEmail = '', onSent }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (e) => {
    e?.preventDefault();
    if (!email.trim()) { setError('Enter the email you signed up with.'); return; }
    setBusy(true); setError('');
    const { error: err } = await authResendVerification(email.trim());
    setBusy(false);
    if (err) { setError(err.message || 'Could not send a new link. Please try again.'); return; }
    onSent(email.trim());
  };
  return (
    <form onSubmit={send} noValidate style={{ display: 'contents' }}>
      <Notice>{error}</Notice>
      <PillInput icon={Icon.mail()} label="Email" type="email" placeholder="you@example.com" autoComplete="email"
        value={email} onChange={e => setEmail(e.target.value)} error={!!error} />
      <PrimaryButton type="submit" busy={busy} busyLabel="Sending…">Send a new link</PrimaryButton>
    </form>
  );
}

// Confirm with the 6-digit code from the email instead of the link: at a demo
// the link points at this machine, so it may not open on the reader's phone.
export function CodeForm({ email, onConfirmed }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (e) => {
    e?.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code)) { setError('Enter the 6-digit code from the email.'); return; }
    setBusy(true); setError('');
    const { error: err } = await authVerifyEmailCode(email, code);
    setBusy(false);
    if (err) { setError(err.message || 'That code did not work. Please try again.'); return; }
    onConfirmed();
  };
  return (
    <form onSubmit={send} noValidate style={{ display: 'contents' }} data-code-form>
      <p className="aa-sub" style={{ margin: '4px auto 0' }}>Or enter the 6-digit code from the email</p>
      <Notice>{error}</Notice>
      <PillInput icon={Icon.mail()} label="Confirmation code" inputMode="numeric" autoComplete="one-time-code"
        placeholder="123456" maxLength={6} value={code} error={!!error}
        onChange={e => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }} />
      <PrimaryButton type="submit" busy={busy} busyLabel="Checking…">Confirm with code</PrimaryButton>
    </form>
  );
}

export default ResendForm;
