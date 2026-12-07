'use client';
// Sidebar modules on/off (2026-12-06).
//   ModuleDefaults  - System settings: one switch per module, for all clients
//                     and for all lawyers (two columns).
//   UserModules     - the Edit user dialog: this one user's modules, each
//                     "Default" (follows the role), "On" or "Off".
// A module that is off stays in the user's sidebar, disabled, with "Turned off
// by the admin". Every change is saved at once and written to the audit log.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { adminGetModuleDefaults, adminSetModuleDefault, adminGetUserModules, adminSetUserModule } from '@/lib/api.js';

const sw = { width: 18, height: 18, accentColor: '#22B3B9', cursor: 'pointer' };

export function ModuleDefaults({ T }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const load = async () => {
    const { data, error: e } = await adminGetModuleDefaults();
    if (e || !data?.client) { setError(e?.message || 'Could not load the modules.'); return; }
    setError(null); setD(data);
  };
  useEffect(() => { load(); }, []);
  const flip = async (role, key, on) => {
    setBusy(`${role}:${key}`);
    const { data, error: e } = await adminSetModuleDefault(role, key, on);
    setBusy(null);
    if (e || !data?.client) { setError(e?.message || 'Could not save.'); return; }
    setD(data);
  };
  const col = (role, title) => (
    <div data-module-col={role}>
      <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--ak-faint)', margin: '4px 0 6px' }}>{title}</div>
      {(d?.[role] || []).map(m => (
        <label key={m.key} data-module-row={`${role}:${m.key}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--ak-line)', cursor: 'pointer' }}>
          <span style={{ flex: 1, fontSize: 13.5, fontWeight: 600, opacity: m.on ? 1 : .55 }}>{m.label}</span>
          <span style={{ fontSize: 12, fontWeight: 700, color: m.on ? 'var(--ak-brand)' : 'var(--ak-faint)' }}>{m.on ? 'On' : 'Off'}</span>
          <input type="checkbox" role="switch" aria-label={`${title}: ${m.label}`} checked={m.on} disabled={busy === `${role}:${m.key}`}
            onChange={e => flip(role, m.key, e.target.checked)} style={sw} />
        </label>
      ))}
    </div>
  );
  return (
    <div className="ak-card" data-module-defaults style={{ padding: 22, marginTop: 16, maxWidth: 1040, boxSizing: 'border-box' }}>
      <b style={{ fontSize: 16 }}>Modules</b>
      <div style={{ fontSize: 12.5, color: 'var(--ak-faint)', marginTop: 3 }}>
        What every client and every lawyer can open. A module turned off stays in their menu, greyed out, with "Turned off by the admin".
        To change it for one person only, use the Sidebar column in Users.</div>
      {error && <div role="alert" style={{ color: T.danger, fontSize: 13, marginTop: 10 }}>{error}</div>}
      {!d && !error && <div style={{ marginTop: 10, opacity: .7 }}>Loading…</div>}
      {d && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', columnGap: 28, marginTop: 10 }}>
          {col('client', 'Clients')}
          {col('lawyer', 'Lawyers')}
        </div>
      )}
    </div>
  );
}

const STATES = [['default', 'Default'], ['on', 'On'], ['off', 'Off']];

export function UserModules({ userId, T, onChange }) {
  const [v, setV] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  useEffect(() => {
    let live = true;
    setV(null); setError(null);
    Promise.resolve(adminGetUserModules(userId)).then(({ data, error: e }) => {
      if (!live) return;
      if (e || !Array.isArray(data?.modules)) setError(e?.message || 'Could not load this user\'s modules.');
      else setV(data);
    });
    return () => { live = false; };
  }, [userId]);
  if (error) return <div role="alert" data-user-modules-error style={{ color: T.danger, fontSize: 12.5, margin: '0 0 12px' }}>{error}</div>;
  if (!v) return null;                       // admins and unknown roles have no modules
  const set = async (m, state) => {
    const value = state === 'default' ? null : state === 'on';
    setBusy(m.key);
    const { data, error: e } = await adminSetUserModule(userId, m.key, value);
    setBusy(null);
    if (e || !Array.isArray(data?.modules)) { setError(e?.message || 'Could not save.'); return; }
    setV(data);
    onChange?.();
  };
  return (
    <div data-user-modules style={{ marginBottom: 14, padding: 12, borderRadius: 12, border: `1px solid ${T.border}` }}>
      <b style={{ fontSize: 13.5 }}>Modules for this user</b>
      <div style={{ fontSize: 12, color: T.textMuted, margin: '2px 0 8px' }}>Saved at once. "Default" follows the setting for all {v.role}s in System settings.</div>
      {v.modules.map(m => {
        const state = m.override === null || m.override === undefined ? 'default' : m.override ? 'on' : 'off';
        return (
          <div key={m.key} data-user-module={m.key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0' }}>
            <span style={{ flex: 1, fontSize: 13, opacity: m.on ? 1 : .55 }}>{m.label}</span>
            <div role="group" aria-label={`${m.label} for this user`} style={{ display: 'inline-flex', borderRadius: 999, padding: 2, background: T.fill }}>
              {STATES.map(([id, label]) => (
                <button key={id} type="button" data-state={id} aria-pressed={state === id} disabled={busy === m.key}
                  onClick={() => state !== id && set(m, id)}
                  style={{ border: 0, borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
                    background: state === id ? (id === 'off' ? '#D2554A' : id === 'on' ? '#22B3B9' : T.card) : 'transparent',
                    color: state === id && id !== 'default' ? '#fff' : T.text }}>
                  {id === 'default' ? `${label} (${m.default ? 'on' : 'off'})` : label}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// The Users table's Sidebar column (2026-12-06): one button per client or
// lawyer ("All on" / "2 off"). It opens a small panel right there with one
// switch per sidebar module for THIS person, saved at once; no trip to the
// Edit dialog or to System settings. A switch set back to the role's default
// clears the override, so the person follows System settings again.
export function SidebarCell({ user, onChange }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  const panelRef = useRef(null);
  const off = user.modules_off;

  useEffect(() => {
    if (!open) return undefined;
    const away = e => {
      if (panelRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const esc = e => { if (e.key === 'Escape') { setOpen(false); btnRef.current?.focus(); } };
    // The panel is pinned to the screen; when the page scrolls it would float
    // away from its row, so it closes instead (scrolling inside it is fine).
    const scrolled = e => { if (!panelRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    document.addEventListener('scroll', scrolled, true);
    return () => {
      document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc);
      document.removeEventListener('scroll', scrolled, true);
    };
  }, [open]);

  if (user.is_closed || !Array.isArray(off)) return <span className="ak-faint">—</span>;

  const show = async () => {
    if (open) { setOpen(false); return; }
    const r = btnRef.current?.getBoundingClientRect?.();
    const h = typeof window !== 'undefined' ? window.innerHeight : 800;
    setPos(r ? { right: Math.max(8, (typeof window !== 'undefined' ? window.innerWidth : 1280) - r.right), ...(r.bottom + 360 > h ? { bottom: h - r.top + 6 } : { top: r.bottom + 6 }) } : { top: 80, right: 24 });
    setOpen(true); setError(null); setV(null);
    const { data, error: e } = await adminGetUserModules(user._id);
    if (e || !Array.isArray(data?.modules)) { setError(e?.message || 'Could not load this person\'s sidebar.'); return; }
    setV(data);
  };
  const save = async (key, value) => {
    setBusy(key);
    const { data, error: e } = await adminSetUserModule(user._id, key, value);
    setBusy(null);
    if (e || !Array.isArray(data?.modules)) { setError(e?.message || 'Could not save.'); return; }
    setError(null); setV(data);
    onChange?.(data.modules.filter(m => !m.on).map(m => m.key));
  };
  const flip = m => save(m.key, !m.on === m.default ? null : !m.on);
  const resetAll = async () => {
    for (const m of (v?.modules || []).filter(x => x.override !== null && x.override !== undefined)) {
      // eslint-disable-next-line no-await-in-loop
      await save(m.key, null);
    }
  };
  const custom = (v?.modules || []).some(m => m.override !== null && m.override !== undefined);

  return (
    <span style={{ minWidth: 0 }}>
      <button ref={btnRef} type="button" className="ak-sidebar-btn" data-sidebar-btn={user._id} aria-haspopup="dialog" aria-expanded={open}
        title={off.length ? `Turned off: ${off.length}` : 'Every sidebar module is on'} onClick={show}
        data-off={off.length ? 'some' : 'none'}>
        <span>{off.length ? `${off.length} off` : 'All on'}</span>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && createPortal(
        <div ref={panelRef} role="dialog" aria-label={`Sidebar for ${user.full_name}`} data-sidebar-panel={user._id} className="ak-sidebar-panel"
          style={{ position: 'fixed', zIndex: 80, width: 300, ...pos }}>
          <b style={{ fontSize: 14 }}>Sidebar for {user.full_name}</b>
          <div style={{ fontSize: 12, color: 'var(--ak-faint)', margin: '2px 0 8px' }}>Saved at once. Off = greyed out and locked in their menu.</div>
          {error && <div role="alert" style={{ color: 'var(--ak-red)', fontSize: 12.5, marginBottom: 6 }}>{error}</div>}
          {!v && !error && <div style={{ fontSize: 13, opacity: .7, padding: '6px 0' }}>Loading…</div>}
          {v && v.modules.map(m => (
            <label key={m.key} data-sidebar-module={m.key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderTop: '1px solid var(--ak-line)', cursor: 'pointer' }}>
              <span style={{ flex: 1, fontSize: 13.5, fontWeight: 600, opacity: m.on ? 1 : .55 }}>{m.label}</span>
              {m.override !== null && m.override !== undefined && <small style={{ fontSize: 11, color: 'var(--ak-gold)', fontWeight: 700 }}>this person</small>}
              <input type="checkbox" role="switch" aria-label={`${m.label} for ${user.full_name}`} checked={!!m.on} disabled={busy === m.key}
                onChange={() => flip(m)} style={sw} />
            </label>
          ))}
          {v && custom && (
            <button type="button" className="ak-btn fill sm" data-sidebar-reset style={{ width: '100%', marginTop: 8, justifyContent: 'center' }} onClick={resetAll} disabled={!!busy}>
              Use the settings for all {v.role}s
            </button>
          )}
        </div>,
        btnRef.current?.closest?.('[data-admin-app]') || document.body,
      )}
    </span>
  );
}
