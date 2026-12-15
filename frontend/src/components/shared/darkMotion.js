'use client';
/* Dark-mode motion for the lawyer and admin apps (2026-12-13).
 *
 * The client app's Dark motion, as neutral hooks the lawyer and admin shells
 * opt into when their Dark theme is on. Behaviour only: no colours, no layout.
 * The client keeps its own copy (client/Dashboard.jsx PageIn), so a change here
 * never moves a client screen, and the other way round.
 *
 *   useLateMotion  content that lands after the page opens (or after a click)
 *                  fades up, and a card whose data lands glides to its new
 *                  height instead of jumping.
 *   usePressBounce a short springy press on every button.
 *   useNavSlider   one sidebar highlight that slides to the active item.
 *   motionCss      row stagger and popup pop, scoped to one app.
 *
 * Every hook does nothing when reduced motion is asked for. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";

const LATE_WINDOW_MS = 8000;
const CLICK_WINDOW_MS = 2500;
const SKIP_LATE = ".aai-skel, [role='status'], [role='dialog'], [role='menu'], [role='listbox'], [role='alert'], [data-msg-role], [data-typing], [data-bubble], [data-chat-history], [contenteditable], textarea, input, select, [data-toast-stack]";
const reduced = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const wasRealContent = (n) => n.nodeType === 1 && !n.matches?.(".aai-skel, [role='status']")
    && !n.querySelector?.(".aai-skel") && (n.textContent || "").trim().length > 40;

/* `ref` is the page area (it may stay mounted across pages: pass the page as
   `resetKey` so the "just opened" window starts again on each page). */
