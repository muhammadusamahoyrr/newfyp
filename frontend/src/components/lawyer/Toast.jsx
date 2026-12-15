'use client';
/* LAWYER-OWNED COPY (2026-10-08). Forked from components/shared/Toast.jsx so lawyer screens can
 * change freely without touching the finalized client screens, which keep the
 * original. Change THIS file for the lawyer side; a fix both sides need must be
 * made in both (tests/docs_isolation). */
import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import Ic from "./Ic.jsx";

export const ToastCtx = createContext(null);
export const useToast = () => {
    const ctx = useContext(ToastCtx);
    return ctx || { show: () => { } };
};

/* Stacked toasts (lawyer Dark only, opt-in with variant="stack", 2026-12-13):
   the client Dark motion, in the lawyer toast's own colours. Toasts rise from
   below, the newest sits in front and older ones tuck behind it; hovering the
   stack fans them out and pauses their timers; a toast slides down to leave. */
const GAP = 12;
const PEEK = 14;
const VISIBLE = 3;
const EXIT_MS = 400;
const EASE = "cubic-bezier(.21,1.02,.73,1)";

const StackToast = ({ t, index, expanded, offset, frontHeight, onHeight, c }) => {
    const ref = useRef(null);
    const [mounted, setMounted] = useState(false);
    useLayoutEffect(() => {
        if (ref.current) onHeight(t.id, ref.current.getBoundingClientRect().height);
    });
    useEffect(() => {
        const r = requestAnimationFrame(() => setMounted(true));
        return () => cancelAnimationFrame(r);
    }, []);
    const hidden = index >= VISIBLE;
    const lift = expanded ? -offset : -index * PEEK;
    const scale = expanded ? 1 : 1 - index * 0.05;
    let transform = `translateY(${lift}px) scale(${scale})`;
    let opacity = hidden ? 0 : 1;
    if (!mounted) { transform = "translateY(100%)"; opacity = 0; }
    if (t.leaving) { transform = `translateY(${lift}px) translateY(60%) scale(${scale})`; opacity = 0; }
    const collapsedBehind = !expanded && index > 0;
    return (
        <li ref={ref} data-toast-stack-item="" data-index={index} role="status" aria-live="polite" style={{
            position: "absolute", right: 0, bottom: 0, width: "100%", boxSizing: "border-box",
            listStyle: "none", margin: 0,
            background: c.bg, border: `1.5px solid ${c.border}`, borderRadius: 14,
            padding: "14px 18px", display: "flex", gap: 12, alignItems: "center",
            boxShadow: "0 8px 24px rgba(0,0,0,0.15)", pointerEvents: hidden || t.leaving ? "none" : "auto",
            transformOrigin: "center bottom", transform, opacity, zIndex: 100 - index,
            ...(collapsedBehind && frontHeight ? { height: frontHeight, overflow: "hidden" } : {}),
            transition: `transform ${EXIT_MS}ms ${EASE}, opacity ${EXIT_MS}ms ${EASE}, height ${EXIT_MS}ms ${EASE}`,
        }}>
            <span style={{ display: "flex", flex: "none", opacity: collapsedBehind ? 0 : 1, transition: `opacity ${EXIT_MS}ms` }}>
                <Ic n={c.icon} s={18} c={c.color} />
            </span>
            <span style={{ fontSize: 14, color: c.color, fontWeight: 600,
                opacity: collapsedBehind ? 0 : 1, transition: `opacity ${EXIT_MS}ms` }}>{t.msg}</span>
        </li>
    );
};

