'use client';
// System settings (Module 9, 2026-12-05). Each control is enforced by the
// server (app/services/platform_settings.py) and every change is written to
// the admin audit log:
//   sign-ups on/off per role   -> registration refuses that role
//   announcement               -> a banner on every client and lawyer screen
//   lawyer auto-approve        -> the KYC state new lawyer accounts start with
//   free AI chat daily limit   -> the chat refuses the next question
//   modules                    -> what each role's sidebar offers
//   templates                  -> who sees each template, its plan, and the
//                                 admin's own uploaded templates (2026-12-08)
// 2026-12-08: one section at a time, picked from a small tab bar at the top
// (the Users page's tabs, smaller).
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  adminGetSettings, adminUpdateSettings, adminListTemplates, adminSetTemplatePlan, adminSetTemplateAudience,
  adminParseTemplate, adminCreateUploadedTemplate, adminGetUploadedTemplate, adminUpdateUploadedTemplate,
  adminDeleteUploadedTemplate, adminCopyTemplate,
} from '@/lib/api.js';

const PLAN_OPTS = [['free', 'Free'], ['professional', 'Professional'], ['firm', 'Firm']];
import { Btn } from '@/components/admin/AdminComponent.jsx';
import { PageHeader } from '@/components/admin/adminKit.jsx';
import { ModuleDefaults } from './AdminModules.jsx';

const MAX_ANN = 300;

const TABS = [['signups', 'Sign-ups'], ['announcement', 'Announcement'], ['limit', 'AI chat limit'], ['modules', 'Modules'], ['templates', 'Templates']];
const CATEGORIES = ['Property', 'Family', 'Civil', 'Criminal', 'Court', 'Corporate', 'Employment', 'General'];
// Shown to: an uploaded template can go to either role; a built-in one is in
// the clients' Documents only, so it is shown there or hidden.
const AUD_ALL = [['clients', 'Clients'], ['lawyers', 'Lawyers'], ['both', 'Both'], ['hidden', 'Hidden']];
const AUD_BUILTIN = [['clients', 'Clients'], ['hidden', 'Hidden']];
// The lawyers' library (2026-12-09): in Legal Drafting, or hidden.
const AUD_LIBRARY = [['lawyers', 'Lawyers'], ['hidden', 'Hidden']];
const SOURCE_LABEL = { uploaded: 'Uploaded', 'built-in': 'Client built-in', library: 'Lawyer library' };
const AUD_LABEL = { clients: 'Clients', lawyers: 'Lawyers', both: 'Both', hidden: 'Hidden' };
// The Switch menu's one-line hints (short, so the menu stays small).
const MENU_HINT = { clients: "Clients' Documents", lawyers: "Lawyers' Legal Drafting", both: 'Clients and lawyers', hidden: 'No one' };
const AUD_HINT = { hidden: 'No one yet. Check the text first.', clients: "In clients' Documents", lawyers: "In lawyers' Legal Drafting", both: 'Clients and lawyers' };
// Same reading as the server: a bracketed phrase with a letter in it.
const FIELD_RE = /\[([^[\]\n<>]{1,60})\]/g;
export function fieldsOf(text) {
  const out = []; const seen = new Set();
  for (const m of String(text || '').matchAll(FIELD_RE)) {
    const label = m[1].trim().replace(/\s+/g, ' ');
    if (!/[A-Za-z]/.test(label)) continue;
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (!seen.has(key)) { seen.add(key); out.push(label); }
  }
  return out;
}

