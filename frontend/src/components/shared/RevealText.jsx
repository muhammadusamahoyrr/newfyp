'use client';
/* Types out an answer that has ALREADY been checked (2026-11-22).
 *
 * Chat and research answers are not streamed from the model on purpose: they
 * pass the statement check (generation -> hallucination -> finalizer) first,
 * and that check can add cautions or withdraw a citation. Streaming the raw
 * model text would show a client words that are later corrected. This only
 * reveals the final, checked text quickly, so the screen feels like a live
 * reply without ever showing anything unchecked.
 *
 *   - At most MAX_MS however long the answer is; short ones are quicker.
 *   - Word by word, and an unclosed `**` is closed while typing, so bold text
 *     renders as bold instead of flashing asterisks.
 *   - A click on the text, or "reduce motion" in the OS, shows it all at once.
 *   - `onDone` fires once, when the whole text is shown (also after a skip).
 */
import React, { useEffect, useRef, useState } from "react";

const MAX_MS = 2000;         // never make anyone wait longer than this
const MS_PER_WORD = 36;      // about 28 words a second; long answers hit MAX_MS
// `soft`: the last ~1.6 lines are faded, so text appears to ease in line by line.
// --aai-k goes 1 -> 0 when typing ends (an animated @property in the client
// CSS), so the fade lets go smoothly; where it is not defined it stays 1.
const SOFT_MASK = "linear-gradient(to bottom, #000 calc(100% - 2.6em * var(--aai-k, 1)), rgba(0,0,0,calc(1 - .65 * var(--aai-k, 1))) calc(100% - 1em * var(--aai-k, 1)), rgba(0,0,0,calc(1 - .92 * var(--aai-k, 1))))";
const SETTLE_MS = 700;

/* True when the text should simply appear: the OS asks for reduced motion, or
   there is no animation frame to type with (server render, tests, very old
   browsers). Never a reason to hide or delay the answer. */
function reducedMotion() {
    try {
        if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return true;
        return !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    } catch { return true; }
}

/* Word boundaries of `text`: the index just after each word (and its spaces). */
function wordEnds(text) {
    const ends = [];
    const re = /\S+\s*/g;
    let m;
    while ((m = re.exec(text))) ends.push(m.index + m[0].length);
    if (!ends.length || ends[ends.length - 1] !== text.length) ends.push(text.length);
    return ends;
}

/* A prefix that renders cleanly: an odd number of `**` gets its closer. */
function tidy(prefix) {
    const pairs = (prefix.match(/\*\*/g) || []).length;
    return pairs % 2 ? `${prefix.replace(/\s+$/, "")}**` : prefix;
}

export default function RevealText({ text = "", animate = false, onDone, onProgress, render,
                                     msPerWord = MS_PER_WORD, maxMs = MAX_MS, soft = false }) {
    const full = String(text);
    const [shown, setShown] = useState(animate && !reducedMotion() ? 0 : full.length);
    const doneRef = useRef(false);
    const skipRef = useRef(false);

    useEffect(() => {
        doneRef.current = false;
        skipRef.current = false;
        if (!animate || reducedMotion() || !full) {
            setShown(full.length);
            return undefined;
        }
        const ends = wordEnds(full);
        const total = Math.min(maxMs, ends.length * msPerWord);
        const started = performance.now();
        let raf = 0;
        const step = (now) => {
            if (skipRef.current) { setShown(full.length); return; }
            // Clamped at 0: the first frame's time can be slightly before `started`,
            // which made idx -1 and showed the WHOLE answer for one frame.
            const k = Math.min(1, Math.max(0, (now - started) / Math.max(total, 1)));
            const idx = Math.min(ends.length - 1, Math.floor(k * ends.length));
            setShown(k >= 1 ? full.length : ends[idx]);
            onProgress?.();
            if (k < 1) raf = window.requestAnimationFrame(step);
        };
        raf = window.requestAnimationFrame(step);
        return () => window.cancelAnimationFrame?.(raf);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [full, animate, msPerWord, maxMs]);

    const complete = shown >= full.length;
    useEffect(() => {
        if (complete && !doneRef.current) {
            doneRef.current = true;
            onDone?.();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [complete]);

    // soft: after the last word, keep the mask for SETTLE_MS while it fades out.
    const [settling, setSettling] = useState(false);
    const wasTyping = useRef(false);
    if (!complete) wasTyping.current = true;
    useEffect(() => {
        if (!(soft && complete && wasTyping.current)) return undefined;
        wasTyping.current = false;
        setSettling(true);
        const h = setTimeout(() => setSettling(false), SETTLE_MS);
        return () => clearTimeout(h);
    }, [soft, complete]);

    const visible = complete ? full : tidy(full.slice(0, shown));
    const body = render ? render(visible) : visible;
    if (complete && settling) {
        return <span data-reveal-settle="" style={{ display: "block", WebkitMaskImage: SOFT_MASK, maskImage: SOFT_MASK }}>{body}</span>;
    }
    if (complete) return <>{body}</>;
    return (
        <span data-revealing-text title="Click to show the whole answer"
              onClick={() => { skipRef.current = true; setShown(full.length); }}
              style={{ cursor: "pointer", display: "block",
                  // soft: the line being typed fades in instead of words popping on.
                  ...(soft ? { WebkitMaskImage: SOFT_MASK, maskImage: SOFT_MASK } : {}) }}>
            {body}
            {!soft && <span aria-hidden="true" style={{ display: "inline-block", width: 2, height: "1em", marginLeft: 2,
                verticalAlign: "text-bottom", background: "currentColor", opacity: 0.6,
                animation: "aiBlink 1s step-end infinite" }} />}
        </span>
    );
}
