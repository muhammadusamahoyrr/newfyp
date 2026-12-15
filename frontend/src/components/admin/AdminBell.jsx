'use client';
// The admin's notifications (2026-12-07). The admin panel had no bell: a lawyer
// waiting for approval was only a gold number on "KYC verification", seen when
// someone happened to open the panel. Now the server notifies every admin when
// a lawyer finishes onboarding (kyc_submitted), and this shows it live.
//
// A row opens what it is about: a kyc_submitted notice opens THAT lawyer's
// review on the KYC page.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getNotifications, markNotificationRead, markAllNotificationsRead, openNotificationSocket } from '@/lib/api.js';
import { reconnectDelay } from '@/lib/notificationTarget.js';

const toRow = (n, unread) => ({
  id: n.id || n._id, type: n.type || 'info', title: n.title || '', body: n.body || '',
  payload: n.payload || {}, at: n.created_at || null, unread,
});

export function ago(iso, now = Date.now()) {
  const t = iso ? new Date(iso).getTime() : NaN;
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/** Where a notification takes the admin: [page, args] or null. */
export function adminNotificationTarget(n) {
  if (n?.type === 'kyc_submitted') return ['kyc', n.payload?.lawyer_id ? { lawyerId: n.payload.lawyer_id } : null];
  // A payment that needs a person's eye (2026-12-09).
  if (n?.type === 'payment_needs_review') return ['payments', { review: true }];
  return null;
}

/** The admin's notifications: the server list plus live pushes. `onArrive`
 *  runs for each live one (the sidebar counts refresh from it). */
export function useAdminNotifications(onArrive) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const arrive = useRef(onArrive);
  arrive.current = onArrive;

  const load = useCallback(() => getNotifications().then(({ data, error: e }) => {
    if (e || !Array.isArray(data)) { setError(e?.message || 'Could not load notifications.'); return; }
    setError(null);
    // A row pushed while this read was in flight is kept (2026-12-09).
    const server = data.map(n => toRow(n, !n.read));
    setRows(p => {
      const ids = new Set(server.map(r => r.id));
      return [...p.filter(r => !ids.has(r.id) && r.unread), ...server];
    });
  }).catch(() => setError('Could not load notifications.')), []);

  useEffect(() => {
    load();
    let ws = null, cancelled = false, attempt = 0, timer = null;
    const retry = () => { if (cancelled) return; timer = setTimeout(connect, reconnectDelay(attempt)); attempt += 1; };
    function connect() {
      if (cancelled) return;
      openNotificationSocket(msg => {
        // Read in another tab or device (2026-12-09).
        if (msg?.type === 'notifications_read') {
          const ids = new Set(Array.isArray(msg.ids) ? msg.ids : []);
          const before = msg.before ? Date.parse(msg.before) : null;
          setRows(p => p.map(r => (ids.has(r.id) || (msg.all && (before === null || (r.at && Date.parse(r.at) <= before))))
            ? { ...r, unread: false } : r));
          return;
        }
        if (msg?.type !== 'notification' || !msg.notification) return;
        const row = toRow(msg.notification, true);
        setRows(p => [row, ...p.filter(x => x.id !== row.id)]);
        arrive.current?.(row);
      }).then(sock => {
        if (cancelled) { try { sock?.close(); } catch { /* closed */ } return; }
        if (!sock) { retry(); return; }
        ws = sock;
        // Catch up on every open, the first too (2026-12-09).
        sock.addEventListener?.('open', () => { load(); attempt = 0; });
        sock.addEventListener?.('close', () => { if (ws === sock) { ws = null; retry(); } });
      }).catch(retry);
    }
    connect();
    return () => { cancelled = true; clearTimeout(timer); try { ws?.close(); } catch { /* closed */ } };
  }, [load]);

  // A failed write puts the row back and says so (2026-12-09): apiFetch
  // returns {error} rather than throwing, so the old .catch never ran.
  const markRead = useCallback(async id => {
    setRows(p => p.map(r => r.id === id ? { ...r, unread: false } : r));
    const res = await markNotificationRead(id);
    if (res?.error) {
      setRows(p => p.map(r => r.id === id ? { ...r, unread: true } : r));
      setError('That notification could not be marked as read. Try again.');
    }
  }, []);
  const markAll = useCallback(async () => {
    let flipped = new Set(), newest = null;
    setRows(p => {
      flipped = new Set(p.filter(r => r.unread).map(r => r.id));
      newest = p.map(r => r.at).filter(Boolean).sort().pop() || null;
      return p.map(r => ({ ...r, unread: false }));
    });
    const res = await markAllNotificationsRead(newest);
    if (res?.error) {
      setRows(p => p.map(r => flipped.has(r.id) ? { ...r, unread: true } : r));
      setError('Your notifications could not be marked as read. Try again.');
    }
  }, []);
  return { rows, error, load, markRead, markAll, unread: rows.filter(r => r.unread).length };
}

