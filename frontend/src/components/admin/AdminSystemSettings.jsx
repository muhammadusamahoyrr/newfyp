'use client';
// System settings (Module 9, 2026-12-05). Each control is enforced by the
// server (app/services/platform_settings.py) and every change is written to
// the admin audit log:
//   sign-ups on/off per role   -> registration refuses that role
//   announcement               -> a banner on every client and lawyer screen
//   lawyer auto-approve        -> the KYC state new lawyer accounts start with
//   free AI chat daily limit   -> the chat refuses the next question
import { useEffect, useState } from 'react';
import { adminGetSettings, adminUpdateSettings, adminListTemplates, adminSetTemplatePlan } from '@/lib/api.js';

const PLAN_OPTS = [['free', 'Free'], ['professional', 'Professional'], ['firm', 'Firm']];
import { Btn } from '@/components/admin/AdminComponent.jsx';
import { PageHeader } from '@/components/admin/adminKit.jsx';
import { ModuleDefaults } from './AdminModules.jsx';

const MAX_ANN = 300;

function Switch({ on, onChange, label, disabled, id }) {
  return (
    <input type="checkbox" role="switch" aria-label={label} data-setting={id} checked={on} disabled={disabled}
      onChange={e => onChange(e.target.checked)} style={{ width: 20, height: 20, accentColor: '#22B3B9', cursor: 'pointer' }} />
  );
}

