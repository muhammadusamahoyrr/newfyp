'use client';
import { useState, useEffect, useMemo } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { tabForPath } from './clientRoutes.js';
import { useAuth } from '@/context/AuthContext.jsx';
import Dashboard from './Dashboard.jsx';
import { DARK, LIGHT } from '@/components/admin/themes.js';
import { CLIENT_THEME_REFINED, clientThemeOnTokens } from './clientTheme.js';
import { ToastContainer } from '@/components/shared/Toast.jsx';

// The client's theme choice:
//   'light'  — the light theme (refined);
//   'system' — the app's OWN original theme, exactly as it was (dark);
//   'dark'   — the refined dark theme.
// Kept under its own key; 'aai-theme' still holds the resolved 'dark'/'light'.
// With nothing saved, the app opens in LIGHT (2026-12-11: light by default for
// every role). The key is versioned so a browser that saved the old default
// (System) also starts in Light once; a choice made after that is kept.
const PREF_KEY = 'aai-client-theme-pref-v2';
const PREFS = ['light', 'system', 'dark'];

// Mounted ONCE by app/(client)/layout.jsx and kept alive across client URLs;
// the URL picks the tab (see clientRoutes.js). `initialTab` still wins when
// given (tests mount this directly).
export default function ClientApp({ initialTab }) {
  const router = useRouter();
  const pathname = usePathname();
  const [startTab] = useState(() => initialTab || tabForPath(pathname) || 'overview');
  const { logout } = useAuth();
  const [themePref, setThemePref] = useState('light');
  // Nothing is saved until the stored choice has been read (2026-12-13): the
  // save effect below ran first with the 'light' default and overwrote a saved
  // Dark, so with React's double-run effects in development a reload came
  // back Light.
  const [prefLoaded, setPrefLoaded] = useState(false);

  useEffect(() => {
    try {
      const pref = localStorage.getItem(PREF_KEY);
      if (PREFS.includes(pref)) setThemePref(pref);
    } catch {}
    setPrefLoaded(true);
  }, []);

  const isDark = themePref !== 'light';
  // The refinements apply to Light and Dark; "System" is the original look.
  const refined = CLIENT_THEME_REFINED && themePref !== 'system';

  // Keep the boot colour (see app/(client)/layout.jsx) in step with an
  // in-app theme change, so the page behind the app never shows the old one.
  useEffect(() => {
    if (!prefLoaded || typeof document === 'undefined') return;
    const root = document.documentElement;
    const c = themePref === 'dark' ? '#343237' : themePref === 'light' ? '#EEF3F1' : '';
    if (c) { root.style.setProperty('--aai-boot-bg', c); root.setAttribute('data-aai-boot', themePref); }
    else { root.style.removeProperty('--aai-boot-bg'); root.removeAttribute('data-aai-boot'); }
  }, [themePref, prefLoaded]);
  // Leaving the client app (sign out) must not leave its colour on other pages.
  useEffect(() => () => {
    if (typeof document === 'undefined') return;
    document.documentElement.style.removeProperty('--aai-boot-bg');
    document.documentElement.removeAttribute('data-aai-boot');
  }, []);

  useEffect(() => {
    if (!prefLoaded) return;
    try {
      localStorage.setItem(PREF_KEY, themePref);
      localStorage.setItem('aai-theme', isDark ? 'dark' : 'light');
    } catch {}
  }, [themePref, isDark, prefLoaded]);

  const toggleTheme = () => setThemePref(isDark ? 'light' : 'system');
  const toastTheme = useMemo(() => clientThemeOnTokens(isDark ? DARK : LIGHT, { refined }), [isDark, refined]);

  // The ONE toast provider for every live client screen. Without it useToast()
  // fell back to a no-op and every client toast — successes and refusals alike —
  // was silently dropped; the only container lived in the unused legacy App.jsx.
  return (
    <ToastContainer theme={toastTheme} variant={refined && isDark ? 'stack' : 'classic'}>
      <Dashboard
        initialTab={startTab}
        isDark={isDark}
        toggleTheme={toggleTheme}
        themePref={themePref}
        setThemePref={setThemePref}
        refined={refined}
        go={async (target) => {
          if (target === 'signout') { await logout(); router.push('/'); }
          else if (target === 'landing') router.push('/');
          else if (target === 'login') router.push('/login');
        }}
      />
    </ToastContainer>
  );
}
