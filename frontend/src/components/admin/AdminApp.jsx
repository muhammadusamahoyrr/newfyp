'use client';
import { useMemo, useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { useLateMotion, usePressBounce, useNavSlider, motionCss } from '@/components/shared/darkMotion.js';
import { AnimatePresence, motion } from 'framer-motion';
import { DARK, LIGHT, APP } from '@/components/admin/themes.js';
import { Dashboard } from '@/components/admin/AdminDashboard.jsx';
import { UserManagement } from '@/components/admin/AdminUserManagement.jsx';
import { KYCVerification } from '@/components/admin/AdminKYCVerification.jsx';
import { CaseTracking } from '@/components/admin/AdminCaseTracking.jsx';
import { Payments } from '@/components/admin/AdminPayments.jsx';
import { LawyerMonitoring } from '@/components/admin/AdminLawyerMonitoring.jsx';
import { AppointmentDisputes } from '@/components/admin/AdminDisputes.jsx';
import { AccountSettings } from '@/components/admin/AdminAccountSettings.jsx';
import { SystemSettings } from '@/components/admin/AdminSystemSettings.jsx';
import { IC } from '@/components/admin/icons.js';
import { Ic, Avatar } from '@/components/admin/AdminComponent.jsx';
import { adminVars, ADMIN_KIT_CSS } from '@/components/admin/adminKit.jsx';
import { useAuth } from '@/context/AuthContext.jsx';
import { adminGetAnalytics, listOpenDisputes } from '@/lib/api.js';
import { useAdminNotifications, AdminBellPanel, adminNotificationTarget, BELL_CSS } from '@/components/admin/AdminBell.jsx';

// The sidebar in groups (2026-12-05, admin redesign phase 1). `badge` names the
// count shown in gold while something waits for the admin.
export const NAV_GROUPS = [
  { title: 'Overview', items: [{ id: 'dashboard', label: 'Dashboard', icon: IC.dashboard }] },
  { title: 'People', items: [
    { id: 'users', label: 'Users', icon: IC.users },
    { id: 'kyc', label: 'KYC verification', icon: IC.verify, badge: 'kyc' },
    { id: 'lawyers', label: 'Lawyer monitoring', icon: IC.balance },
  ] },
  { title: 'Activity', items: [
    { id: 'cases', label: 'Case tracking', icon: IC.briefcase },
    { id: 'payments', label: 'Payments', icon: IC.card },
    { id: 'disputes', label: 'Appointment reports', icon: IC.flag, badge: 'reports' },
  ] },
  { title: 'Settings', items: [
    { id: 'system', label: 'System settings', icon: IC.settings },
    { id: 'account', label: 'Account', icon: IC.user },
  ] },
];

const PAGE_MAP = {
  dashboard: Dashboard,
  users:     UserManagement,
  kyc:       KYCVerification,
  cases:     CaseTracking,
  payments:  Payments,
  lawyers:   LawyerMonitoring,
  disputes:  AppointmentDisputes,
  account:   AccountSettings,
  system:    SystemSettings,
};

// v2 (2026-12-09): the admin opened in the lawyer apps' look by default.
// v3 (2026-12-11): light by default for every role; versioned so a saved old
// default starts in Light once.
const THEME_KEY = 'aai-admin-theme-v3';

/* Dark motion (2026-12-13): the client's Dark motion, in the admin's own
   colours, while the theme is Dark or System (both dark). Light is unchanged. */
const ADMIN_MOTION_CSS = motionCss('[data-admin-app][data-motion]', '.admin-main') + `
[data-admin-app][data-motion] .ak-toast{animation:dmToast .4s cubic-bezier(.21,1.02,.73,1) backwards}
@keyframes dmToast{from{opacity:0;translate:0 100%}to{opacity:1;translate:none}}
[data-admin-app][data-motion] .admin-navlist[data-slider-on] .an-item.on:not(.sub),[data-admin-app][data-motion] .admin-navlist[data-slider-on] .an-item.on:not(.sub):hover{background:transparent;box-shadow:none}
@media (prefers-reduced-motion:reduce){[data-admin-app][data-motion] .ak-toast{animation:none}}
`;
/* A new page starts at the top before it is painted (Dark only). */
const TopOnMount = ({ mainRef }) => {
  useLayoutEffect(() => { const m = mainRef.current; if (m?.scrollTo) m.scrollTo({ top: 0, behavior: 'instant' }); else if (m) m.scrollTop = 0; }, [mainRef]);
  return null;
};
const THEME_PREFS = ['light', 'system', 'dark'];
const THEME_NOTE = { light: 'Light theme', system: 'The client and lawyer apps’ theme', dark: 'Dark theme' };

export default function AdminApp({ initialSection = 'dashboard' }) {
  // Light, System or Dark, remembered per browser, like the client's Theme
  // menu (2026-12-06). As there, "System" is the app's own theme: the look the
  // client and lawyer apps use (APP). It is a dark-family theme.
  const [pref, setPref] = useState('light');
  useEffect(() => {
    try { const m = localStorage.getItem(THEME_KEY); if (THEME_PREFS.includes(m)) setPref(m); } catch { /* storage blocked */ }
  }, []);
  const choosePref = next => {
    setPref(next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* storage blocked */ }
  };
  const mode = pref === 'light' ? 'light' : 'dark';
  const look = pref === 'system' ? 'app' : mode;
  const T = look === 'app' ? APP : mode === 'dark' ? DARK : LIGHT;

  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const signOut = async () => {
    setSigningOut(true);
    await logout();
    window.location.assign('/login');
  };
  const normalizedInitial = PAGE_MAP[initialSection] ? initialSection : 'dashboard';
  const [nav, setNav] = useState(normalizedInitial);
  // One page may open another with something already filled in (Payments → a case in Case tracking).
  const [navArgs, setNavArgs] = useState(null);
  const go = useCallback((id, args = null) => { setNavArgs(args); setNav(id); }, []);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const meRef = useRef(null);
  useEffect(() => {
    if (!menuOpen) return;
    const away = e => { if (meRef.current && !meRef.current.contains(e.target)) setMenuOpen(false); };
    const esc = e => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [menuOpen]);
  const [folded, setFolded] = useState(false);   // desktop: icons-only sidebar
  const Page = useMemo(() => PAGE_MAP[nav] ?? Dashboard, [nav]);
  const dark = mode === 'dark';
  const mainRef = useRef(null);
  const navRef = useRef(null);
  const slider = useNavSlider(navRef, { enabled: dark, activeSel: '.an-item.on' });
  useLateMotion(mainRef, { enabled: dark, cardSel: 'section, aside, .ak-card, .db-card', resetKey: nav });
  usePressBounce(dark, '[data-admin-app]');

  // Gold counts in the sidebar: lawyers waiting for KYC, reports waiting for a
  // decision. Re-read on every page change so a decision clears its badge.
  const [badges, setBadges] = useState({ kyc: 0, reports: 0 });
  const loadBadges = useCallback(async () => {
    const [a, d] = await Promise.all([adminGetAnalytics(), listOpenDisputes({ page: 1, page_size: 1 })]);
    setBadges({ kyc: a?.data?.pending_kyc ?? 0, reports: d?.data?.total ?? 0 });
  }, []);
  useEffect(() => { loadBadges(); }, [nav, loadBadges]);

  // Notifications (2026-12-07): a lawyer waiting for approval arrives live,
  // and the sidebar counts refresh with it.
  const bell = useAdminNotifications(loadBadges);
  const [bellOpen, setBellOpen] = useState(false);
  const closeBell = useCallback(() => setBellOpen(false), []);
  const openFromBell = useCallback(n => {
    setBellOpen(false);
    const target = adminNotificationTarget(n);
    // A fresh seq each time (2026-12-09): already on that page, the key did
    // not change, so the page kept its old filter and list.
    if (target) { setNavArgs({ ...(target[1] || {}), seq: Date.now() }); setNav(target[0]); setDrawerOpen(false); }
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [drawerOpen]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = e => { if (e.key === 'Escape') setDrawerOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const ink = T.text, muted = T.textMuted, line = T.border;
  // The sidebar keeps the theme's own colours: light in light mode (the user
  // asked for it back after trying a deep teal one), dark in dark mode.
  const SB = { bg: T.navBg, ink, muted, faint: T.textFaint, line, ai: T.success };
  // The lawyer sidebar's colour roles (layout.jsx --ln-*), from this theme.
  const navVars = {
    '--an-ink': ink, '--an-dim': `color-mix(in srgb, ${ink} 84%, transparent)`, '--an-muted': muted,
    '--an-hover': 'var(--ak-fill-h)', '--an-line': line, '--an-accent': look === 'app' ? '#3EE0A1' : T.success, '--an-danger': look === 'app' ? '#E5534B' : T.danger,
    '--an-on': look === 'app' ? 'linear-gradient(90deg,#1F7A4D,#147C74)' : mode === 'dark' ? 'linear-gradient(90deg,#286C37,#10867F)' : 'linear-gradient(90deg,#1C7F62,#1A6E73)',
  };
  return (
    <div data-admin-app data-mode={mode} data-look={look} data-motion={dark ? '' : undefined} style={{ colorScheme: mode, display: 'flex', height: '100vh', overflow: 'hidden', background: T.bg, color: ink, fontFamily: '"Hanken Grotesk",system-ui,sans-serif', WebkitFontSmoothing: 'antialiased', ...adminVars(T) }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600&family=Literata:opsz,wght@7..72,600&display=swap');
        [data-admin-app] button,[data-admin-app] input,[data-admin-app] select,[data-admin-app] textarea{font-family:inherit}
        /* The app-wide Lenis smooth scroll swallows the wheel unless an area opts
           out (data-lenis-prevent). The menu shows a thin bar only on hover. */
        .admin-navlist{scrollbar-width:thin;scrollbar-color:transparent transparent}
        .admin-navlist:hover{scrollbar-color:var(--ak-line-hi) transparent}
        .admin-navlist::-webkit-scrollbar{width:6px}
        .admin-navlist::-webkit-scrollbar-thumb{background:transparent;border-radius:6px}
        .admin-navlist:hover::-webkit-scrollbar-thumb{background:var(--ak-line-hi)}
        .admin-me{display:flex;align-items:center;gap:10px;flex:1;min-width:0;width:100%;padding:8px;border:0;border-radius:12px;background:transparent;color:var(--ak-ink);font:inherit;cursor:pointer;text-align:left}
        .admin-me:hover,.admin-me[aria-expanded="true"]{background:var(--ak-fill-h)}
        .admin-me b{display:block;font-size:13.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .admin-me small{display:block;font-size:12px;color:var(--ak-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .admin-menu{position:absolute;left:8px;right:8px;bottom:calc(100% + 6px);z-index:60;padding:6px;border-radius:14px;background:var(--ak-pop);border:1px solid var(--ak-line-hi);box-shadow:0 20px 44px -14px rgba(0,0,0,.45);animation:adminUp .16s ease-out}
        @keyframes adminUp{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
        .admin-menu-who{display:flex;align-items:center;gap:10px;padding:10px;margin-bottom:4px;border-radius:10px;background:var(--ak-fill)}
        .admin-menu button{display:flex;align-items:center;justify-content:space-between;width:100%;height:38px;padding:0 12px;border:0;border-radius:8px;background:none;color:var(--ak-ink);font:inherit;font-size:14px;font-weight:600;cursor:pointer}
        .admin-menu button:hover{background:var(--ak-fill-h)}
        .admin-menu button.danger{color:var(--ak-red)}
        [data-admin-app][data-look="app"] .ak-head h1,[data-admin-app][data-look="app"] .db-head h1{font-family:"Literata",Georgia,serif;font-weight:600;letter-spacing:-.01em}
        .admin-theme{display:flex;flex-direction:column;gap:6px;padding:6px 10px 8px;color:var(--ak-muted);font-size:13px;font-weight:600}
        .admin-theme-seg{position:relative;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px;padding:3px;border-radius:10px;background:var(--ak-fill)}
        .admin-theme-thumb{position:absolute;top:3px;bottom:3px;left:3px;width:calc((100% - 10px) / 3);border-radius:7px;background:var(--ak-bg);box-shadow:0 1px 4px rgba(0,0,0,.25);transition:transform .32s cubic-bezier(.3,1.25,.5,1)}
        .admin-theme-seg[data-pos="1"] .admin-theme-thumb{transform:translateX(calc(100% + 2px))}
        .admin-theme-seg[data-pos="2"] .admin-theme-thumb{transform:translateX(calc(200% + 4px))}
        .admin-menu .admin-theme-seg button{position:relative;z-index:1;height:32px;padding:0 4px;justify-content:center;gap:4px;font-size:12px;border-radius:7px;color:var(--ak-muted);background:transparent;white-space:nowrap;min-width:0}
        .admin-menu .admin-theme-seg button:hover{background:transparent;color:var(--ak-ink)}
        .admin-menu .admin-theme-seg button.on{color:var(--ak-ink)}
        .admin-theme-note{font-size:11.5px;font-weight:500;color:var(--ak-muted)}
        @media (prefers-reduced-motion:reduce){.admin-theme-thumb{transition:none}}
        .admin-menu-sep{height:1px;background:var(--ak-line);margin:4px 6px}
        ${ADMIN_KIT_CSS}
        ${BELL_CSS}
        ${dark ? ADMIN_MOTION_CSS : ''}
        /* Dark polish (2026-12-05 review of every screen): teal checkboxes,
           dark option lists, tinted selected pills (white text on a light pill
           colour was unreadable), and no bright white button on dark glass. */
        [data-admin-app][data-mode="dark"] input[type="checkbox"],[data-admin-app][data-mode="dark"] input[type="radio"]{accent-color:#22B3B9}
        [data-admin-app][data-mode="dark"] select option{background:#0E2627;color:#E8F4F4}
        /* Dark = the client's Dark colours (2026-12-13); System keeps the rules above. */
        [data-admin-app][data-look="dark"] input[type="checkbox"],[data-admin-app][data-look="dark"] input[type="radio"]{accent-color:#10867F!important}
        [data-admin-app][data-look="dark"] select option{background:#403E42;color:#FFFFFF}
        /* Search + filter boxes (2026-12-13, approved preview P7nQgqtNDVkrApgbfZTRuK):
           the client's My Appointments look, a dark well in the filter card. */
        [data-admin-app][data-look="dark"] :is(.ak-box,.ak-sel,.db-search label,.py-fld,.tp-in){background:#222124!important;border-color:transparent!important;box-shadow:none!important;border-radius:10px!important;height:40px}
        [data-admin-app][data-look="dark"] :is(.ak-box,.db-search label,.py-fld):focus-within,[data-admin-app][data-look="dark"] :is(.ak-sel,.tp-in):focus{box-shadow:0 0 0 1px #8FD9C3!important;outline:none}
        /* Outlined see-through buttons (Sign out, …) are filled, as in the client Dark. */
        [data-admin-app][data-look="dark"] main button[style*="background: none"][style*="border: 1px solid"]:not(:disabled){background:color-mix(in srgb,#FFFFFF 11%,var(--ak-card))!important;border-color:color-mix(in srgb,#FFFFFF 16%,transparent)!important}
        [data-admin-app][data-look="dark"] .py-fld select option{color:#FFFFFF;background:#403E42}
        [data-admin-app][data-mode="dark"] .ak-pill[aria-pressed="true"]{background:color-mix(in srgb,var(--c) 24%,transparent);border-color:color-mix(in srgb,var(--c) 70%,transparent);color:var(--ak-ink)}
        [data-admin-app][data-mode="dark"] .ak-pill[aria-pressed="true"] i{background:var(--c)}
        [data-admin-app][data-mode="dark"] .ak-pill[aria-pressed="true"] .n{color:var(--ak-ink)}
        [data-admin-app][data-mode="dark"] .py-btn.dark{background:var(--ak-mint);color:var(--ak-on-mint)}
        .admin-burger{display:none}
        .admin-nav{transition:background .15s,color .15s}
        .admin-nav:not(.on):hover{background:var(--ak-fill-h) !important}
        /* Sidebar items: the lawyer sidebar's rules (lawyer/layout.jsx), 2026-12-09. */
        .admin-sidebar .an-item{position:relative;display:flex;align-items:center;gap:11px;width:100%;height:38px;padding:0 10px;margin:2px 0;border:0;border-radius:9px;background:transparent;color:var(--an-dim);font:inherit;font-size:14.5px;font-weight:550;text-align:left;cursor:pointer;white-space:nowrap;transition:background .15s,color .15s}
        .admin-sidebar .an-item:hover{background:var(--an-hover);color:var(--an-ink)}
        .admin-sidebar .an-ic{position:relative;width:24px;height:24px;flex:none;display:grid;place-items:center;color:var(--an-muted);transition:color .15s}
        .admin-sidebar .an-item:hover .an-ic{color:var(--an-ink)}
        .admin-sidebar .an-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
        .admin-sidebar .an-sec{margin:12px 0 3px;padding:4px 6px;color:var(--an-muted);font-size:10.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
        .admin-sidebar [data-nav-group]:first-child .an-sec{margin-top:2px}
        .admin-sidebar .an-gap{height:1px;margin:8px 10px;background:var(--an-line)}
        .admin-sidebar .an-num{flex:none;width:16px;margin-right:-4px;text-align:right;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--an-muted)}
        .admin-sidebar .an-item:hover .an-num,.admin-sidebar .an-item.on .an-num{color:inherit}
        .admin-sidebar .an-item.on:not(.sub){background:var(--an-on);color:#fff;font-weight:650;box-shadow:0 8px 18px -12px rgba(20,124,116,.9)}
        .admin-sidebar .an-item.on:not(.sub) .an-ic{color:#fff}
        .admin-sidebar .an-badge{flex:none;min-width:20px;height:20px;padding:0 6px;display:grid;place-items:center;border-radius:999px;background:var(--an-danger);color:#fff;font-size:11px;font-weight:700}
        .admin-sidebar .an-dot{position:absolute;top:-2px;right:-3px;width:8px;height:8px;border-radius:50%;background:var(--an-danger);border:2px solid var(--ak-bg)}
        .admin-sidebar .an-item[aria-label]{justify-content:center;padding:0}
        .admin-edge:hover{background:var(--ak-mint) !important;color:var(--ak-on-mint) !important}
        .admin-scrim{display:none}
        @media (max-width:900px){
          .admin-sidebar{position:fixed;top:0;left:0;bottom:0;z-index:60;transform:translateX(-100%);transition:transform .25s cubic-bezier(.4,0,.2,1);box-shadow:0 0 40px rgba(0,0,0,.5)}
          .admin-sidebar.open{transform:translateX(0)}
          .admin-sidebar{width:236px !important}
          .admin-edge{display:none !important}
          .admin-scrim{display:block;position:fixed;inset:0;z-index:55;background:rgba(0,0,0,.55)}
          .admin-burger{display:inline-flex;align-items:center;justify-content:center}
          .admin-main{padding:16px !important;padding-top:64px !important}
        }
      `}</style>

      <button className="admin-burger" onClick={() => setDrawerOpen(true)} aria-label="Open navigation" aria-expanded={drawerOpen}
        style={{ position: 'fixed', top: 14, left: 14, zIndex: 50, width: 38, height: 38, borderRadius: 10, background: T.card, border: `1px solid ${line}`, color: ink, cursor: 'pointer' }}>
        <Ic d="M3 6h18M3 12h18M3 18h18" size={18} />
      </button>
      {drawerOpen && <div className="admin-scrim" onClick={() => setDrawerOpen(false)} aria-hidden />}

      <aside className={`admin-sidebar${drawerOpen ? ' open' : ''}`} style={{ width: folded ? 68 : 236, background: SB.bg, ...navVars, borderRight: `1px solid ${SB.line}`, display: 'flex', flexDirection: 'column', padding: '18px 0 8px', flexShrink: 0, position: 'relative', height: '100%', zIndex: 2, transition: 'width .25s ease' }}>
        <button type="button" className="admin-edge" data-sidebar-toggle="" onClick={() => setFolded(f => !f)}
          aria-label={folded ? 'Expand sidebar' : 'Collapse sidebar'} title={folded ? 'Expand sidebar' : 'Collapse sidebar'}
          style={{ position: 'absolute', top: 22, right: -16, zIndex: 5, width: 32, height: 32, padding: 0, borderRadius: '50%', border: `1px solid ${line}`, background: T.card, color: ink, display: 'grid', placeItems: 'center', cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,.18)' }}>
          <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={folded ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} /></svg>
        </button>
        <div data-admin-brand style={{ display: 'flex', alignItems: 'center', gap: 10, padding: folded ? '0 0 12px' : '0 14px 12px', justifyContent: folded ? 'center' : 'flex-start', borderBottom: `1px solid ${SB.line}`, whiteSpace: 'nowrap', overflow: 'hidden' }}>
          <img src="/logo.png" alt="Attorney.AI" width={38} height={38} style={{ width: 38, height: 38, objectFit: 'contain', flex: 'none' }} />
          {!folded && <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-.01em', color: SB.ink, lineHeight: 1.1 }}>Attorney<span style={{ color: look === 'app' ? T.success : mode === 'dark' ? T.tealInk : SB.ai }}>AI</span></div>
            <div style={{ fontSize: 10.5, color: SB.faint, fontWeight: 800, letterSpacing: '.14em', marginTop: 2 }}>ADMIN</div>
          </div>}
        </div>
        {bellOpen && <AdminBellPanel bell={bell} left={(folded ? 68 : 236) + 10} onClose={closeBell} onOpen={openFromBell} />}
        <nav ref={navRef} className="admin-navlist" data-lenis-prevent data-slider-on={slider ? '' : undefined} style={{ flex: 1, minHeight: 0, padding: '6px 10px 8px', display: 'flex', flexDirection: 'column', overflowY: 'auto', overflowX: 'hidden', ...(slider ? { position: 'relative' } : null) }} aria-label="Admin">
          {slider && <span aria-hidden="true" data-nav-slider="" data-ready={String(slider.ready)} style={{
            width: slider.width, height: slider.height, transform: `translate(${slider.left}px, ${slider.top}px)`,
            borderRadius: 9, background: 'var(--an-on)', boxShadow: '0 8px 18px -12px rgba(20,124,116,.9)' }} />}
          {/* Drawn with the lawyer sidebar's rules (layout.jsx .ln-*), 2026-12-09. */}
          {NAV_GROUPS.map((g, gi) => (
            <div key={g.title} data-nav-group={g.title}>
              {!folded ? <div className="an-sec">{g.title}</div> : gi > 0 && <div className="an-gap" />}
              {g.items.map(item => {
                const active = nav === item.id;
                const n = item.badge ? badges[item.badge] : 0;
                const num = NAV_GROUPS.slice(0, gi).reduce((s, x) => s + x.items.length, 0) + g.items.indexOf(item) + 1;
                // No sub-menus (2026-12-09): Users and System settings show their tabs on the page.
                return (
                  <button key={item.id} type="button" className={`an-item${active ? ' on' : ''}`} data-nav={item.id}
                    onClick={() => { setNavArgs(null); setNav(item.id); setDrawerOpen(false); }}
                    title={folded ? item.label : undefined} aria-label={folded ? item.label : undefined} aria-current={active ? 'page' : undefined}>
                    <span className="an-ic"><Ic d={item.icon} size={19} />{folded && n > 0 && <i className="an-dot" />}</span>
                    {!folded && <>
                      <span className="an-num" aria-hidden="true" data-nav-num>{num}.</span>
                      <span className="an-label">{item.label}</span>
                      {n > 0 && <span className="an-badge" data-nav-badge={item.badge}>{n}</span>}
                    </>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div ref={meRef} style={{ position: 'relative', padding: '8px', borderTop: `1px solid ${SB.line}` }}>
          {menuOpen && (
            <div role="menu" className="admin-menu" data-admin-menu style={{ ...adminVars(T), ...(folded ? { left: 6, width: 240 } : {}) }}>
              <div className="admin-menu-who">
                <Avatar name={user?.full_name || 'Admin'} size={34} />
                <span style={{ minWidth: 0 }}><b style={{ display: 'block', fontSize: 13.5 }}>{user?.full_name || 'Admin'}</b><small style={{ display: 'block', fontSize: 12, color: muted, overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.email}</small></span>
              </div>
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setNav('account'); }}>Account <Ic d={IC.settings} size={17} /></button>
              <div className="admin-theme" role="group" aria-label="Theme" data-admin-theme>
                <span>Theme</span>
                <div className="admin-theme-seg" data-pos={Math.max(0, THEME_PREFS.indexOf(pref))}>
                  <span className="admin-theme-thumb" aria-hidden="true" />
                  {[['light', 'Light', IC.sun], ['system', 'System', IC.monitor], ['dark', 'Dark', IC.moon]].map(([v, label, icon]) => (
                    <button key={v} type="button" role="menuitemradio" aria-checked={pref === v} data-theme-pref={v}
                      className={pref === v ? 'on' : undefined} onClick={() => choosePref(v)}>
                      <Ic d={icon} size={14} /> {label}
                    </button>
                  ))}
                </div>
                <small className="admin-theme-note" key={pref} data-theme-note role="status">{THEME_NOTE[pref]}</small>
              </div>
              <div className="admin-menu-sep" />
              <button type="button" role="menuitem" className="danger" onClick={signOut} disabled={signingOut} data-admin-logout>
                {signingOut ? 'Signing out…' : 'Log out'} <Ic d={IC.logout} size={17} />
              </button>
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexDirection: folded ? 'column' : 'row' }}>
          <button type="button" className="admin-me" data-admin-me aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}
            title={folded ? user?.full_name || 'Admin' : undefined} style={folded ? { justifyContent: 'center', padding: 6 } : undefined}>
            <Avatar name={user?.full_name || 'Admin'} size={34} />
            {!folded && <span style={{ minWidth: 0, flex: 1 }}><b>{user?.full_name || 'Admin'}</b><small>{user?.email || 'Admin'}</small></span>}
            {!folded && <Ic d="M6 15l6-6 6 6" size={15} color={SB.muted} />}
          </button>
          <button type="button" className="admin-nav" data-admin-bell aria-haspopup="dialog" aria-expanded={bellOpen}
            onClick={() => setBellOpen(v => !v)} title="Notifications"
            aria-label={bell.unread ? `Notifications, ${bell.unread} unread` : 'Notifications'}
            style={{ position: 'relative', flex: 'none', width: 38, height: 38, borderRadius: 10, border: 'none', cursor: 'pointer', display: 'grid', placeItems: 'center',
              background: bellOpen ? 'var(--ak-fill-h)' : 'transparent', color: SB.ink }}>
            <Ic d={IC.bell} size={18} color={SB.muted} />
            {bell.unread > 0 && <span data-bell-count style={{ position: 'absolute', top: 2, right: 2, minWidth: 17, height: 17, padding: '0 5px', borderRadius: 999, background: look === 'app' ? T.danger : T.gold, color: look === 'app' ? '#2A0B08' : T.onGold, fontSize: 10.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{bell.unread}</span>}
          </button>
          </div>
        </div>
      </aside>

      <main ref={mainRef} className="admin-main" data-admin-main data-lenis-prevent style={{ flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '26px 34px 40px', position: 'relative', zIndex: 1,
        // Colour and image set separately (2026-12-13): the `background` shorthand
        // beside backgroundAttachment made React warn on every theme change.
        // Dark and System are the flat page colour; Light keeps its soft wash.
        backgroundColor: look !== 'light' ? T.bg : 'transparent',
        backgroundImage: look !== 'light' ? 'none' : 'radial-gradient(900px 500px at 100% 0%,rgba(255,255,255,.55),transparent 60%),linear-gradient(160deg,#DCECEA,#C9E0DD)',
        backgroundAttachment: 'local' }}>
        <AnimatePresence mode="wait">
          <motion.div key={`${nav}:${navArgs?.tab || ''}:${navArgs?.seq || ''}`}
            initial={{ opacity: 0, y: dark ? 14 : 10 }} animate={{ opacity: 1, y: 0 }}
            exit={dark ? { opacity: 0, transition: { duration: 0.12, ease: 'easeOut' } } : { opacity: 0, y: -6 }}
            transition={{ duration: dark ? 0.55 : 0.25, ease: [0.22, 1, 0.36, 1] }}>
            {dark && <TopOnMount mainRef={mainRef} />}
            <Page T={T} nav={setNav} go={go} args={navArgs} user={user} onCounts={loadBadges} />
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