// Template plans (Module 6), named as on the website: Free, Professional, Firm.
// A lawyer on that plan or higher can use the template; clients see it with
// its plan name, locked. The server enforces it.
function TemplatePrices({ T }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(null);
  const load = async () => {
    const { data, error: e } = await adminListTemplates();
    if (e || !Array.isArray(data?.items)) { setError(e?.message || 'Could not load the templates.'); return; }
    setError(null); setRows(data.items);
  };
  useEffect(() => { load(); }, []);
  const choose = async (row, plan) => {
    setBusy(row.template_type);
    const { error: e } = await adminSetTemplatePlan(row.template_type, plan);
    setBusy(null);
    if (e) { setError(e.message || 'Could not save.'); return; }
    setRows(rs => rs.map(r => (r.template_type === row.template_type ? { ...r, plan, paid: plan !== 'free' } : r)));
  };
  const planOf = r => r.plan || (r.paid ? 'professional' : 'free');
  const shown = (rows || []).filter(r => !q.trim() || `${r.label} ${r.category || ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const paidCount = (rows || []).filter(r => planOf(r) !== 'free').length;
  return (
    <div className="ak-card" data-template-prices style={{ padding: 22, marginTop: 16, maxWidth: 1040, boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 240 }}>
          <b style={{ fontSize: 16 }}>Templates by plan</b>
          <div style={{ fontSize: 12.5, color: 'var(--ak-faint)', marginTop: 3 }}>
            Every template is on the Free plan unless you choose Professional or Firm. A lawyer on that plan or higher can use it; clients see it locked.
            {rows ? ` ${paidCount} of ${rows.length} on a paid plan.` : ''}
          </div>
        </div>
        <input data-template-search value={q} onChange={e => setQ(e.target.value)} placeholder="Search templates"
          style={{ width: 220, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--ak-line)', background: 'var(--ak-pop, transparent)', color: 'inherit', font: 'inherit' }} />
      </div>
      {error && <div role="alert" style={{ color: T.danger, fontSize: 13, marginTop: 10 }}>{error} <Btn T={T} size="sm" onClick={load}>Retry</Btn></div>}
      {!rows && !error && <div style={{ marginTop: 10, opacity: .7 }}>Loading…</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', columnGap: 24, marginTop: 10 }}>
        {shown.map(r => (
          <label key={r.template_type} data-template-row={r.template_type} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: '1px solid var(--ak-line)', cursor: 'pointer' }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontSize: 13.5 }}>{r.label}</b>
              <span style={{ fontSize: 12, color: 'var(--ak-faint)' }}>{r.category ? ` · ${r.category}` : ''}</span>
            </span>
            <select aria-label={`Plan for ${r.label}`} data-template-plan={r.template_type} value={planOf(r)} disabled={busy === r.template_type}
              onChange={e => choose(r, e.target.value)}
              style={{ padding: '5px 8px', borderRadius: 8, border: '1px solid var(--ak-line)', background: 'var(--ak-pop, transparent)', fontWeight: 700, font: 'inherit', fontSize: 12.5,
                color: planOf(r) === 'free' ? 'var(--ak-brand)' : 'var(--ak-gold)' }}>
              {PLAN_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        ))}
      </div>
    </div>
  );
}

export function SystemSettings({ T }) {
  const [s, setS] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [ann, setAnn] = useState('');
  const [limit, setLimit] = useState('');

  const load = async () => {
    setLoadError(null);
    const { data, error } = await adminGetSettings();
    if (error || !data) { setLoadError(error?.message || 'Could not load the settings.'); return; }
    setS(data); setAnn(data.announcement || ''); setLimit(data.free_chat_daily_limit ? String(data.free_chat_daily_limit) : '');
  };
  useEffect(() => { load(); }, []);

  const save = async (key, changes, okText) => {
    setBusy(key); setMsg(null);
    const { data, error } = await adminUpdateSettings(changes);
    setBusy(null);
    if (error || !data) { setMsg({ ok: false, text: error?.message || 'Could not save.' }); return; }
    setS(data); setAnn(data.announcement || ''); setLimit(data.free_chat_daily_limit ? String(data.free_chat_daily_limit) : '');
    setMsg({ ok: true, text: okText });
  };

  if (loadError) return (
    <div data-admin-system-settings>
      <PageHeader title="System settings" sub="Platform-wide controls. Every change is recorded in the audit log." />
      <div className="ak-card" role="alert" style={{ padding: 22 }}>{loadError} <Btn T={T} size="sm" onClick={load}>Retry</Btn></div>
    </div>
  );
  if (!s) return <div data-admin-system-settings style={{ padding: 22, opacity: .7 }}>Loading…</div>;

  const limitNum = limit.trim() === '' ? null : Number(limit);
  const limitBad = limitNum !== null && (!Number.isInteger(limitNum) || limitNum < 1 || limitNum > 500);
  const row = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '12px 0', borderTop: '1px solid var(--ak-line)' };
  const sub = { fontSize: 12.5, color: 'var(--ak-faint)', marginTop: 3 };

  return (
    <div data-admin-system-settings>
      <PageHeader title="System settings" sub="Platform-wide controls. Every change is recorded in the audit log." />
      {msg && <div role={msg.ok ? 'status' : 'alert'} data-settings-msg style={{ margin: '0 0 12px', fontSize: 13, color: msg.ok ? 'var(--ak-brand)' : T.danger }}>{msg.text}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 16, alignItems: 'start', maxWidth: 1040 }}>
        <div className="ak-card" style={{ padding: 22 }}>
          <b style={{ fontSize: 16 }}>Sign-ups</b>
          <div style={sub}>Pause new accounts. People who already have an account can still sign in. Admins can still add users.</div>
          <div style={{ ...row, marginTop: 12 }}>
            <div><b style={{ fontSize: 14 }}>New clients can sign up</b><div style={sub}>{s.client_signups_open ? 'Open' : 'Paused'}</div></div>
            <Switch id="client_signups_open" label="New clients can sign up" on={s.client_signups_open} disabled={busy === 'client'}
              onChange={v => save('client', { client_signups_open: v }, v ? 'Client sign-ups are open.' : 'Client sign-ups are paused.')} />
          </div>
          <div style={row}>
            <div><b style={{ fontSize: 14 }}>New lawyers can sign up</b><div style={sub}>{s.lawyer_signups_open ? 'Open' : 'Paused'}</div></div>
            <Switch id="lawyer_signups_open" label="New lawyers can sign up" on={s.lawyer_signups_open} disabled={busy === 'lawyer'}
              onChange={v => save('lawyer', { lawyer_signups_open: v }, v ? 'Lawyer sign-ups are open.' : 'Lawyer sign-ups are paused.')} />
          </div>
          <div style={row}>
            <div>
              <b style={{ fontSize: 14 }}>Approve new lawyers automatically</b>
              <div style={sub} data-auto-approve-state>
                {s.lawyer_auto_approve === null ? `Using the server default (${s.lawyer_auto_approve_default ? 'on' : 'off'})` : s.lawyer_auto_approve ? 'On: set here' : 'Off: set here'}
                {' · '}New lawyers are listed as "registered", never "verified".
              </div>
            </div>
            <Switch id="lawyer_auto_approve" label="Approve new lawyers automatically" on={!!s.lawyer_auto_approve_effective} disabled={busy === 'auto'}
              onChange={v => save('auto', { lawyer_auto_approve: v }, v ? 'New lawyers will be approved automatically.' : 'New lawyers will wait for KYC review.')} />
          </div>
          {s.lawyer_auto_approve !== null && (
            <button type="button" className="ak-pill" data-auto-approve-reset style={{ marginTop: 6 }}
              onClick={() => save('auto', { lawyer_auto_approve: null }, 'Auto-approve follows the server default again.')}>Use the server default</button>
          )}
        </div>

        <div style={{ display: 'grid', gap: 16 }}>
          <div className="ak-card" style={{ padding: 22 }}>
            <b style={{ fontSize: 16 }}>Announcement</b>
            <div style={sub}>Shown at the top of every client and lawyer screen until you clear it.</div>
            <textarea data-announcement value={ann} maxLength={MAX_ANN} rows={3} onChange={e => setAnn(e.target.value)}
              placeholder="e.g. Attorney.AI will be down for maintenance tonight from 10 pm to 11 pm."
              style={{ width: '100%', marginTop: 12, boxSizing: 'border-box', padding: 10, borderRadius: 10, border: '1px solid var(--ak-line)', background: 'var(--ak-pop, transparent)', color: 'inherit', font: 'inherit', resize: 'vertical' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
              <Btn T={T} size="sm" disabled={busy === 'ann' || ann.trim() === (s.announcement || '')}
                onClick={() => save('ann', { announcement: ann }, ann.trim() ? 'Announcement published.' : 'Announcement cleared.')}>
                {ann.trim() ? 'Publish' : 'Clear announcement'}</Btn>
              <span style={{ fontSize: 12, color: 'var(--ak-faint)' }}>{ann.length}/{MAX_ANN}</span>
            </div>
          </div>

          <div className="ak-card" style={{ padding: 22 }}>
            <b style={{ fontSize: 16 }}>AI chat daily limit</b>
            <div style={sub}>Questions a day for a user without a paid plan. Leave empty for no limit. Resets at midnight, Pakistan time.</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12 }}>
              <input data-chat-limit type="number" min={1} max={500} step={1} value={limit} onChange={e => setLimit(e.target.value)} placeholder="No limit"
                aria-invalid={limitBad} style={{ width: 120, padding: '8px 10px', borderRadius: 10, border: `1px solid ${limitBad ? T.danger : 'var(--ak-line)'}`, background: 'var(--ak-pop, transparent)', color: 'inherit', font: 'inherit' }} />
              <Btn T={T} size="sm" disabled={limitBad || busy === 'limit' || limitNum === (s.free_chat_daily_limit ?? null)}
                onClick={() => save('limit', { free_chat_daily_limit: limitNum }, limitNum ? `Free users can ask ${limitNum} questions a day.` : 'No daily limit.')}>Save</Btn>
            </div>
            {limitBad && <div role="alert" data-limit-error style={{ fontSize: 12.5, color: T.danger, marginTop: 6 }}>A whole number from 1 to 500, or empty for no limit.</div>}
          </div>
        </div>
      </div>
      <ModuleDefaults T={T} />
      <TemplatePrices T={T} />
    </div>
  );
}

export default SystemSettings;
