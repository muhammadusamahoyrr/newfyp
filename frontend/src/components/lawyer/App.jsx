'use client';
// Lawyer App — paste your code here
import AnnouncementBanner from "@/components/shared/AnnouncementBanner.jsx";
import useMyModules from "@/components/shared/useMyModules.js";
import ModuleLinkGuard from "@/components/shared/ModuleLinkGuard.jsx";
import ModuleOff from "@/components/shared/ModuleOff.jsx";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { LAWYER_DARK_LOOK_CSS } from "@/components/lawyer/darkLook.js";
import { useLateMotion, usePageRise, usePressBounce, motionCss } from "@/components/shared/darkMotion.js";
import { DARK, LIGHT, ThemeCtx, ToggleCtx, CaseCtx, NotifCtx } from "./theme.js";
import { ToastContainer } from "@/components/lawyer/Toast.jsx";
import { injectGS } from "./globalStyles.js";
import { Sidebar, ActiveCaseBanner } from "./layout.jsx";
import KycPendingBanner, { kycState, AWAITING_APPROVAL_PAGES } from "./KycPendingBanner.jsx";
import { Icon, I } from "./icons.jsx";
import { DashboardPage } from "./DashboardPage.jsx";
import { CasesPage } from "./CasesPage.jsx";
import { DocWorkflowApp } from "./DocumentsPage.jsx";
import { AppointmentsPage } from "./AppointmentsPage.jsx";
import { useChatDock } from "./ChatDock.jsx";
import { AgreementsPage } from "./AgreementsPage.jsx";
import { CauselistPage } from "./CauselistPage.jsx";
import { CaseLawPage } from "./CaseLawPage.jsx";
import { PaymentsPage } from "./PaymentsPage.jsx";
import { ClientsPage } from "./ClientsPage.jsx";
import { AILegalPage } from "./AILegalPage.jsx";
import { DocAutomationPage } from "./DocAutomationPage.jsx";
import { DocAnalyzerPage } from "./DocAnalyzerPage.jsx";
import { VaultPage } from "./VaultPage.jsx";
import { ReviewQueuePage } from "./ReviewQueuePage.jsx";
import { ProfilePage } from "./ProfilePage.jsx";
import { SettingsPage } from "./SettingsPage.jsx";
import { DisputesInboxPage } from "./DisputesInboxPage.jsx";
import { BailCheckerPage, CalculatorsPage } from "./LegalToolsPage.jsx";
import { OnboardingPage, ONBOARDED_KEY, isLawyerOnboarded } from "./OnboardingPage.jsx";
import { onNotification } from "@/lib/notificationTarget.js";
import { quickReviewInbox } from "@/lib/api.js";
import { getMe, getNotifications, listReviewInbox, reviewQueueV2, markNotificationRead, markAllNotificationsRead, openNotificationSocket, getLawyerActions } from "@/lib/api.js";
import { lawyerNotificationTarget, broadcastNotification, reconnectDelay } from "@/lib/notificationTarget.js";

const DocumentsPage = DocWorkflowApp;
const pageMap = { dashboard: DashboardPage, cases: CasesPage, documents: DocumentsPage, appointments: AppointmentsPage, agreements: AgreementsPage, causelist: CauselistPage, caselaw: CaseLawPage, payments: PaymentsPage, clients: ClientsPage, "ai-legal": AILegalPage, "doc-automation": DocAutomationPage, "doc-analyzer": DocAnalyzerPage, vault: VaultPage, "review-queue": ReviewQueuePage, "overseas-disputes": DisputesInboxPage, profile: ProfilePage, settings: SettingsPage, onboarding: OnboardingPage, "bail-checker": BailCheckerPage, calculators: CalculatorsPage };

const _fmtAgo = (iso) => {
    if (!iso) return "";
    const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (mins < 60) return `${mins}m ago`;
    if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
    return `${Math.round(mins / 1440)}d ago`;
};

/* THE ADDRESS FOLLOWS THE PAGE (2026-10-09). Navigation is state, so a sidebar
 * click left the URL on the entry route: a refresh, a bookmark or a copied
 * link went back to wherever the lawyer had first landed. Each page with its
 * own route (src/app/lawyer/**) now writes it, and Back/Forward walk them.
 * Pages without a route (onboarding) leave the address alone. */
