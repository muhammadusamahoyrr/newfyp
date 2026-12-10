'use client';
/* THE INVITED SIGNER'S PAGE, and the only screen in the app that works with no
 * account at all.
 *
 * It lives OUTSIDE `(client)`/`(lawyer)` on purpose: those groups are wrapped in
 * ProtectedRoute, and the whole point of an invitation is that the person
 * holding it has nowhere to log in to. The token in the URL fragment is the
 * entire authority to sign one slot, so it is read once, scrubbed, kept in memory, and
 * sent in the request BODY — never appended to another URL, never stored.
 *
 * What this page must not do is imply the signer's identity was checked. We can
 * show a link was created for an address; we cannot show who opened it, and the
 * copy here says so in both the header and the consent line. */
import React, { useEffect, useRef, useState } from 'react';
import { DARK, LIGHT } from '@/components/shared/themes.js';
import { viewAgreementByInvitation, signAgreementByInvitation, declineAgreementByInvitation, downloadExecutedByInvitation } from '@/lib/api.js';

// The token survives a reload of THIS tab (2026-12-09): the address bar is
// scrubbed on first read, so a reload -- which the server's own messages ask
// for -- used to say "missing its signing token". sessionStorage is per tab
// and gone when the tab closes; it never leaves the browser.
const TOKEN_KEY = 'aai-sign-token';
const PKT_DATE = { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', year: 'numeric' };
import SignaturePad from '@/components/shared/SignaturePad.jsx';
import AgreementBody from '@/components/shared/AgreementBody.jsx';

// The page follows the signer's system theme (light or dark); the agreement
// itself is always on white paper. The signer is a guest with no account, so
// there is no saved preference to read. `t` is set by SignPage before any part
// of the page renders, and every part reads it at render time.
let t = DARK;

function useSystemTheme() {
  const [mode, setMode] = useState('dark');
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const q = window.matchMedia('(prefers-color-scheme: light)');
    const read = () => setMode(q.matches ? 'light' : 'dark');
    read();
    q.addEventListener?.('change', read);
    return () => q.removeEventListener?.('change', read);
  }, []);
  return mode;
}

// The same type as the client's Agreements page (2026-12-07): Hanken Grotesk
// for the page, Literata for the agreement itself, on the same paper.
const UI_FONT = "'Hanken Grotesk', system-ui, sans-serif";
const PAPER_FONT = 'Literata, Georgia, serif';
const FONTS_CSS = "@import url('https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700;800&family=Literata:opsz,wght@7..72,400;7..72,600&display=swap');";

/* `borderColor` is resolved into the shorthand rather than spread alongside it.
 * Mixing the two spellings is what made the shared Card warn in the console --
 * see the note there. Nothing on this page animates its border, so it would not
 * warn today; it is written this way so it cannot start. */
const Card = ({ children, style = {}, ...props }) => {
  const { border, borderColor, ...rest } = style;
  return (
    <div {...props} style={{
      background: t.card,
      border: border ?? `1px solid ${borderColor ?? t.border}`,
      borderRadius: 16,
      padding: '20px 22px', boxShadow: t.shadowCard, ...rest,
    }}>{children}</div>
  );
};

const Field = ({ label, children }) => (
  <div style={{ marginBottom: 14 }}>
    <div style={{
      fontSize: 10.5, fontWeight: 700, color: t.textMuted, letterSpacing: '0.7px',
      textTransform: 'uppercase', marginBottom: 6,
    }}>{label}</div>
    {children}
  </div>
);