export function useLateMotion(ref, { enabled = false, cardSel = "section, aside", resetKey } = {}) {
    useEffect(() => {
        const root = ref.current;
        if (!enabled || !root || typeof MutationObserver === "undefined" || reduced()) return undefined;
        const born = performance.now();
        let touched = -Infinity;
        const onAct = (e) => { if (e.type === "pointerdown" || e.key === "Enter") touched = performance.now(); };
        root.addEventListener("pointerdown", onAct, true);
        root.addEventListener("keydown", onAct, true);
        const isLive = (now) => (now - born > 120 && now - born < LATE_WINDOW_MS) || now - touched < CLICK_WINDOW_MS;
        let animated = [];
        const skip = (el) => el.matches?.(SKIP_LATE) || !!el.closest?.(SKIP_LATE);
        const inPage = (el) => !!el && el !== root && root.contains(el);
        let ro = null;
        const mo = new MutationObserver((records) => {
            const now = performance.now();
            if (!isLive(now)) return;
            animated = animated.filter(a => now - a.at < 600);
            const busy = (el) => animated.some(a => a.el.contains(el));
            let n = 0;
            const addedNow = records.flatMap(r => [...r.addedNodes]).filter(x => x.nodeType === 1);
            const isNew = (el) => addedNow.some(x => x === el || x.contains(el));
            const skelGone = new Set(records.filter(r => [...r.removedNodes].some(x => x.nodeType === 1
                && (x.matches?.(".aai-skel") || x.querySelector?.(".aai-skel")))).map(r => r.target));
            for (const r of records) {
                let added = false;
                const rebuilt = [...r.removedNodes].some(wasRealContent);
                const tookPlaceholder = skelGone.has(r.target);
                for (const node of r.addedNodes) {
                    // A whole new page (the root's own child) has the page rise instead.
                    if (node.nodeType !== 1 || !node.animate || node.parentElement === root || skip(node)) continue;
                    added = true;
                    const h = node.getBoundingClientRect().height;
                    if (h < 24) continue;
                    const big = h > window.innerHeight * 0.5;
                    const sib = node.nextElementSibling;
                    const card = node.parentElement?.closest?.(cardSel);
                    const inCard = !!ro && inPage(card);
                    const pushes = !big && !inCard && !tookPlaceholder && sib && !isNew(sib) && !sib.matches?.(".aai-skel, [role='status']") && (sib.textContent || "").trim().length > 20
                        && !animated.some(x => x.at === now && x.el.contains(node))
                        && !["absolute", "fixed"].includes(getComputedStyle(node).position);
                    if (!pushes && busy(node)) continue;
                    if (rebuilt && big) continue;
                    animated.push({ el: node, at: now });
                    if (pushes) {
                        const cs = getComputedStyle(node);
                        const prevOverflow = node.style.overflow;
                        node.style.overflow = "hidden";
                        const a = node.animate([
                            { height: "0px", marginTop: "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: 0 },
                            { height: `${h}px`, marginTop: cs.marginTop, marginBottom: cs.marginBottom, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, opacity: 1 },
                        ], { duration: 420, easing: "cubic-bezier(.22,1,.36,1)" });
                        a.onfinish = a.oncancel = () => { node.style.overflow = prevOverflow; };
                        n += 1;
                        continue;
                    }
                    node.animate(big
                        ? [{ opacity: 0 }, { opacity: 1 }]
                        : [{ opacity: 0, translate: "0 10px" }, { opacity: 1, translate: "none" }],
                        { duration: big ? 260 : 380, delay: big ? 0 : Math.min(n, 6) * 50, easing: big ? "ease-out" : "cubic-bezier(.22,1,.36,1)", fill: "backwards" });
                    n += 1;
                }
                const tgt = r.target;
                if (!added && r.removedNodes.length && now - touched < CLICK_WINDOW_MS && tgt.nodeType === 1
                    && tgt !== root && tgt.animate && !skip(tgt) && !busy(tgt) && tgt.getBoundingClientRect().height >= 24) {
                    animated.push({ el: tgt, at: now });
                    tgt.animate([{ opacity: .55, translate: "0 6px" }, { opacity: 1, translate: "none" }],
                        { duration: 340, easing: "cubic-bezier(.22,1,.36,1)" });
                }
            }
        });
        mo.observe(root, { childList: true, subtree: true });
        // A card that grows or shrinks when its data lands glides from the old
        // height to the new one. ResizeObserver runs after layout and before
        // paint, so the jump is never drawn.
        const last = new WeakMap();
        const gliding = new WeakSet();
        const editing = (el) => { const a = document.activeElement; return !!a && el.contains(a) && a.matches?.("textarea, input, [contenteditable]"); };
        ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
            const now = performance.now();
            const live = isLive(now);
            const changed = [];
            for (const en of entries) {
                const el = en.target;
                if (!el.isConnected) { ro.unobserve(el); continue; }
                const h = el.getBoundingClientRect().height;
                const old = last.get(el);
                if (gliding.has(el)) continue;
                last.set(el, h);
                if (old === undefined || !live || Math.abs(h - old) < 12) continue;
                if (skip(el) || el.querySelector?.("[data-msg-role], [data-chat-history]") || editing(el)) continue;
                if (el.getAnimations?.({ subtree: true }).some(a => a.playState === "running" && a.effect?.getKeyframes?.().some(k => "height" in k))) continue;
                changed.push({ el, old, h });
            }
            for (const c of changed) {
                if (changed.some(o => o !== c && c.el.contains(o.el))) continue;
                const { el, old, h } = c;
                gliding.add(el);
                const prevOverflow = el.style.overflow;
                el.style.overflow = "hidden";
                const a = el.animate([{ height: `${old}px` }, { height: `${h}px` }], { duration: 440, easing: "cubic-bezier(.45,0,.25,1)" });
                a.onfinish = a.oncancel = () => { el.style.overflow = prevOverflow; gliding.delete(el); last.set(el, el.getBoundingClientRect().height); };
            }
        });
        const watch = () => { if (ro) root.querySelectorAll(cardSel).forEach(s => { if (!last.has(s)) { last.set(s, undefined); ro.observe(s); } }); };
        watch();
        const mo2 = new MutationObserver(watch);
        mo2.observe(root, { childList: true, subtree: true });
        return () => { mo.disconnect(); mo2.disconnect(); ro?.disconnect(); root.removeEventListener("pointerdown", onAct, true); root.removeEventListener("keydown", onAct, true); };
    }, [ref, enabled, cardSel, resetKey]);
}

/* The page rises in when it changes (not on the first render: the shell has
   its own entry animation then). Runs before paint, so the new page is never
   drawn in place first. `getTarget` returns the element(s) to move. */