export const PAGE_PATH = {
    dashboard: "/lawyer", cases: "/lawyer/cases", documents: "/lawyer/documents",
    "doc-automation": "/lawyer/doc-automation", vault: "/lawyer/vault",
    "doc-analyzer": "/lawyer/documents/analyzer", "review-queue": "/lawyer/documents/review-queue",
    agreements: "/lawyer/agreements", appointments: "/lawyer/appointments", causelist: "/lawyer/causelist",
    caselaw: "/lawyer/caselaw", payments: "/lawyer/payments", clients: "/lawyer/clients",
    "ai-legal": "/lawyer/ai-assistant", "overseas-disputes": "/lawyer/disputes", profile: "/lawyer/profile",
    "bail-checker": "/lawyer/tools/bail", calculators: "/lawyer/tools/calculators", settings: "/lawyer/settings",
};
// Each lawyer module's own page, for ModuleLinkGuard (2026-12-08).
const LAWYER_MODULE_PATHS = Object.fromEntries(
    ["appointments", "cases", "clients", "causelist", "ai-legal", "documents", "doc-automation",
     "vault", "agreements", "caselaw", "bail-checker", "calculators"]
        .filter(k => PAGE_PATH[k]).map(k => [k, [PAGE_PATH[k]]]));
const pageOfPath = path => Object.keys(PAGE_PATH).find(p => PAGE_PATH[p] === path.replace(/\/+$/, "") ) || null;

/* Pages hidden from lawyers for now (2026-10-19, user's request). Their code
 * is kept. Whatever asks for one (a notification, an old link, the address
 * bar) lands on the dashboard instead. To bring one back, take it out of this
 * set and restore its nav item in layout.jsx and its src/app/lawyer route. */
// Agreements came back 2026-11-25: a client can send a lawyer an agreement to
// sign, and with the page hidden there was nowhere to sign it.
export const HIDDEN_PAGES = new Set(["payments"]);

// Names for the "turned off" notice (the keys are the admin's module keys).
const MODULE_LABEL = { appointments: "Appointments", cases: "Cases", clients: "Clients", causelist: "Cause Lists",
    "ai-legal": "AI Assistant", documents: "Document Review", "doc-automation": "Legal Drafting", vault: "Vault",
    agreements: "Agreements", caselaw: "Legal Library", "bail-checker": "Bail Checker", calculators: "Calculators" };

const LAWYER_MOTION_CSS = motionCss("[data-app-shell][data-motion]", "main.lw-main");