const Shell = ({ children }) => (
  <div data-sign-page style={{ minHeight: '100vh', background: t.bg, padding: '32px 16px', fontFamily: UI_FONT }}>
    <style>{FONTS_CSS + '[data-sign-page] button,[data-sign-page] input{font-family:inherit}'}</style>
    <div style={{ maxWidth: 860, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
        <span style={{ fontSize: 22 }}>⚖️</span>
        <span style={{ fontSize: 16, fontWeight: 800, color: t.text }}>Attorney.AI</span>
      </div>
      {children}
    </div>
  </div>
);

const Notice = ({ tone = 'warn', children }) => (
  <Card style={{ background: t[tone] + '12', borderColor: t[tone] + '40' }}>
    <div style={{ fontSize: 13.5, color: t.text, lineHeight: 1.7 }}>{children}</div>
  </Card>
);

function InvitationSigner() {
  // Held in a ref, not state: it should never end up in a render key, a log
  // line or a dependency array that someone later serialises. The fragment is
  // not sent to the frontend server, and is scrubbed before the first request.
  const tokenRef = useRef('');

  const [state, setState] = useState({ loading: true, error: '', doc: null });
  // {method, data} from SignaturePad. This page offered a typed name only,
  // while the person who SENT the agreement could draw or upload. The
  // backend accepted all three on this path the whole time.
  const [sig, setSig] = useState({ method: 'canvas', data: '' });
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  // Decline (2026-12-07): the signer cannot edit the wording -- every signature
  // is over its digest -- so disagreeing means declining with a reason.
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [declineError, setDeclineError] = useState('');
  const [declining, setDeclining] = useState(false);

  // Dev StrictMode runs this effect twice. The first run scrubs the fragment,
  // so the token must be read only once; the second run reuses the ref. The
  // view call itself is a read and is safe to repeat.
  const tokenRead = useRef(false);

  useEffect(() => {
    if (!tokenRead.current) {
      tokenRead.current = true;
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      tokenRef.current = fragment.get('token') || '';
      try {
        if (tokenRef.current) window.sessionStorage.setItem(TOKEN_KEY, tokenRef.current);
        else tokenRef.current = window.sessionStorage.getItem(TOKEN_KEY) || '';
      } catch { /* storage blocked: the fragment alone still works */ }
      if (window.location.hash) {
        window.history.replaceState(
          null, '', `${window.location.pathname}${window.location.search}`);
      }
    }
    if (!tokenRef.current) {
      setState({ loading: false, error: 'This link is missing its signing token. Ask the sender for a new one.', doc: null });
      return;
    }
    let live = true;
    viewAgreementByInvitation(tokenRef.current).then(({ data, error }) => {
      if (!live) return;
      setState({
        loading: false,
        error: error ? (error.message || error.detail || 'This link is no longer valid.') : '',
        doc: data || null,
      });

    });
    return () => { live = false; };
  }, []);

  // Re-read where the agreement stands (2026-12-09): after a refused signature
  // the page used to keep showing it pending with an active Sign button.
  const refresh = async () => {
    const { data, error } = await viewAgreementByInvitation(tokenRef.current);
    if (data) setState(s => ({ ...s, doc: data }));
    return { data, error };
  };
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const download = async () => {
    setDownloading(true); setDownloadError('');
    const { error } = await downloadExecutedByInvitation(tokenRef.current);
    setDownloading(false);
    if (error) setDownloadError(typeof error === 'string' ? error : (error.message || 'Download failed'));
  };

  const submit = async () => {
    if (!sig.data) return;
    setBusy(true);
    const { data, error } = await signAgreementByInvitation({
      token: tokenRef.current,
      method: sig.method,
      signature_data: sig.data,
      consent: true,
    });
    setBusy(false);
    if (error) {
      const message = error.message || error.detail || 'Could not record your signature.';
      await refresh();
      setState(s => ({ ...s, error: message }));
      return;
    }
    setDone(true);
    setState(s => ({ ...s, doc: data || s.doc, error: '' }));
  };

  const decline = async () => {
    const reason = declineReason.trim();
    if (reason.length < 5) { setDeclineError('Tell the sender why (at least 5 characters).'); return; }
    setDeclining(true);
    setDeclineError('');
    const { data, error } = await declineAgreementByInvitation({ token: tokenRef.current, reason });
    setDeclining(false);
    if (error) {
      setDeclineError(error.message || error.detail || 'Could not record your decision.');
      return;
    }
    setDeclineOpen(false);
    setState(s => ({ ...s, doc: data || s.doc, error: '' }));
  };

  if (state.loading) {
    return <Shell><Card><div style={{ color: t.textMuted, fontSize: 13.5 }}>Opening the agreement…</div></Card></Shell>;
  }

  if (!state.doc) {
    return (
      <Shell>
        <Notice tone="danger">
          <strong style={{ display: 'block', marginBottom: 6 }}>This signing link cannot be opened</strong>
          {state.error || 'The link may have expired, been withdrawn, or already been used.'}
        </Notice>
      </Shell>
    );
  }

  const { doc } = state;
  const you = doc.you || {};
  const already = done || you.signed;
  const declined = doc.status === 'cancelled' ? (doc.declined || {}) : null;
  // Open for a decision: not signed by me, not ended, and the wording is signable
  // (or not -- then only Decline is offered).
  const open = !already && !declined && doc.status === 'pending';
  const blocked = open && doc.cannot_sign_reason;

  return (
    <Shell>
      {declined && (
        <Card data-declined style={{ background: t.danger + '12', borderColor: t.danger + '40', marginBottom: 16 }}>
          {/* Withdrawn by the sender, or cancelled with the engagement or
              case (2026-12-09): it said "declined" with no reason. */}
          <div style={{ fontSize: 14, fontWeight: 700, color: t.danger, marginBottom: 4 }}>
            {declined.kind === 'withdrawn' ? 'This agreement was withdrawn'
              : declined.kind === 'cancelled' ? 'This agreement was cancelled' : 'This agreement was declined'}
          </div>
          <div style={{ fontSize: 12.5, color: t.textMuted, lineHeight: 1.7 }}>
            {declined.kind === 'withdrawn'
              ? (declined.by_name ? <><strong style={{ color: t.text }}>{declined.by_name}</strong> withdrew it. </> : <>The sender withdrew it. </>)
              : declined.kind === 'cancelled' ? null
              : declined.by_name ? <><strong style={{ color: t.text }}>{declined.by_name}</strong> declined it. </> : null}
            {declined.reason ? <>Reason: “{declined.reason}”. </> : null}
            {declined.kind === 'withdrawn' || declined.kind === 'cancelled'
              ? 'It can no longer be signed.' : 'It can no longer be signed. The sender has been told.'}
          </div>
        </Card>
      )}

      {blocked && (
        <Card data-cannot-sign style={{ background: t.warn + '12', borderColor: t.warn + '40', marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: t.warn, marginBottom: 4 }}>This agreement cannot be signed</div>
          <div style={{ fontSize: 12.5, color: t.textMuted, lineHeight: 1.7 }}>{doc.cannot_sign_reason}</div>
        </Card>
      )}

      {already && (
        <Card style={{ background: t.success + '12', borderColor: t.success + '40', marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: t.success, marginBottom: 4 }}>✅ Your signature is recorded</div>
          <div style={{ fontSize: 12.5, color: t.textMuted, lineHeight: 1.7 }}>
            Nothing further is needed from you. The sender can see that you signed.
            {doc.status === 'executed' ? ' Everyone has signed, so the signed copy is ready.' : ' When everyone has signed, this same link lets you download the signed copy.'}
          </div>
          {doc.can_download && (
            <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10 }}>
              <button type="button" data-download-executed onClick={download} disabled={downloading}
                style={{ padding: '8px 16px', borderRadius: 999, border: 0, cursor: downloading ? 'wait' : 'pointer',
                  background: t.primary, color: '#06231B', fontWeight: 700, fontSize: 13 }}>
                {downloading ? 'Preparing…' : 'Download signed copy (PDF)'}
              </button>
              {downloadError && <span role="alert" style={{ fontSize: 12.5, color: t.danger }}>{downloadError}</span>}
            </div>
          )}
        </Card>
      )}

      <Card style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 17, fontWeight: 800, color: t.text, marginBottom: 6 }}>{doc.title || 'Agreement'}</div>
        <div style={{ fontSize: 12, color: t.textMuted, lineHeight: 1.7 }}>
          You were invited to sign this at <strong style={{ color: t.text }}>{you.email}</strong>.
          {/* SAID TO THE SIGNER, not only recorded. Whoever relies on this
              signature later should not be the first person to learn that we
              never checked who opened the link. */}
          {' '}We can show this link was created for that address — we do not verify who signs it.
        </div>
        {doc.expires_at && open && (
          <div style={{ fontSize: 12, color: t.warn, marginTop: 8 }}>
            This link stops working for signing on {new Date(doc.expires_at).toLocaleDateString('en-GB', PKT_DATE)}.
          </div>
        )}
      </Card>

      {/* The agreement on paper, exactly as the client sees it on Agreements. */}
      <article data-agreement-paper style={{ marginBottom: 16, padding: '56px 72px', borderRadius: 4,
        background: '#FBFAF6', color: '#1E1C21', fontFamily: PAPER_FONT,
        boxShadow: t === LIGHT
          ? '0 1px 2px rgba(15,76,74,.12), 0 18px 40px -24px rgba(15,76,74,.35)'
          : '0 1px 3px rgba(0,0,0,.4), 0 24px 50px -24px rgba(0,0,0,.7)' }}>
        <div style={{ textAlign: 'center', fontFamily: UI_FONT, fontSize: 11.5, fontWeight: 700, letterSpacing: '.18em', color: '#7F7B85' }}>
          AGREEMENT
        </div>
        <h2 style={{ margin: '8px 0 18px', textAlign: 'center', fontSize: 22, fontWeight: 600, lineHeight: 1.3, color: '#1E1C21' }}>{doc.title || 'Agreement'}</h2>
        {Array.isArray(doc.parties) && doc.parties.length > 0 && (
          <p style={{ margin: '0 0 16px', fontSize: 14.5, color: '#5A5660' }}>
            Between {doc.parties.map((p, i) => (
              <span key={i}>{i > 0 && (i === doc.parties.length - 1 ? ' and ' : ', ')}<b style={{ color: '#1E1C21' }}>{p.full_name || 'Invited signer'}</b></span>
            ))}.
          </p>
        )}
        <AgreementBody body={doc.body_html} format={doc.body_format} empty="(No content)"
          style={{ background: 'transparent', border: 0, padding: 0, fontSize: 17, lineHeight: 1.85, color: '#1E1C21', fontFamily: PAPER_FONT }} />
      </article>

      {Array.isArray(doc.parties) && doc.parties.length > 0 && (
        <Card style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: t.text, marginBottom: 10 }}>Who signs this</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {doc.parties.map((p, i) => (
              <div key={i} style={{
                display: 'flex', alignItems: 'center', gap: 7, padding: '6px 11px',
                borderRadius: 10, background: p.signed ? t.success + '12' : t.inputBg,
                border: `1px solid ${p.signed ? t.success + '40' : t.border}`,
              }}>
                <span data-party-mark={p.signed ? 'signed' : 'pending'} aria-hidden="true" style={{ display: 'inline-flex' }}>
                  {p.signed
                    ? <svg width="13" height="13" viewBox="0 0 24 24"><path d="m5 12 4.5 4.5L19 7" fill="none" stroke={t.success} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    : <svg width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="3.6" fill="none" stroke={t.textMuted} strokeWidth="1.6" /></svg>}
                </span>
                <span style={{ fontSize: 12, color: t.text }}>{p.full_name || 'Invited signer'}</span>
                <span style={{ fontSize: 10, color: p.signed ? t.success : t.textMuted }}>
                  {p.signed ? 'signed' : 'pending'}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {open && !blocked && (
        <Card style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: t.text, marginBottom: 14 }}>Sign</div>
          <Field label="Draw, type or upload your signature">
            <SignaturePad height={150} onChange={setSig} />
          </Field>

          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', marginBottom: 16 }}>
            <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}
              style={{ marginTop: 3, accentColor: t.primary, width: 16, height: 16 }} />
            <span style={{ fontSize: 12.5, color: t.textMuted, lineHeight: 1.7 }}>
              I have read this document and I intend the signature above to be my
              signature on it.
            </span>
          </label>

          {state.error && (
            <div style={{
              padding: '10px 13px', borderRadius: 10, marginBottom: 14,
              background: t.danger + '14', border: `1px solid ${t.danger}40`,
              fontSize: 12.5, color: t.danger,
            }}>{state.error}</div>
          )}

          <button disabled={busy || !consent || !sig.data} onClick={submit}
            style={{
              width: '100%', padding: '13px 20px', borderRadius: 12, border: 'none',
              background: (!consent || !sig.data) ? t.border : t.primary,
              color: (!consent || !sig.data) ? t.textMuted : '#1A2E35',
              fontSize: 14, fontWeight: 800,
              cursor: (busy || !consent || !sig.data) ? 'not-allowed' : 'pointer',
            }}>
            {busy ? 'Recording…' : 'Sign this agreement'}
          </button>

          <div style={{ fontSize: 11, color: t.textMuted, marginTop: 12, lineHeight: 1.7 }}>
            On submission we record your signature, the time, your IP address where
            it can be determined, and a hash of the document text.
            {' '}Signature encrypted at rest with AES-256-GCM.
          </div>
        </Card>
      )}

      {open && (
        <Card data-decline-card>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: t.text }}>Don't agree with the wording?</div>
              <div style={{ fontSize: 12.5, color: t.textMuted, lineHeight: 1.7, marginTop: 2 }}>
                You cannot change it here: everyone signs the same text. Decline and tell the sender what to change; they can send a corrected agreement.
              </div>
            </div>
            {!declineOpen && (
              <button type="button" data-decline-open onClick={() => { setDeclineOpen(true); setDeclineError(''); }}
                style={{ padding: '10px 18px', borderRadius: 12, border: 'none', background: t.danger, color: '#fff', fontSize: 13.5, fontWeight: 800, cursor: 'pointer' }}>
                Decline
              </button>
            )}
          </div>
          {declineOpen && (
            <div style={{ marginTop: 14 }}>
              <Field label="Reason (the sender will read this)">
                <textarea data-decline-reason value={declineReason} maxLength={500} rows={3}
                  onChange={e => { setDeclineReason(e.target.value); setDeclineError(''); }}
                  placeholder="e.g. The salary in clause 3 is not what we agreed. Please correct it and send again."
                  style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10, border: `1px solid ${t.border}`,
                    background: t.inputBg, color: t.text, fontSize: 13.5, lineHeight: 1.6, fontFamily: 'inherit', resize: 'vertical' }} />
              </Field>
              {declineError && (
                <div role="alert" style={{ padding: '10px 13px', borderRadius: 10, marginBottom: 12, background: t.danger + '14',
                  border: `1px solid ${t.danger}40`, fontSize: 12.5, color: t.danger }}>{declineError}</div>
              )}
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" data-decline-submit disabled={declining} onClick={decline}
                  style={{ padding: '11px 18px', borderRadius: 12, border: 'none', background: t.danger, color: '#fff', fontSize: 13.5, fontWeight: 800, cursor: declining ? 'not-allowed' : 'pointer' }}>
                  {declining ? 'Declining…' : 'Decline this agreement'}
                </button>
                <button type="button" onClick={() => setDeclineOpen(false)} disabled={declining}
                  style={{ padding: '11px 18px', borderRadius: 12, border: 'none', background: t.inputBg, color: t.text, fontSize: 13.5, fontWeight: 700, cursor: 'pointer' }}>
                  Keep it
                </button>
              </div>
              <div style={{ fontSize: 11, color: t.textMuted, marginTop: 10, lineHeight: 1.7 }}>
                Declining ends this agreement for everyone. It cannot be undone; the sender can send a new one.
              </div>
            </div>
          )}
        </Card>
      )}
    </Shell>
  );
}

export default function SignPage() {
  t = useSystemTheme() === 'light' ? LIGHT : DARK;
  return <InvitationSigner />;
}
