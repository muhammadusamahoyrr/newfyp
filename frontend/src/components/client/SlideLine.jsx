'use client';
/* A tab underline that SLIDES to the selected tab (refined Dark only).
 *
 * Put <SlideLine> inside a tab bar (the bar must be position:relative) and
 * give it the selector of the selected tab. It measures that tab after each
 * render and moves one line under it; the bar gets data-slide-line, which the
 * client Dark CSS uses to hide each tab's own underline. Elsewhere (Light,
 * System, reduce motion) it renders nothing and the tabs keep their own line.
 */
import React, { useLayoutEffect, useRef, useState } from "react";

function enabled() {
    if (typeof window === "undefined" || typeof document === "undefined") return false;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
    return !!document.querySelector('[data-client-theme][data-refined]:not([data-mode="light"])');
}

export default function SlideLine({ active, color = "var(--brand-solid, #0F766E)", inset = 0, height = 3 }) {
    const ref = useRef(null);
    const [box, setBox] = useState(null);       // { left, width, ready }
    useLayoutEffect(() => {
        const bar = ref.current?.parentElement;
        if (!bar) return;
        const on = enabled();
        if (on) bar.setAttribute("data-slide-line", ""); else bar.removeAttribute("data-slide-line");
        const el = on ? bar.querySelector(active) : null;
        if (!el) { if (box) setBox(null); return; }
        const next = { left: el.offsetLeft + inset, width: Math.max(0, el.offsetWidth - inset * 2) };
        if (!box || Math.abs(box.left - next.left) > 0.5 || Math.abs(box.width - next.width) > 0.5) {
            setBox({ ...next, ready: !!box });
        }
    });
    return (
        <span ref={ref} aria-hidden="true" data-slide-line-bar="" style={box ? {
            position: "absolute", left: 0, bottom: 0, height, width: box.width, borderRadius: "3px 3px 0 0",
            background: color, pointerEvents: "none",
            transform: `translateX(${box.left}px)`,
            transition: box.ready ? "transform .4s cubic-bezier(.22,1,.36,1), width .4s cubic-bezier(.22,1,.36,1)" : "none",
        } : { display: "none" }} />
    );
}
