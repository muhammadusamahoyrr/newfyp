'use client';
import ProtectedRoute from '@/components/shared/ProtectedRoute';
import ClientApp from '@/components/client/ClientApp';

// The client app is mounted HERE, once, and survives navigation between client
// URLs; the URL only chooses the visible screen (components/client/clientRoutes.js).
// Each page used to render its own <ClientApp>, so every sidebar click tore down
// and rebuilt the shell, reloaded cases/appointments/notifications and reopened
// the notification socket. The pages now render nothing themselves; a page that
// needs to act (e.g. documents/analyzer's redirect) still runs as `children`.
// Before the app (and its theme) has loaded, a refresh showed the old teal
// screen and then switched to the chosen theme. This runs while the HTML is
// parsed, before paint: it reads the saved client theme and colours the page
// and the sign-in spinner to match. "System" keeps the original colour.
const BOOT = `try{var p=localStorage.getItem('aai-client-theme-pref-v2')||'light';var c=p==='dark'?'#343237':p==='light'?'#EEF3F1':'';if(c){document.documentElement.style.setProperty('--aai-boot-bg',c);document.documentElement.setAttribute('data-aai-boot',p)}}catch(e){}`;

export default function ClientLayout({ children }) {
  return (
    <ProtectedRoute allowedRoles={['client']}
      bootScript={<script dangerouslySetInnerHTML={{ __html: BOOT }} />}>
      <ClientApp />
      {children}
    </ProtectedRoute>
  );
}
