'use client';
// Where Safepay sends the payer back (2026-12-09). The gateway redirects to
// {FRONTEND_URL}/pay/return/{payment_id} (backend services/payments/safepay.py),
// and there was no such page: a client who had just paid landed on a 404 and
// could think it failed and pay again. This page reads the payment until the
// gateway's webhook settles it, says plainly what happened, and leads back to
// where the payment belongs. It never settles anything itself.
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { getPayment } from '@/lib/api.js';

const POLL_MS = 3000;
const MAX_POLLS = 40;            // about two minutes
const WAITING = new Set(['created', 'pending']);

function backLink(p, role) {
  if (!p) return role === 'lawyer' ? '/lawyer' : '/dashboard';
  if (p.kind === 'subscription') return '/lawyer/settings';
  if (role === 'lawyer') return '/lawyer';
  const q = new URLSearchParams();
  if (p.case_id) { q.set('case', p.case_id); q.set('tab', 'payments'); }
  q.set('payment', p.id);
  return `/tracking?${q.toString()}`;
}

const money = n => `PKR ${Number(n || 0).toLocaleString('en-PK')}`;

export default function PaymentReturn() {
  const { id } = useParams() || {};
  const { user, loading } = useAuth();
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState(null);
  const [gaveUp, setGaveUp] = useState(false);
  const polls = useRef(0);

  useEffect(() => {
    if (loading || !user || !id) return undefined;
    let stop = false;
    let timer = null;
    const read = async () => {
      const { data, error: e } = await getPayment(id);
      if (stop) return;
      if (e || !data) {
        // One failed read is not the answer (2026-12-09): try again a few
        // times before saying so.
        polls.current += 1;
        if (polls.current < MAX_POLLS) { timer = setTimeout(read, POLL_MS); return; }
        setError(e?.message || 'We could not read this payment.'); return;
      }
      setPayment(data);
      if (WAITING.has(data.status)) {
        polls.current += 1;
        if (polls.current >= MAX_POLLS) { setGaveUp(true); return; }
        timer = setTimeout(read, POLL_MS);
      }
    };
    read();
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [id, user, loading]);

  const status = payment?.status;
  const role = user?.role;
  let title = 'Checking your payment…';
  let body = 'This takes a moment while the bank confirms it. Please keep this page open.';
  let tone = '#2EC4D6';
  if (error) { title = 'We could not check this payment'; body = error; tone = '#F09A8F'; }
  else if (status === 'paid') { title = 'Payment received'; body = `${money(payment.amount)} was paid. A receipt is ready in the app.`; tone = '#3EE0A1'; }
  else if (status === 'failed') { title = "The payment didn't go through"; body = 'No money was taken. You can try again from the app.'; tone = '#F09A8F'; }
  else if (status === 'expired') { title = 'This payment request has expired'; body = 'Ask your lawyer to send a new one if it is still due.'; tone = '#F2C35E'; }
  else if (status === 'cancelled') { title = 'This payment request was withdrawn'; body = 'Nothing is owed for it.'; tone = '#F2C35E'; }
  else if (status === 'refunded') { title = 'This payment was refunded'; body = `${money(payment.amount)} was refunded.`; tone = '#F2C35E'; }
  else if (gaveUp) {
    title = 'Still waiting for the bank';
    body = "It can take a few minutes. You'll get a notification when it is confirmed. Please don't pay again in the meantime.";
    tone = '#F2C35E';
  }

  const shell = { minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#403E42', color: '#EAF2F4', fontFamily: '"Hanken Grotesk",system-ui,sans-serif' };
  const card = { width: 'min(460px, 100%)', padding: '28px 26px', borderRadius: 18, background: '#183840', border: '1px solid rgba(150,215,220,.18)', boxShadow: '0 24px 60px -24px rgba(0,0,0,.6)' };
  const btn = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', height: 44, padding: '0 22px', borderRadius: 999, background: 'linear-gradient(135deg,#3EE0A1,#2EC4D6)', color: '#04212A', fontWeight: 800, textDecoration: 'none', marginTop: 20 };

  if (!loading && !user) {
    return (
      <main style={shell}><section style={card} data-pay-return="signed-out">
        <h1 style={{ margin: 0, fontSize: 22 }}>Sign in to see your payment</h1>
        <p style={{ color: '#A9BCC0', lineHeight: 1.5 }}>Your payment is safe either way: it is confirmed by the bank, not by this page.</p>
        <Link href={`/login?next=${encodeURIComponent(`/pay/return/${id || ''}`)}`} style={btn}>Sign in</Link>
      </section></main>
    );
  }

  return (
    <main style={shell}>
      <section style={card} data-pay-return={status || (error ? 'error' : 'checking')} aria-live="polite">
        <span aria-hidden="true" style={{ display: 'block', width: 44, height: 4, borderRadius: 4, background: tone, marginBottom: 16 }} />
        <h1 style={{ margin: 0, fontSize: 22 }}>{title}</h1>
        <p style={{ color: '#A9BCC0', lineHeight: 1.5, marginBottom: 0 }}>{body}</p>
        {payment?.case_snapshot?.title && (
          <p style={{ color: '#7F9AA0', fontSize: 13.5, marginTop: 10 }}>For “{payment.case_snapshot.title}”</p>
        )}
        <Link href={backLink(payment, role)} style={btn} data-pay-return-back>
          {payment?.kind === 'subscription' ? 'Back to my plan' : role === 'lawyer' ? 'Back to the app' : 'Back to my case'}
        </Link>
      </section>
    </main>
  );
}