const SETTINGS_CSS = `
[data-admin-system-settings] .ss-tabs{display:inline-flex;gap:4px;padding:4px;border-radius:14px;background:var(--ak-card);border:1px solid var(--ak-line);margin-bottom:16px;flex-wrap:wrap}
[data-admin-system-settings] .ss-tabs button{height:36px;padding:0 14px;border:0;border-radius:10px;background:none;color:var(--ak-muted);font:inherit;font-size:13.5px;font-weight:800;display:inline-flex;align-items:center;gap:7px;cursor:pointer}
[data-admin-system-settings] .ss-tabs button:hover{background:var(--ak-fill-h);color:var(--ak-ink)}
[data-admin-system-settings] .ss-tabs button[aria-selected="true"]{background:var(--ak-mint);color:var(--ak-on-mint)}
[data-admin-system-settings] .ss-tabs .n{min-width:20px;height:19px;padding:0 6px;border-radius:999px;background:rgba(127,127,127,.2);font-size:11.5px;display:inline-flex;align-items:center;justify-content:center}
[data-admin-system-settings] .tp-row{display:grid;grid-template-columns:minmax(180px,1fr) 100px 112px 96px 120px 168px;gap:12px;padding:11px 16px;align-items:center;border-top:1px solid var(--ak-line);font-size:14px}
[data-admin-system-settings] .tp-head{border-top:0;background:var(--ak-surface2);font-size:12px;font-weight:800;letter-spacing:.04em;color:var(--ak-muted)}
[data-admin-system-settings] .tp-badge{justify-self:start;font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px;background:var(--ak-fill);color:var(--ak-muted)}
[data-admin-system-settings] .tp-shown{justify-self:start;font-size:12.5px;font-weight:800;padding:5px 11px;border-radius:999px;background:var(--ak-mint);color:var(--ak-on-mint)}
[data-admin-system-settings] .tp-shown.hid{background:var(--ak-gold);color:var(--ak-on-gold)}
[data-admin-system-settings] .tp-menu{position:absolute;right:16px;top:calc(100% - 6px);z-index:20;width:196px;background:var(--ak-pop);border:1px solid var(--ak-line-hi);border-radius:11px;box-shadow:0 14px 30px -16px rgba(5,30,30,.45);padding:4px}
[data-admin-system-settings] .tp-menu-h{padding:5px 9px 3px;font-size:10.5px;font-weight:800;letter-spacing:.06em;color:var(--ak-faint)}
[data-admin-system-settings] .tp-menu button{width:100%;text-align:left;padding:6px 9px;border:0;border-radius:8px;background:none;color:var(--ak-ink);font:inherit;cursor:pointer;display:flex;flex-direction:column;gap:1px}
[data-admin-system-settings] .tp-menu button b{font-size:13px}
[data-admin-system-settings] .tp-menu button span{font-size:11.5px;opacity:.8}
[data-admin-system-settings] .tp-menu button:hover{background:var(--ak-fill-h)}
[data-admin-system-settings] .tp-menu button[aria-checked="true"]{background:var(--ak-mint);color:var(--ak-on-mint)}
[data-admin-system-settings] .tp-menu button[aria-checked="true"][data-aud="hidden"]{background:var(--ak-gold);color:var(--ak-on-gold)}
[data-admin-system-settings] .tp-badge.up{background:color-mix(in srgb,var(--ak-blue) 14%,transparent);color:var(--ak-blue)}
[data-admin-system-settings] .tp-in{height:40px;border-radius:10px;border:1px solid var(--ak-line-hi);background:var(--ak-input);color:var(--ak-ink);padding:0 12px;font:inherit;font-size:14px;box-sizing:border-box;width:100%}
[data-admin-system-settings] .tp-lbl{display:flex;flex-direction:column;gap:6px;font-size:12px;font-weight:800;letter-spacing:.04em;color:var(--ak-muted)}
[data-admin-system-settings] .tp-aud{text-align:left;padding:10px 12px;border-radius:12px;font:inherit;cursor:pointer;border:1px solid var(--ak-line-hi);background:var(--ak-input);color:var(--ak-ink)}
[data-admin-system-settings] .tp-aud[aria-checked="true"]{background:var(--ak-mint);color:var(--ak-on-mint);border-color:transparent}
[data-admin-system-settings] .tp-aud[aria-checked="true"][data-aud="hidden"]{background:var(--ak-gold);color:var(--ak-on-gold)}
[data-admin-system-settings] .tp-text{height:380px;overflow:auto;box-sizing:border-box;padding:16px 18px;border-radius:12px;background:var(--ak-input);border:1px solid var(--ak-line);font-size:13.5px;line-height:1.7;color:var(--ak-ink);outline:none}
[data-admin-system-settings] .tp-text:focus{border-color:var(--ak-line-hi)}
[data-admin-system-settings] .tp-text p{margin:0 0 8px}
`;