export default function App({ initialPage = "dashboard" }) {
    const moduleOn = useMyModules();
    // Light by default for every role (2026-12-11); the toggle still switches to dark.
    const [isDark, setIsDark] = useState(false);
    const t = isDark ? DARK : LIGHT;
    // The chat windows (in the layout) follow this page's light / dark.
    const dock = useChatDock();
    useEffect(() => { dock?.setDark(isDark); }, [dock, isDark]);
    const [page, setPage] = useState(HIDDEN_PAGES.has(initialPage) ? "dashboard" : initialPage);
    // Admin approval (2026-12-10): null = not known yet / approved.
    const [kyc, setKyc] = useState(null);
    const refreshKyc = async () => {
        const { data } = await getMe();
        if (data) setKyc(kycState(data));
    };
    useEffect(() => {
        if (HIDDEN_PAGES.has(page)) setPage("dashboard");
    }, [page]);
    useEffect(() => {
        const path = PAGE_PATH[page];
        if (!path || typeof window === "undefined" || window.location.pathname === path) return;
        window.history.pushState({ lawyerPage: page }, "", path);
    }, [page]);
    useEffect(() => {
        const onPop = () => { const p = pageOfPath(window.location.pathname); if (p) setPage(p); };
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
    }, []);

    // Onboarding gate. The SERVER decides whether this lawyer has onboarded;
    // localStorage is only a cache so a returning lawyer doesn't flash the wizard
    // while /users/me is in flight.
    useEffect(() => {
        let cancelled = false;

        let cached = null;
        try { cached = localStorage.getItem(ONBOARDED_KEY); } catch {}
        if (cached !== "1") setPage("onboarding");   // optimistic, corrected below

        (async () => {
            const { data, error } = await getMe();
            if (cancelled) return;
            // Fail OPEN. A network blip must never lock a lawyer out of the app —
            // that was the whole failure mode this gate used to have. Returning
            // here was not enough: with no cache (a new browser, cleared site
            // data) the wizard was already shown optimistically above, and a
            // failed read left the lawyer on it (audit 2026-11-22, low #5). Only
            // a cache that says "not onboarded" keeps the wizard up.
            if (error || !data) {
                if (cached !== "0") {
                    setPage(prev => (prev !== "onboarding" ? prev
                        : initialPage === "onboarding" ? "dashboard" : initialPage));
                }
                return;
            }

            const onboarded = isLawyerOnboarded(data);
            setKyc(kycState(data));
            try { localStorage.setItem(ONBOARDED_KEY, onboarded ? "1" : "0"); } catch {}

            setPage(prev => {
                if (!onboarded) return "onboarding";
                if (prev !== "onboarding") return prev;
                // Server says they're done but we optimistically showed the wizard —
                // send them where they were actually headed.
                return initialPage === "onboarding" ? "dashboard" : initialPage;
            });
        })();

        return () => { cancelled = true; };
    }, [initialPage]);
    // Document review requests: the Review Queue is listed only once the
    // server confirms the feature is on (a 404 feature_disabled hides it).
    const [reviewQueueOn, setReviewQueueOn] = useState(false);
    useEffect(() => {
        let alive = true;
        // Asked once per browser session: while the feature is off the probe
        // answers 404, and every page load used to repeat it (a red console
        // line each time).
        let cached = null;
        try { cached = sessionStorage.getItem("aai-review-queue-on"); } catch { /* storage blocked */ }
        if (cached === "0" || cached === "1") { setReviewQueueOn(cached === "1"); return () => { alive = false; }; }
        listReviewInbox({ limit: 1 }).then(res => {
            const on = Boolean(res && !res.error && res.data);
            try { sessionStorage.setItem("aai-review-queue-on", on ? "1" : "0"); } catch { /* storage blocked */ }
            if (alive) setReviewQueueOn(on);
        }).catch(() => {});
        return () => { alive = false; };
    }, []);
    // How many documents wait for this lawyer's decision: the Document review
    // badge. The server's own count, re-read as the lawyer moves between pages
    // (a decision lowers it). Off, or on any failure, there is no badge.
    const [pendingReviews, setPendingReviews] = useState(0);
    useEffect(() => {
        let alive = true;
        // Quick-review requests count too (2026-12-09): they expire in 24h and
        // showed on no badge.
        const read = () => Promise.all([
            reviewQueueV2({ status: "submitted", limit: 1 }).catch(() => null),
            Promise.resolve(quickReviewInbox()).catch(() => null),
        ]).then(([res, quick]) => {
            if (!alive) return;
            const items = Array.isArray(quick?.data) ? quick.data : (quick?.data?.items || []);
            const waiting = items.filter(r => r.status === "requested" && (!r.expires_at || new Date(r.expires_at) > new Date())).length;
            setPendingReviews((Number(res?.data?.counts?.submitted) || 0) + waiting);
        }).catch(() => {});
        read();
        // A decision on Document review lowers it without a page change.
        window.addEventListener("attorney:review-decided", read);
        // ...and a new submission or a withdrawal moves it too (2026-12-09).
        const off = onNotification(n => {
            const ty = String(n?.type || "");
            if (ty.startsWith("document_") || ty.startsWith("quick_review_") || ty.startsWith("review_request")) read();
        });
        return () => { alive = false; window.removeEventListener("attorney:review-decided", read); off(); };
    }, [page]);
    const [collapsed, setCollapsed] = useState(false);
    const [navOpen, setNavOpen] = useState(false);   // mobile sidebar drawer
    const [apptRequests, setApptRequests] = useState(0);
    const [activeCase, setActiveCaseState] = useState(null);
    const [openCaseId, setOpenCaseId] = useState(null);           // FIX: global workspace state
    const [notifs, setNotifs] = useState([]);
    const [docs, setDocs] = useState({});
    const toggle = () => setIsDark(d => !d);
    const mainRef = useRef(null);

    useEffect(() => {
        const toNotif = (n, unread) => ({
            id: n.id || n._id,
            type: n.type || "info",
            title: n.title || "",
            body: n.body || "",
            payload: n.payload || {},
            route: n.payload?.route || null,
            time: _fmtAgo(n.created_at),
            at: n.created_at || null,
            unread,
        });
        // The server's list, merged over what is shown: local-only notices
        // (this browser's own action results) stay; server rows are replaced.
        // A row pushed while this read was in flight is kept (2026-12-09).
        const loadAll = () => getNotifications().then(({ data }) => {
            if (!Array.isArray(data)) return;
            const server = data.map(n => toNotif(n, !n.read));
            const ids = new Set(server.map(r => r.id));
            setNotifs(p => [...p.filter(x => !x.local && !ids.has(x.id) && x.unread), ...server, ...p.filter(x => x.local)]);
        }).catch(() => {});
        loadAll();

        // Live updates. The socket used to be opened once: a server restart, a
        // dropped Wi-Fi or a sleeping laptop closed it for good, and nothing
        // arrived until a manual reload. Now it reconnects with backoff and
        // re-reads the list, so anything sent while it was down is not lost.
        let ws = null;
        let cancelled = false;
        let attempt = 0;
        let retryTimer = null;
        const scheduleRetry = () => {
            if (cancelled) return;
            retryTimer = setTimeout(connect, reconnectDelay(attempt));
            attempt += 1;
        };
        const connect = () => {
            if (cancelled) return;
            openNotificationSocket((msg) => {
                // Read in another tab or device (2026-12-09).
                if (msg?.type === "notifications_read") {
                    const ids = new Set(Array.isArray(msg.ids) ? msg.ids : []);
                    const before = msg.before ? Date.parse(msg.before) : null;
                    setNotifs(p => p.map(x => (ids.has(x.id) || (msg.all && !x.local
                        && (before === null || (x.at && Date.parse(x.at) <= before)))) ? { ...x, unread: false } : x));
                    return;
                }
                if (msg?.type !== "notification" || !msg.notification) return;
                const n = msg.notification;
                const row = toNotif(n, true);
                setNotifs(p => [row, ...p.filter(x => x.id !== row.id)]);
                // Open pages refresh themselves from this (appointments, cases).
                broadcastNotification(row);
            }).then(sock => {
                if (cancelled) { try { sock?.close(); } catch {} return; }
                if (!sock) { scheduleRetry(); return; }
                ws = sock;
                sock.addEventListener?.("open", () => {
                    // Catch up on every open, the first too (2026-12-09): a
                    // notice made before the socket came up was never shown.
                    loadAll();
                    // Open threads re-read too after a drop (2026-12-09).
                    if (attempt > 0) broadcastNotification({ type: "live_reconnected", payload: {} });
                    attempt = 0;
                });
                sock.addEventListener?.("close", () => { if (ws === sock) { ws = null; scheduleRetry(); } });
            }).catch(scheduleRetry);
        };
        connect();
        return () => {
            cancelled = true;
            clearTimeout(retryTimer);
            try { ws?.close(); } catch {}
        };
    }, []);

    useEffect(() => {
        if (!isDark && mainRef.current) mainRef.current.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page]);
    // Dark (2026-12-13): the client's Dark motion. The new page starts at the
    // top before it is painted (the smooth scroll-behavior used to scroll the
    // new page up in view), rises in, and its late content moves instead of
    // popping; every button gets a short press.
    useLayoutEffect(() => {
        const m = mainRef.current;
        if (!isDark || !m) return;
        if (m.scrollTo) m.scrollTo({ top: 0, behavior: "instant" }); else m.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page]);
    usePageRise(() => (mainRef.current ? [...mainRef.current.children] : []), { enabled: isDark, key: page });
    useLateMotion(mainRef, { enabled: isDark && page !== "ai-legal", resetKey: page });
    usePressBounce(isDark, "[data-app-shell]");

    useEffect(() => { injectGS(t); }, [t]);
    // The lawyer app's global styles (`* {margin:0}`, `html {font-size:15px}`,
    // DM Sans on body and controls) leave with it. Left in <head>, they styled
    // every client screen reached afterwards without a full page load.
    useEffect(() => () => {
        for (const id of ["ag-gs", "ag-extra"]) document.getElementById(id)?.remove();
    }, []);

    useEffect(() => {
        const id = "ag-extra"; if (document.getElementById(id)) return;
        const s = document.createElement("style"); s.id = id;
        s.textContent = `@keyframes slideInRight{from{transform:translateX(100%);opacity:0}to{transform:translateX(0);opacity:1}}`;
        document.head.appendChild(s);
    }, []);

    const setActiveCase = (id) => { setActiveCaseState(id); };
    // A notice made in this browser (an action's result). It has no server
    // row, so it is marked local and never sent to the server to be "read":
    // its made-up id used to produce a failing request on every click.
    const addNotif = (n) => setNotifs(p => [{ ...n, id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, unread: true, local: true }, ...p]);
    const clearNotif = (id) => {
        const row = notifs.find(n => n.id === id);
        setNotifs(p => p.map(n => n.id === id ? { ...n, unread: false } : n));
        // A failed write puts it back (2026-12-09): apiFetch returns {error},
        // so the old .catch never ran and the row came back unread on reload.
        if (row && !row.local) Promise.resolve(markNotificationRead(id)).then(r => {
            if (r?.error) {
                setNotifs(p => p.map(n => n.id === id ? { ...n, unread: true } : n));
            }
        }).catch(() => {});
    };
    /** Read every unread notice about one appointment's messages (2026-12-09):
     *  reading the chat left them unread in the bell. */
    const clearAppointmentMessages = (apptId) => {
        notifs.filter(n => n.unread && !n.local && n.type === "appointment_message"
            && n.payload?.appointment_id === apptId).forEach(n => clearNotif(n.id));
    };
    /** Open what a notification is about: its page, and its case if it has one. */
    const openNotif = (n) => {
        clearNotif(n.id);
        const target = lawyerNotificationTarget(n.type, n.payload);
        if (target) {
            // A message opens the case ON its Messages tab (2026-12-09).
            if (n.type === "case_message" && target.caseId) {
                try { sessionStorage.setItem("attorney:lawyer-case-tab", "messages"); } catch { /* storage off */ }
            }
            if (target.caseId) setOpenCaseId(target.caseId);
            // A document notification opens THAT document on Document review:
            // read on mount if the page is not open yet, heard live if it is.
            if (target.docId) {
                try { sessionStorage.setItem("attorney:lawyer-open-doc", target.docId); } catch { /* storage off */ }
                window.dispatchEvent(new CustomEvent("attorney:open-review-doc", { detail: target.docId }));
            }
            // An appointment notification opens THAT appointment (2026-10-12).
            if (target.appointmentId) {
                try {
                    sessionStorage.setItem("attorney:lawyer-open-appointment", target.appointmentId);
                    if (target.thread) sessionStorage.setItem("attorney:lawyer-open-appointment-thread", target.appointmentId);
                } catch { /* storage off */ }
                window.dispatchEvent(new CustomEvent("attorney:open-appointment", { detail: target.appointmentId }));
            }
            // An agreement notification opens THAT agreement (2026-11-25), not
            // just the list, where it could sit on another page or filter.
            if (target.agreementId) {
                // The ADDRESS names it (refresh, copied link, Back/Forward);
                // the stored id is only the hand-over if the page mounts later.
                try {
                    const next = `${PAGE_PATH.agreements}?agreement=${encodeURIComponent(target.agreementId)}`;
                    if (window.location.pathname + window.location.search !== next) window.history.pushState({ lawyerPage: "agreements" }, "", next);
                } catch { /* history unavailable */ }
                try { sessionStorage.setItem("attorney:lawyer-open-agreement", target.agreementId); } catch { /* storage off */ }
                window.dispatchEvent(new CustomEvent("attorney:open-agreement", { detail: target.agreementId }));
            }
            // A hire request opens on New requests, on THAT request (2026-12-09).
            if (target.requestId !== undefined) {
                try { sessionStorage.setItem("attorney:lawyer-open-request", target.requestId || ""); } catch { /* storage off */ }
                window.dispatchEvent(new CustomEvent("attorney:open-request", { detail: target.requestId || "" }));
            }
            // A review request opens THAT request (2026-12-09): the queue reads
            // ?request= when it mounts.
            if (target.reviewRequestId) {
                try {
                    window.history.pushState({ lawyerPage: "review-queue" }, "",
                        `${PAGE_PATH["review-queue"]}?request=${encodeURIComponent(target.reviewRequestId)}`);
                } catch { /* history unavailable */ }
                // Heard by an already-open queue (2026-12-09).
                window.dispatchEvent(new CustomEvent("attorney:open-review-request", { detail: target.reviewRequestId }));
            }
            setPage(target.page);
            return true;
        }
        if (n.route) { window.location.href = n.route; return true; }
        return false;
    };
    const clearAll = () => {
        let flipped = new Set();
        const newest = notifs.filter(n => !n.local && n.at).map(n => n.at).sort().pop() || null;
        setNotifs(p => { flipped = new Set(p.filter(n => n.unread).map(n => n.id)); return p.map(n => ({ ...n, unread: false })); });
        Promise.resolve(markAllNotificationsRead(newest)).then(r => {
            if (r?.error) {
                setNotifs(p => p.map(n => flipped.has(n.id) ? { ...n, unread: true } : n));
            }
        }).catch(() => {});
    };

    // Sidebar badges, from unread SERVER notifications of the real types.
    const unreadMsgs = notifs.filter(n => n.type === "case_message" && n.unread && !n.local).length;
    // Appointments: requests still waiting for an answer, the SERVER's count
    // (2026-12-09) -- the same number as the Pending card. It used to count
    // unread "booked" notices, which stayed after every request was answered.
    const unreadAppts = apptRequests;

    // Re-read on a page change, on any appointment notice, and when the
    // Appointments page changes something (accept / decline / cancel).
    const apptNoticeCount = notifs.filter(n => String(n.type || "").startsWith("appointment")).length;
    useEffect(() => {
        let alive = true;
        const read = () => getLawyerActions().then(({ data, error }) => {
            if (alive) setApptRequests(error || !data ? 0 : Number(data.appointment_requests) || 0);
        }).catch(() => {});
        read();
        window.addEventListener("attorney:appointments-changed", read);
        return () => { alive = false; window.removeEventListener("attorney:appointments-changed", read); };
    }, [page, apptNoticeCount]);

    const caseCtxVal = { activeCase, setActiveCase, openCaseId, setOpenCaseId, docs, setDocs, setPage, moduleOn };
    // A chat read in the dock clears its bell rows (2026-12-09).
    const clearMsgsRef = useRef(clearAppointmentMessages);
    clearMsgsRef.current = clearAppointmentMessages;
    useEffect(() => {
        const heard = (e) => { if (e?.detail) clearMsgsRef.current(e.detail); };
        window.addEventListener("attorney:thread-read", heard);
        return () => window.removeEventListener("attorney:thread-read", heard);
    }, []);
    const notifCtxVal = { notifs, addNotif, clearNotif, clearAll, openNotif, clearAppointmentMessages };

    const Page = (!HIDDEN_PAGES.has(page) && pageMap[page]) || DashboardPage;
    // Gates only the active-case banner now (off by design). The Topbar it also
    // gated was never shown and has been removed with its inert search box.
    const hideTopbar = true;

    return (
        <ToastContainer theme={t} variant={isDark ? "stack" : "classic"}>
            <ModuleLinkGuard mods={moduleOn} paths={LAWYER_MODULE_PATHS} />
            <ThemeCtx.Provider value={t}><ToggleCtx.Provider value={toggle}>
                <CaseCtx.Provider value={caseCtxVal}><NotifCtx.Provider value={notifCtxVal}>
                    {/* The shell is exactly the window's height and never scrolls
                        itself: only <main> scrolls, so the sidebar stays put the
                        way an app sidebar should. With `minHeight` a long page
                        (Settings) grew the window, the whole document scrolled,
                        and the sidebar went with it. */}
                    {isDark && <style>{LAWYER_MOTION_CSS + LAWYER_DARK_LOOK_CSS}</style>}
                    <div data-app-shell data-motion={isDark ? "" : undefined} data-dark-look={isDark ? "" : undefined} style={{ display: "flex", height: "100vh", overflow: "hidden", background: t.bg, position: "relative" }}>
                        {/* Gradient mesh background */}
                        <div aria-hidden style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 0, backgroundImage: t.mode === "dark"
                            ? "none"   /* client Dark is flat grey (2026-12-13) */
                            : "radial-gradient(ellipse at 15% 12%, rgba(44,96,110,0.07) 0%, transparent 52%), radial-gradient(ellipse at 82% 78%, rgba(44,140,150,0.05) 0%, transparent 48%), radial-gradient(ellipse at 48% 95%, rgba(91,140,212,0.04) 0%, transparent 42%)" }} />
                        {/* Noise texture overlay */}
                        <div aria-hidden style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 0, opacity: t.mode === "dark" ? 0 : 0.022, backgroundImage: "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")" }} />
                        {page !== "onboarding" && (
                            <>
                                {/* Mobile hamburger — .lw-burger hides it above 900px */}
                                <button
                                    className="lw-burger"
                                    onClick={() => setNavOpen(true)}
                                    aria-label="Open navigation"
                                    aria-expanded={navOpen}
                                    style={{
                                        position: "fixed", top: 12, left: 12, zIndex: 50,
                                        width: 38, height: 38, borderRadius: 10,
                                        background: t.surface, border: `1px solid ${t.border}`,
                                        color: t.primary, cursor: "pointer",
                                    }}>
                                    <Icon d={I.menu} size={17} />
                                </button>
                                {navOpen && <div className="lw-scrim" onClick={() => setNavOpen(false)} aria-hidden />}
                                <Sidebar page={page} setPage={setPage} collapsed={collapsed} setCollapsed={setCollapsed}
                                    unreadMsgs={unreadMsgs} unreadAppts={unreadAppts} pendingReviews={pendingReviews} toggleTheme={toggle} isDark={isDark}
                                    mobileOpen={navOpen} onNavigate={() => setNavOpen(false)}
                                    reviewQueueOn={reviewQueueOn}
                                    waitingIds={kyc && page !== "onboarding" ? AWAITING_APPROVAL_PAGES : null} />
                            </>
                        )}
                        <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minWidth: 0, position: "relative", zIndex: 1 }}>
                            {kyc && page !== "onboarding" && (
                                <KycPendingBanner kyc={kyc} dark={isDark} onOpenSettings={() => setPage("settings")} />
                            )}
                            <AnnouncementBanner />
                            {/* Active case banner — visible on all pages except ai-legal */}
                            {activeCase && !hideTopbar && page !== "ai-legal" && (
                                <ActiveCaseBanner caseId={activeCase} onClear={() => { setActiveCaseState(null); setOpenCaseId(null); }} />
                            )}
                            {/* FIX: removed key={page} — was destroying all page state on every navigation */}
                            <main ref={mainRef} data-lenis-prevent className="page-enter lw-main" style={{ flex: 1, display: "flex", flexDirection: "column", overflow: ["ai-legal", "cases", "clients", "doc-automation", "doc-analyzer", "documents", "vault", "agreements", "onboarding", "caselaw", "causelist", "overseas-disputes"].includes(page) ? "hidden" : "auto", scrollBehavior: "smooth", padding: ["ai-legal", "cases", "clients", "doc-automation", "doc-analyzer", "documents", "vault", "agreements", "onboarding", "caselaw", "causelist", "overseas-disputes", "appointments", "bail-checker", "calculators", "profile", "settings", "dashboard"].includes(page) ? 0 : 24 }}>
                                {page === "onboarding"
                                    ? <OnboardingPage t={t} role="lawyer" onComplete={() => {
                                        try { localStorage.setItem(ONBOARDED_KEY, "1"); } catch {}
                                        refreshKyc();
                                        setPage("dashboard");
                                    }} />
                                    : moduleOn?.[page] === false ? <ModuleOff label={MODULE_LABEL[page] || "This feature"} /> : <Page />
                                }
                            </main>
                        </div>
                    </div>
                </NotifCtx.Provider></CaseCtx.Provider>
            </ToggleCtx.Provider></ThemeCtx.Provider>
        </ToastContainer>
    );
}