export const ToastContainer = ({ theme, variant = "classic", children }) => {
    const [toasts, setToasts] = useState([]);
    // A counter, not Date.now(): two toasts shown in the same millisecond got
    // the same id, so they shared a React key and either timer removed both.
    const nextId = useRef(0);
    const stack = variant === "stack";
    const stackRef = useRef(stack);
    stackRef.current = stack;
    // Stack mode: per-toast timers that pause while the stack is hovered.
    const timers = useRef(new Map());   // id -> { handle, remaining, started }
    const hovering = useRef(false);
    const [expanded, setExpanded] = useState(false);
    const [heights, setHeights] = useState({});

    const remove = (id) => {
        const tm = timers.current.get(id);
        if (tm) clearTimeout(tm.handle);
        timers.current.delete(id);
        if (!stackRef.current) { setToasts(t => t.filter(x => x.id !== id)); return; }
        setToasts(t => t.map(x => x.id === id ? { ...x, leaving: true } : x));
        setTimeout(() => {
            setToasts(t => t.filter(x => x.id !== id));
            setHeights(h => { const n = { ...h }; delete n[id]; return n; });
        }, EXIT_MS);
    };
    const arm = (id, ms) => {
        timers.current.set(id, { handle: setTimeout(() => remove(id), ms), remaining: ms, started: Date.now() });
    };
    const show = (msg, type = "info", duration = 3000) => {
        const id = ++nextId.current;
        setToasts(t => [...t, { id, msg, type }]);
        if (duration > 0) {
            if (hovering.current && stackRef.current) timers.current.set(id, { handle: null, remaining: duration, started: 0 });
            else arm(id, duration);
        }
    };
    useEffect(() => () => { timers.current.forEach(tm => clearTimeout(tm.handle)); }, []);
    // The stack can empty while the mouse is still over it (no mouseleave then),
    // or the theme can switch away from it mid-hover: reset so timers run.
    useEffect(() => {
        if (!stack || toasts.length === 0) {
            hovering.current = false; setExpanded(false);
            if (!stack) [...timers.current.entries()].forEach(([id, tm]) => { if (!tm.handle) arm(id, Math.max(800, tm.remaining)); });
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [stack, toasts.length]);

    const pause = () => {
        hovering.current = true; setExpanded(true);
        timers.current.forEach((tm) => {
            if (!tm.handle) return;
            clearTimeout(tm.handle);
            tm.remaining = Math.max(0, tm.remaining - (Date.now() - tm.started));
            tm.handle = null;
        });
    };
    const resume = () => {
        hovering.current = false; setExpanded(false);
        [...timers.current.entries()].forEach(([id, tm]) => { if (!tm.handle) arm(id, Math.max(800, tm.remaining)); });
    };
    const onHeight = (id, hgt) => setHeights(h => (Math.abs((h[id] || 0) - hgt) < 0.5 ? h : { ...h, [id]: hgt }));

    const colors = {
        success: { bg: theme.badgeSuccess.bg, border: theme.badgeSuccess.border, color: theme.badgeSuccess.color, icon: "check" },
        danger: { bg: theme.badgeDanger.bg, border: theme.badgeDanger.border, color: theme.badgeDanger.color, icon: "check" },
        warn: { bg: theme.badgeWarn.bg, border: theme.badgeWarn.border, color: theme.badgeWarn.color, icon: "check" },
        info: { bg: theme.badgeInfo.bg, border: theme.badgeInfo.border, color: theme.badgeInfo.color, icon: "msg" },
    };
    // ~45 call sites pass "error"; it had no entry and fell back to the
    // informational style, so failures looked like neutral notices.
    colors.error = colors.danger;

    if (stack) {
        // Newest first. Leaving toasts keep their slot so the rest don't jump early.
        const ordered = [...toasts].reverse();
        const live = ordered.filter(x => !x.leaving);
        const frontHeight = live.length ? heights[live[0].id] : 0;
        let acc = 0;
        const items = ordered.map((t, i) => {
            const offset = acc;
            acc += (heights[t.id] || 0) + GAP;
            return { t, index: live.indexOf(t) === -1 ? i : live.indexOf(t), offset };
        });
        const fanHeight = Math.max(0, acc - GAP);
        return (
            <ToastCtx.Provider value={{ show }}>
                {children}
                <ol data-toast-stack="" aria-label="Notifications" onMouseEnter={pause} onMouseLeave={resume} style={{
                    position: "fixed", bottom: 24, right: 24, zIndex: 9999, width: 356, margin: 0, padding: 0,
                    height: toasts.length ? (expanded ? fanHeight : (frontHeight || 0) + PEEK * Math.max(0, Math.min(live.length - 1, VISIBLE - 1))) : 0,
                    pointerEvents: toasts.length ? "auto" : "none",
                }}>
                    {items.map(({ t, index, offset }) => (
                        <StackToast key={t.id} t={t} index={index} expanded={expanded} offset={offset}
                            frontHeight={frontHeight} onHeight={onHeight} c={colors[t.type] || colors.info} />
                    ))}
                </ol>
            </ToastCtx.Provider>
        );
    }

    return (
        <ToastCtx.Provider value={{ show }}>
            {children}
            <div style={{ position: "fixed", bottom: 24, right: 24, zIndex: 9999, pointerEvents: "none" }}>
                {toasts.filter(t => !t.leaving).map(t => {
                    const c = colors[t.type] || colors.info;
                    return (
                        <div key={t.id} className="aSlideR" style={{
                            background: c.bg, border: `1.5px solid ${c.border}`, borderRadius: 14,
                            padding: "14px 18px", marginBottom: 12, pointerEvents: "auto",
                            display: "flex", gap: 12, alignItems: "center", minWidth: 280,
                            boxShadow: `0 8px 24px rgba(0,0,0,0.15)`, animation: "slideR 0.4s ease"
                        }}>
                            <Ic n={c.icon} s={18} c={c.color} />
                            <span style={{ fontSize: 14, color: c.color, fontWeight: 600 }}>{t.msg}</span>
                        </div>
                    );
                })}
            </div>
        </ToastCtx.Provider>
    );
};
