'use client';
/* A stat number that never lies while loading and moves when it changes.
 *
 *   - loading: shows a quiet "–" placeholder instead of a misleading 0
 *     (Appointments used to show TOTAL 0 for ~0.3s, then jump to 14).
 *   - value changes: in the refined Dark theme it counts from the old number
 *     to the new one (~0.6s, eases out); elsewhere, or with "reduce motion",
 *     it simply shows the new number.
 *   - non-numbers (e.g. "10+") are shown as they are; a numeric prefix counts.
 */
import React, { useEffect, useRef, useState } from "react";

const DURATION = 650;

function motionOn() {
    if (typeof window === "undefined" || typeof document === "undefined") return false;
    if (typeof window.requestAnimationFrame !== "function") return false;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
    return !!document.querySelector('[data-client-theme][data-refined]:not([data-mode="light"])');
}

function split(v) {
    const m = String(v ?? "").match(/^(\d+)(.*)$/);
    return m ? { num: Number(m[1]), rest: m[2] } : null;
}

export default function CountUp({ value, loading = false, placeholder = "–" }) {
    const target = split(value);
    // With motion on, the first number starts from 0 (it counts up on arrival);
    // starting at the final value would flash it, then drop to 0.
    const [shown, setShown] = useState(() => (target ? (motionOn() && !loading ? 0 : target.num) : null));
    const from = useRef(null);      // last number actually on screen
    const raf = useRef(0);

    useEffect(() => {
        if (loading || !target) return undefined;
        const start = from.current;
        from.current = target.num;
        // First real value after loading, or a change: count, if motion is on.
        if (!motionOn() || start === target.num) { setShown(target.num); return undefined; }
        const a = start ?? 0;
        const b = target.num;
        if (Math.abs(b - a) < 1) { setShown(b); return undefined; }
        const t0 = performance.now();
        const step = (now) => {
            // rAF time can be a little EARLIER than t0 (it is the frame's start), which
            // gave a negative k and showed "-1" for a frame.
            const k = Math.min(1, Math.max(0, (now - t0) / DURATION));
            const e = 1 - Math.pow(1 - k, 3);           // ease-out
            setShown(Math.round(a + (b - a) * e));
            if (k < 1) raf.current = requestAnimationFrame(step);
        };
        raf.current = requestAnimationFrame(step);
        return () => cancelAnimationFrame(raf.current);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, target?.num]);

    if (loading) return <span data-count-loading="" aria-label="Loading" style={{ opacity: 0.45 }}>{placeholder}</span>;
    if (!target) return <>{value}</>;
    return <span data-count-up="" style={{ fontVariantNumeric: "tabular-nums" }}>{shown ?? 0}{target.rest}</span>;
}