export const BELL_CSS = `
  .admin-bell-pop{position:fixed;z-index:70;width:360px;max-height:min(520px,calc(100vh - 40px));display:flex;flex-direction:column;border-radius:14px;background:var(--ak-pop);border:1px solid var(--ak-line-hi);box-shadow:0 20px 44px -14px rgba(0,0,0,.45);color:var(--ak-ink);animation:adminUp .16s ease-out}
  .admin-bell-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-bottom:1px solid var(--ak-line)}
  .admin-bell-head b{font-size:14.5px}
  .admin-bell-head button{border:0;border-radius:8px;padding:6px 10px;background:var(--ak-fill);color:var(--ak-ink);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}
  .admin-bell-head button:hover{background:var(--ak-fill-h)}
  .admin-bell-list{overflow-y:auto;padding:6px}
  .admin-bell-row{display:flex;gap:10px;width:100%;padding:10px;border:0;border-radius:10px;background:transparent;color:var(--ak-ink);font:inherit;text-align:left;cursor:pointer}
  .admin-bell-row:hover{background:var(--ak-fill-h)}
  .admin-bell-row .dot{flex:none;width:8px;height:8px;margin-top:6px;border-radius:50%;background:transparent}
  .admin-bell-row.unread .dot{background:var(--ak-gold)}
  .admin-bell-row b{display:block;font-size:13.5px}
  .admin-bell-row span{display:block;font-size:12.5px;color:var(--ak-muted);line-height:1.4;margin-top:2px}
  .admin-bell-row small{display:block;font-size:11.5px;color:var(--ak-faint);margin-top:4px}
  .admin-bell-empty{padding:22px 14px;text-align:center;color:var(--ak-muted);font-size:13px}
`;

/** The panel, opened from the bell beside the profile at the sidebar's foot
 * (2026-12-09), so it rises from the bottom. */
export function AdminBellPanel({ bell, left, onClose, onOpen }) {
  const ref = useRef(null);
  useEffect(() => {
    const away = e => { if (ref.current && !ref.current.contains(e.target) && !e.target.closest?.('[data-admin-bell]')) onClose(); };
    const esc = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [onClose]);
  return (
    <div ref={ref} className="admin-bell-pop" role="dialog" aria-label="Notifications" data-admin-bell-panel data-motion-panel="" style={{ left, bottom: 16 }}>
      <div className="admin-bell-head">
        <b>Notifications</b>
        {bell.unread > 0 && <button type="button" onClick={bell.markAll} data-bell-read-all>Mark all read</button>}
      </div>
      <div className="admin-bell-list" data-lenis-prevent>
        {bell.error ? (
          <div className="admin-bell-empty" role="alert">{bell.error}<div style={{ marginTop: 10 }}>
            <button type="button" className="ak-btn fill sm" onClick={bell.load}>Retry</button></div></div>
        ) : bell.rows.length === 0 ? (
          <div className="admin-bell-empty">No notifications yet. You will be told here when a lawyer waits for approval.</div>
        ) : bell.rows.map(r => (
          <button key={r.id} type="button" className={`admin-bell-row${r.unread ? ' unread' : ''}`} data-bell-row={r.id}
            onClick={() => { bell.markRead(r.id); onOpen(r); }}>
            <i className="dot" aria-hidden="true" />
            <span style={{ minWidth: 0, margin: 0, color: 'inherit' }}>
              <b>{r.title}</b><span>{r.body}</span>{r.at && <small>{ago(r.at)}</small>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