export function usePageRise(getTarget, { enabled = false, key } = {}) {
    // The key it last ran for: a first render (or React's dev double-run of
    // effects) has the same key, so it never rises twice.
    const prev = useRef(key);
    useLayoutEffect(() => {
        if (prev.current === key) return;
        prev.current = key;
        if (!enabled || reduced()) return;
        const els = [].concat(getTarget() || []).filter(el => el?.animate);
        els.forEach(el => el.animate([{ opacity: 0, translate: "0 14px" }, { opacity: 1, translate: "none" }],
            { duration: 550, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
}

/* A short springy press on every button inside `scopeSel`: the scale dips and
   springs back. Uses the `scale` property, so a button's own transform is never
   overwritten. */
export function usePressBounce(enabled, scopeSel) {
    useEffect(() => {
        if (!enabled || typeof document === "undefined" || reduced()) return undefined;
        const onDown = (e) => {
            const b = e.target.closest?.('button, [role="button"]');
            if (!b || b.disabled || b.getAttribute("aria-disabled") === "true" || !b.animate) return;
            if (!b.closest(scopeSel)) return;
            b.animate([{ scale: "1", easing: "cubic-bezier(.4,0,.6,1)" },
                       { scale: ".955", offset: .3, easing: "cubic-bezier(.3,1.35,.55,1)" },
                       { scale: "1" }],
                { duration: 420 });
        };
        document.addEventListener("pointerdown", onDown, true);
        return () => document.removeEventListener("pointerdown", onDown, true);
    }, [enabled, scopeSel]);
}

/* One highlight that slides to the active sidebar item. Returns the slider's
   box inside `navRef` (scroll-relative) or null. Measured after every render;
   only a change is stored. `ready` is false on the first placement, so the
   highlight appears in place instead of flying in from the top. */
export function useNavSlider(navRef, { enabled = false, activeSel } = {}) {
    const [box, setBox] = useState(null);
    const measure = () => {
        const nav = navRef.current;
        const el = enabled ? nav?.querySelector(activeSel) : null;
        if (!el || !nav) return null;
        const nr = nav.getBoundingClientRect(), r = el.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        return { top: r.top - nr.top + nav.scrollTop, left: r.left - nr.left + nav.scrollLeft, width: r.width, height: r.height };
    };
    const differs = (a, b) => ["top", "left", "width", "height"].some(k => Math.abs(a[k] - b[k]) > 0.5);
    useLayoutEffect(() => {
        const next = measure();
        if (!next) { if (box) setBox(null); return; }
        if (!box || differs(box, next)) setBox({ ...next, ready: !!box });
    });
    // While the sidebar folds (a width transition) the item changes size every
    // frame: follow it exactly, without the slide, so the highlight never lags.
    useEffect(() => {
        const nav = navRef.current;
        if (!enabled || !nav || typeof ResizeObserver === "undefined") return undefined;
        const ro = new ResizeObserver(() => {
            const next = measure();
            setBox(b => (!next ? null : !b || differs(b, next) ? { ...next, ready: false } : b));
        });
        ro.observe(nav);
        return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [navRef, enabled, activeSel]);
    return enabled ? box : null;
}

/* Row stagger, popup pop and the sliding highlight, scoped to one app's Dark
   theme (`scope` is a selector that only matches while Dark is on). `main` is
   the page area inside it. */
export function motionCss(scope, main) {
    const rows = `${scope} ${main} tbody tr`;
    const steps = [2, 3, 4, 5, 6, 7, 8].map(i => `${rows}:nth-child(${i}){animation-delay:${(i - 1) * 60}ms}`).join("\n");
    return `
${rows}{animation:dmRowIn .3s ease-out backwards}
${steps}
${rows}:nth-child(n+9){animation-delay:420ms}
@keyframes dmRowIn{from{opacity:0;translate:0 6px}to{opacity:1;translate:none}}
${scope} :is([role="dialog"],[role="menu"],[role="listbox"]):not([data-toast-stack] *){animation:dmPop .3s cubic-bezier(.22,1,.36,1) backwards}
@keyframes dmPop{from{opacity:0;translate:0 6px}to{opacity:1;translate:none}}
${scope} [data-motion-panel]{animation:dmPanel .32s cubic-bezier(.22,1,.36,1) backwards!important;transform-origin:left bottom}
@keyframes dmPanel{from{opacity:0;translate:0 8px;scale:.97}to{opacity:1;translate:none;scale:1}}
${scope} [data-nav-slider]{position:absolute;top:0;left:0;pointer-events:none;z-index:0;transition:transform .42s cubic-bezier(.22,1,.36,1),width .3s cubic-bezier(.22,1,.36,1),height .3s cubic-bezier(.22,1,.36,1)}
${scope} [data-nav-slider][data-ready="false"]{transition:none}
@media (prefers-reduced-motion:reduce){${rows},${scope} :is([role="dialog"],[role="menu"],[role="listbox"],[data-motion-panel]){animation:none!important}${scope} [data-nav-slider]{transition:none}}
`;
}