function Switch({ on, onChange, label, disabled, id }) {
  return (
    <input type="checkbox" role="switch" aria-label={label} data-setting={id} checked={on} disabled={disabled}
      onChange={e => onChange(e.target.checked)} style={{ width: 20, height: 20, accentColor: '#22B3B9', cursor: 'pointer' }} />
  );
}

// ── Upload / edit an uploaded template ───────────────────────────────────────
function TemplateDialog({ T, editId, onClose, onSaved }) {
  const [phase, setPhase] = useState(editId ? 'loading' : 'pick');   // pick | loading | edit
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [filename, setFilename] = useState('');
  const [html, setHtml] = useState('');
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState('General');
  const [audience, setAudience] = useState('hidden');
  const [plan, setPlan] = useState('free');
  const [fields, setFields] = useState([]);
  const textRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!editId) return;
    adminGetUploadedTemplate(editId).then(({ data, error: e }) => {
      if (e || !data) { setError(e?.message || 'Could not open the template.'); setPhase('pick'); return; }
      setHtml(data.body_html || ''); setLabel(data.label || ''); setCategory(data.category || 'General');
      setAudience(data.audience || 'hidden'); setPlan(data.plan || 'free'); setFilename(data.filename || '');
      setFields((data.fields || []).map(f => f.label)); setPhase('edit');
    });
  }, [editId]);
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  // The text box is filled once per loaded text; typing then edits it in place.
  useEffect(() => { if (phase === 'edit' && textRef.current) textRef.current.innerHTML = html; }, [phase, html]);

  const pickFile = async (file) => {
    if (!file) return;
    setError(null);
    if (!/\.docx$/i.test(file.name)) { setError('Upload a Word file (.docx).'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('The file is larger than 5 MB.'); return; }
    setBusy(true);
    const { data, error: e } = await adminParseTemplate(file);
    setBusy(false);
    if (e || !data) { setError(e?.message || 'The file could not be read.'); return; }
    setFilename(data.filename || file.name);
    setHtml(data.body_html || '');
    setFields((data.fields || []).map(f => f.label));
    if (!label) setLabel(file.name.replace(/\.docx$/i, '').replace(/[-_]+/g, ' ').trim().slice(0, 120));
    setPhase('edit');
  };
  const refreshFields = () => setFields(fieldsOf(textRef.current?.textContent || ''));
  // Select words in the text and make them a field: they are wrapped in [ ].
  const makeField = () => {
    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    const text = sel ? String(sel).trim() : '';
    if (!sel || !text || !textRef.current?.contains(sel.anchorNode)) { setError('Select the words in the text that the user should fill in, then press Make a field.'); return; }
    if (text.length > 60 || /[[\]\n]/.test(text)) { setError('A field is a short phrase (up to 60 characters) on one line.'); return; }
    setError(null);
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(document.createTextNode(`[${text}]`));
    sel.removeAllRanges();
    refreshFields();
  };
  const save = async () => {
    const body = textRef.current?.innerHTML || '';
    if (label.trim().length < 3) { setError('Give the template a name of at least 3 characters.'); return; }
    if (!(textRef.current?.textContent || '').trim()) { setError('The template has no text.'); return; }
    setBusy(true); setError(null);
    const payload = { label: label.trim(), category, audience, plan: audience === 'clients' ? 'free' : plan, body_html: body };
    const res = editId
      ? await adminUpdateUploadedTemplate(editId, payload)
      : await adminCreateUploadedTemplate({ ...payload, filename });
    setBusy(false);
    if (res.error || !res.data) { setError(res.error?.message || 'Could not save the template.'); return; }
    onSaved(res.data, editId ? 'updated' : 'created');
  };

  // Portalled to the admin app's root (2026-12-08): inside the page the
  // sidebar covered its left side. The root carries the --ak-* colours and
  // the settings styles, so the dialog looks the same.
  const host = typeof document !== 'undefined' ? (document.querySelector('[data-admin-app]') || document.body) : null;
  const dialog = (
    <div data-admin-system-settings style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(8,30,30,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
      onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="tp-dlg-h" data-template-dialog
        style={{ width: 'min(1120px, 100%)', maxHeight: '100%', overflow: 'auto', background: 'var(--ak-pop)', border: '1px solid var(--ak-line-hi)', borderRadius: 18, boxShadow: '0 30px 80px -24px rgba(5,30,30,.55)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '18px 22px', borderBottom: '1px solid var(--ak-line)' }}>
          <div style={{ flex: 1 }}>
            <h2 id="tp-dlg-h" style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{editId ? 'Edit template' : 'Upload template'}</h2>
            <div style={{ fontSize: 12.5, color: 'var(--ak-muted)', marginTop: 2 }}>Word file (.docx) up to 5 MB. The text is read in; the file itself is not shown to anyone.</div>
          </div>
          <button type="button" className="ak-ic" aria-label="Close" disabled={busy} onClick={onClose}>✕</button>
        </div>

        {phase === 'loading' && <div style={{ padding: 22, opacity: .7 }}>Loading…</div>}
        {phase === 'pick' && (
          <div style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label data-template-drop style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '42px 20px', borderRadius: 14, border: '1.5px dashed var(--ak-line-hi)', background: 'var(--ak-input)', cursor: busy ? 'wait' : 'pointer', textAlign: 'center' }}
              onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); pickFile(e.dataTransfer.files?.[0]); }}>
              <b style={{ fontSize: 15 }}>{busy ? 'Reading the file…' : 'Choose a Word file or drop it here'}</b>
              <span style={{ fontSize: 12.5, color: 'var(--ak-muted)' }}>Text in [square brackets] becomes a field the user fills in.</span>
              <input ref={fileRef} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" data-template-file disabled={busy}
                onChange={e => pickFile(e.target.files?.[0])} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
            </label>
            {error && <div role="alert" style={{ fontSize: 13, color: T.danger }}>{error}</div>}
          </div>
        )}
        {phase === 'edit' && (<>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.25fr) minmax(0,1fr)' }}>
            <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 10, borderRight: '1px solid var(--ak-line)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <b style={{ flex: 1, fontSize: 13.5, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{filename || 'Template text'}</b>
                <button type="button" className="ak-btn fill sm" data-make-field onMouseDown={e => e.preventDefault()} onClick={makeField} disabled={busy}>Make a field</button>
                {!editId && <button type="button" className="ak-btn fill sm" disabled={busy} onClick={() => { setPhase('pick'); setHtml(''); setFields([]); }}>Replace file</button>}
              </div>
              <div ref={textRef} className="tp-text" contentEditable={!busy} suppressContentEditableWarning data-template-text
                role="textbox" aria-multiline="true" aria-label="Template text" onInput={refreshFields} />
              <div style={{ fontSize: 12.5, color: 'var(--ak-muted)' }}>Text in square brackets becomes a field the user fills in. Select any words and press <b>Make a field</b> to add one.</div>
            </div>
            <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <label className="tp-lbl">NAME<input className="tp-in" data-template-name maxLength={120} value={label} onChange={e => setLabel(e.target.value)} /></label>
              <label className="tp-lbl">CATEGORY
                <select className="tp-in" data-template-category value={category} onChange={e => setCategory(e.target.value)}>
                  {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <div>
                <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.04em', color: 'var(--ak-muted)', marginBottom: 6 }}>SHOWN TO</div>
                <div role="radiogroup" aria-label="Shown to" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 8 }}>
                  {[['hidden', 'Hidden'], ['clients', 'Clients'], ['lawyers', 'Lawyers'], ['both', 'Both']].map(([k, l]) => (
                    <button key={k} type="button" role="radio" className="tp-aud" data-aud={k} aria-checked={audience === k} onClick={() => setAudience(k)}>
                      <b style={{ display: 'block', fontSize: 14 }}>{l}</b>
                      <span style={{ display: 'block', fontSize: 12, marginTop: 2, opacity: .85 }}>{AUD_HINT[k]}</span>
                    </button>
                  ))}
                </div>
              </div>
              <label className="tp-lbl">PLAN
                <select className="tp-in" data-template-new-plan value={audience === 'clients' ? 'free' : plan} disabled={audience === 'clients'}
                  onChange={e => setPlan(e.target.value)}>
                  {PLAN_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <span style={{ fontWeight: 500, letterSpacing: 0, fontSize: 12, color: 'var(--ak-muted)' }}>
                  {audience === 'clients' ? "Clients don't buy plans: free for them." : audience === 'both' ? 'Applies to lawyers; clients always get it.' : 'Lawyers on this plan or higher can use it.'}
                </span>
              </label>
              <div style={{ padding: '10px 12px', borderRadius: 12, background: 'color-mix(in srgb, var(--ak-gold) 14%, transparent)', fontSize: 12.5, lineHeight: 1.5 }}>
                <b>Not reviewed by a lawyer.</b> Keep it Hidden until someone has checked the wording. Clients and lawyers see it only after you choose who.
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 22px', borderTop: '1px solid var(--ak-line)', background: 'var(--ak-card-hi)' }}>
            <span data-template-fields style={{ flex: 1, fontSize: 12.5, color: 'var(--ak-muted)', minWidth: 0 }}>
              {fields.length ? `${fields.length} field${fields.length === 1 ? '' : 's'}: ${fields.join(', ')}` : 'No fields yet: the user gets the text as it is.'}
            </span>
            {error && <span role="alert" style={{ fontSize: 12.5, color: T.danger }}>{error}</span>}
            <button type="button" className="ak-btn fill" disabled={busy} onClick={onClose}>Cancel</button>
            <button type="button" className="ak-btn mint" data-template-save disabled={busy} onClick={save}>
              {busy ? 'Saving…' : audience === 'hidden' ? 'Save as hidden' : 'Save and show'}</button>
          </div>
        </>)}
      </div>
    </div>
  );
  return host ? createPortal(dialog, host) : dialog;
}

// ── Templates: who sees each, its plan, and the uploaded ones ───────────────
// Plans (Module 6): a lawyer on that plan or higher can use the template;
// clients see it with its plan name, locked. The server enforces both.
function TemplatesPanel({ T, onCount }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(null);
  const [dialog, setDialog] = useState(null);         // null | { editId }
  const [note, setNote] = useState(null);
  const [switchFor, setSwitchFor] = useState(null);   // the row whose Switch menu is open
  useEffect(() => {
    if (!switchFor) return undefined;
    const onKey = e => { if (e.key === 'Escape') setSwitchFor(null); };
    const onDown = e => { if (!e.target.closest?.('[data-switch-menu],[data-template-switch]')) setSwitchFor(null); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); };
  }, [switchFor]);
  const load = async () => {
    const { data, error: e } = await adminListTemplates();
    if (e || !Array.isArray(data?.items)) { setError(e?.message || 'Could not load the templates.'); return; }
    setError(null); setRows(data.items); onCount?.(data.items.length);
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const planOf = r => r.plan || (r.paid ? 'professional' : 'free');
  const audOf = r => r.audience || (r.source === 'uploaded' ? 'hidden' : r.source === 'library' ? 'lawyers' : 'clients');
  const patchRow = (id, p) => setRows(rs => rs.map(r => (r.template_type === id ? { ...r, ...p } : r)));
  const choosePlan = async (row, plan) => {
    setBusy(row.template_type); setNote(null);
    const { error: e } = await adminSetTemplatePlan(row.template_type, plan);
    setBusy(null);
    if (e) { setError(e.message || 'Could not save.'); return; }
    patchRow(row.template_type, { plan, paid: plan !== 'free' });
  };
  const chooseAud = async (row, audience) => {
    if (audOf(row) === audience) return;
    setBusy(row.template_type); setNote(null);
    const { error: e } = await adminSetTemplateAudience(row.template_type, audience);
    setBusy(null);
    if (e) { setError(e.message || 'Could not save.'); return; }
    patchRow(row.template_type, { audience });
    setNote(`"${row.label}" is now shown to: ${AUD_LABEL[audience]}.`);
  };
  const copy = async (row) => {
    setBusy(row.template_type); setNote(null);
    const { data, error: e } = await adminCopyTemplate(row.template_type);
    setBusy(null);
    if (e || !data) { setError(e?.message || 'Could not copy.'); return; }
    setNote(`"${data.label}" was added to Uploaded as hidden. Edit its wording, then choose who sees it.`);
    load();
  };
  const remove = async (row) => {
    if (typeof window !== 'undefined' && !window.confirm(`Delete "${row.label}"? It is taken off every list. Documents already drafted from it are kept.`)) return;
    setBusy(row.template_type);
    const { error: e } = await adminDeleteUploadedTemplate(row.template_type);
    setBusy(null);
    if (e) { setError(e.message || 'Could not delete.'); return; }
    setRows(rs => rs.filter(r => r.template_type !== row.template_type));
    setNote(`"${row.label}" was deleted.`);
  };
  const counts = useMemo(() => {
    const all = rows || [];
    return { all: all.length, builtin: all.filter(r => r.source === 'built-in' || !r.source).length,
      library: all.filter(r => r.source === 'library').length,
      uploaded: all.filter(r => r.source === 'uploaded').length, hidden: all.filter(r => audOf(r) === 'hidden').length };
  }, [rows]);
  const term = q.trim().toLowerCase();
  const shown = (rows || []).filter(r => (!term || `${r.label} ${r.category || ''}`.toLowerCase().includes(term))
    && (filter === 'all' || (filter === 'builtin' && (r.source === 'built-in' || !r.source)) || (filter === 'library' && r.source === 'library')
      || (filter === 'uploaded' && r.source === 'uploaded') || (filter === 'hidden' && audOf(r) === 'hidden')));
  const chip = (k, l, gold) => (
    <button key={k} type="button" className={`ak-btn sm ${filter === k ? (gold ? 'gold' : 'mint') : 'fill'}`} data-template-filter={k} onClick={() => setFilter(k)}>{l} · {counts[k]}</button>
  );

  return (
    <div className="ak-card" data-template-prices style={{ padding: 22, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <b style={{ fontSize: 16 }}>Templates</b>
          <div style={{ fontSize: 12.5, color: 'var(--ak-faint)', marginTop: 3, maxWidth: 680 }}>
            Choose who sees each template and which plan it needs. Client built-ins are in the clients' Documents; the lawyer library is in lawyers' Legal Drafting; uploaded ones can go to clients, lawyers or both. Uploaded templates start hidden — check the text, then show them.
          </div>
        </div>
        <input data-template-search type="search" autoComplete="off" data-lpignore="true" data-1p-ignore="true" data-form-type="other" value={q} onChange={e => setQ(e.target.value)} placeholder="Search templates" aria-label="Search templates"
          className="tp-in" style={{ width: 220, height: 38, borderRadius: 999 }} />
        <button type="button" className="ak-btn mint" data-template-upload onClick={() => setDialog({ editId: null })}>Upload template</button>
      </div>
      <div role="group" aria-label="Filter" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {chip('all', 'All')}{chip('builtin', 'Client built-in')}{chip('library', 'Lawyer library')}{chip('uploaded', 'Uploaded')}{chip('hidden', 'Hidden', true)}
      </div>
      {note && <div role="status" style={{ fontSize: 13, color: 'var(--ak-brand)' }}>{note}</div>}
      {error && <div role="alert" style={{ color: T.danger, fontSize: 13 }}>{error} <Btn T={T} size="sm" onClick={load}>Retry</Btn></div>}
      {!rows && !error && <div style={{ opacity: .7 }}>Loading…</div>}
      {rows && (
        <div style={{ border: '1px solid var(--ak-line)', borderRadius: 12, background: 'var(--ak-input)' }}>
          <div>
            <div className="tp-row tp-head"><span>TEMPLATE</span><span>CATEGORY</span><span>SOURCE</span><span>SHOWN TO</span><span>PLAN</span><span>ACTIONS</span></div>
            {shown.length === 0 && <div style={{ padding: 16, fontSize: 13.5, color: 'var(--ak-muted)' }}>No templates match.</div>}
            {shown.map(r => {
              const up = r.source === 'uploaded';
              const aud = audOf(r);
              const allowed = Array.isArray(r.allowed) && r.allowed.length ? r.allowed
                : up ? AUD_ALL.map(([k]) => k) : r.source === 'library' ? AUD_LIBRARY.map(([k]) => k) : AUD_BUILTIN.map(([k]) => k);
              const copyable = r.copyable !== false;
              const off = { opacity: .45, cursor: 'not-allowed' };
              return (
                <div key={r.template_type} className="tp-row" data-template-row={r.template_type} style={{ position: 'relative' }}>
                  <div style={{ minWidth: 0 }}>
                    <b style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', fontSize: 14, lineHeight: 1.35 }} title={r.label}>{r.label}</b>
                    <span style={{ fontSize: 12, color: 'var(--ak-faint)' }}>
                      {up ? `Uploaded${r.created_by_name ? ` by ${r.created_by_name}` : ''} · ${(r.fields || []).length} field${(r.fields || []).length === 1 ? '' : 's'}` : r.pdf_only ? 'Built in · PDF only' : 'Built in'}
                    </span>
                  </div>
                  <span style={{ fontSize: 13, color: 'var(--ak-dim)' }}>{r.category || '—'}</span>
                  <span className={`tp-badge${up ? ' up' : ''}`}>{SOURCE_LABEL[r.source] || 'Client built-in'}</span>
                  <span className={`tp-shown${aud === 'hidden' ? ' hid' : ''}`} data-template-shown={r.template_type} title={AUD_HINT[aud]}>{AUD_LABEL[aud]}</span>
                  {/* A plan gates lawyers only (2026-12-09): clients cannot buy one,
                      so a template only clients see is simply free for them. */}
                  {aud === 'clients' ? (
                    <span data-template-plan-free={r.template_type} title="Clients don't buy plans, so a client template is always free."
                      style={{ fontSize: 13, fontWeight: 700, color: 'var(--ak-brand)' }}>Free · clients</span>
                  ) : (
                    <select aria-label={`Plan for ${r.label}`} data-template-plan={r.template_type} value={planOf(r)} disabled={busy === r.template_type}
                      onChange={e => choosePlan(r, e.target.value)} className="tp-in"
                      title={aud === 'both' ? 'The plan applies to lawyers; clients always get it.' : 'Lawyers on this plan or higher can use it.'}
                      style={{ height: 34, padding: '0 8px', fontWeight: 700, fontSize: 13, color: planOf(r) === 'free' ? 'var(--ak-brand)' : 'var(--ak-gold)' }}>
                      {PLAN_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  )}
                  {/* Actions (2026-12-09): Switch who sees it, Edit, Copy, Delete. */}
                  <span style={{ display: 'flex', gap: 6, justifyContent: 'flex-start' }}>
                    <button type="button" className="ak-ic" aria-label={`Switch who sees ${r.label}`} aria-haspopup="menu" aria-expanded={switchFor === r.template_type}
                      title={r.pdf_only ? 'Switch: clients or hidden (PDF only, so not for lawyers)' : 'Switch who sees it: clients, lawyers, both or hidden'}
                      data-template-switch={r.template_type} disabled={busy === r.template_type}
                      onClick={() => setSwitchFor(f => (f === r.template_type ? null : r.template_type))}
                      style={switchFor === r.template_type ? { background: 'var(--ak-mint)', color: 'var(--ak-on-mint)' } : undefined}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 4L3 8l4 4" /><path d="M3 8h14" /><path d="M17 20l4-4-4-4" /><path d="M21 16H7" /></svg>
                    </button>
                    <button type="button" className="ak-ic" aria-label={`Edit ${r.label}`} data-template-edit={r.template_type}
                      title={up ? 'Edit text and settings' : "A built-in's text is not edited here: Copy it, then edit the copy"}
                      disabled={!up || busy === r.template_type} onClick={() => up && setDialog({ editId: r.template_type })} style={up ? undefined : off}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                    </button>
                    <button type="button" className="ak-ic" aria-label={`Copy ${r.label}`} data-template-copy={r.template_type}
                      title={copyable ? 'Make an uploaded copy (Hidden) to edit and show to anyone' : 'This template exists only as a PDF: it has no text to copy'}
                      disabled={!copyable || busy === r.template_type} onClick={() => copyable && copy(r)} style={copyable ? undefined : off}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
                    </button>
                    <button type="button" className="ak-ic danger" aria-label={`Delete ${r.label}`} data-template-delete={r.template_type}
                      title={up ? 'Delete' : 'A built-in template cannot be deleted: Switch it to Hidden instead'}
                      disabled={!up || busy === r.template_type} onClick={() => up && remove(r)} style={up ? undefined : off}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /></svg>
                    </button>
                  </span>
                  {switchFor === r.template_type && (
                    <div role="menu" aria-label={`Show ${r.label} to`} data-switch-menu={r.template_type} className="tp-menu">
                      <div className="tp-menu-h">SHOW IT TO</div>
                      {allowed.map(k => (
                        <button key={k} type="button" role="menuitemradio" aria-checked={aud === k} data-aud={k}
                          onClick={() => { setSwitchFor(null); chooseAud(r, k); }}>
                          <b>{AUD_LABEL[k]}</b><span>{MENU_HINT[k]}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 12.5, color: 'var(--ak-muted)' }}>
        <span><b style={{ color: 'var(--ak-ink)' }}>Clients</b> — clients' Documents only</span>
        <span><b style={{ color: 'var(--ak-ink)' }}>Lawyers</b> — lawyers' Legal Drafting only</span>
        <span><b style={{ color: 'var(--ak-ink)' }}>Both</b> — everyone</span>
        <span><b style={{ color: 'var(--ak-ink)' }}>Hidden</b> — no one; the server refuses it too</span>
        <span><b style={{ color: 'var(--ak-ink)' }}>Plan</b> — lawyers only; clients don't buy plans</span>
      </div>
      {dialog && <TemplateDialog T={T} editId={dialog.editId} onClose={() => setDialog(null)}
        onSaved={(t, how) => { setDialog(null); setNote(how === 'created' ? `"${t.label}" was added${t.audience === 'hidden' ? ' as hidden' : ''}.` : `"${t.label}" was saved.`); load(); }} />}
    </div>
  );
}

export function SystemSettings({ T, initialTab: initialProp, args }) {
  // The dashboard search can open a tab directly (2026-12-09).
  const initialTab = args?.tab || initialProp || 'signups';
  const [s, setS] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [ann, setAnn] = useState('');
  const [limit, setLimit] = useState('');
  const [tab, setTab] = useState(TABS.some(([k]) => k === initialTab) ? initialTab : 'signups');
  const [tplCount, setTplCount] = useState(null);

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
      <style>{SETTINGS_CSS}</style>
      <PageHeader title="System settings" sub="Platform-wide controls. Every change is recorded in the audit log." />
      <div className="ss-tabs" role="tablist" aria-label="Settings">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} data-settings-tab={k} onClick={() => { setTab(k); setMsg(null); }}>
            {l}{k === 'templates' && tplCount != null && <span className="n">{tplCount}</span>}
          </button>
        ))}
      </div>
      {msg && <div role={msg.ok ? 'status' : 'alert'} data-settings-msg style={{ margin: '0 0 12px', fontSize: 13, color: msg.ok ? 'var(--ak-brand)' : T.danger }}>{msg.text}</div>}

      {tab === 'signups' && (
        <div className="ak-card" style={{ padding: 22, maxWidth: 680 }}>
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
      )}

      {tab === 'announcement' && (
        <div className="ak-card" style={{ padding: 22, maxWidth: 680 }}>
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
      )}

      {tab === 'limit' && (
        <div className="ak-card" style={{ padding: 22, maxWidth: 680 }}>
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
      )}

      {tab === 'modules' && <ModuleDefaults T={T} />}
      {tab === 'templates' && <TemplatesPanel T={T} onCount={setTplCount} />}
    </div>
  );
}

export default SystemSettings;
