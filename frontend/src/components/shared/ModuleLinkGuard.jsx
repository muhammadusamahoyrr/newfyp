"use client";
/* Every way INTO a module the admin turned off looks and acts like the
 * sidebar's disabled item (2026-12-08): faded, the not-allowed cursor, the
 * same "Turned off by the admin" tooltip, and a click that does nothing.
 *
 * The sidebar already did this; dashboard cards, "Find a lawyer" links, the
 * Ctrl K palette and the like still opened the module, which then showed its
 * "turned off" page. No new UI: this only applies the sidebar's look.
 *
 * Which elements:
 *   - any element with data-module-link="<module key>";
 *   - any <a href> whose path is a module's own page (`paths`), so links need
 *     no tagging. Exact path, or the path followed by ? or # -- never a
 *     sub-path, which can be a different page (/lawyer/documents/analyzer).
 *
 * Nothing changes while the module list is unread (null): the sidebar's rule. */
import { useEffect, useMemo } from "react";
import { OFF_TIP } from "@/components/shared/useMyModules.js";

const linkMatchers = (path) => [`a[href="${path}"]`, `a[href^="${path}?"]`, `a[href^="${path}#"]`];

export function moduleOfElement(el, paths) {
    const tagged = el.closest?.("[data-module-link]");
    if (tagged) return { el: tagged, key: tagged.getAttribute("data-module-link") };
    const a = el.closest?.("a[href]");
    if (!a) return null;
    const href = (a.getAttribute("href") || "").split(/[?#]/)[0].replace(/\/+$/, "") || "/";
    for (const [key, list] of Object.entries(paths || {})) {
        if (list.includes(href)) return { el: a, key };
    }
    return null;
}

export default function ModuleLinkGuard({ mods, paths }) {
    const off = useMemo(() => (mods ? Object.keys(mods).filter(k => mods[k] === false) : []), [mods]);
    const offKey = off.join(" ");

    useEffect(() => {
        if (!off.length) return undefined;
        const offSet = new Set(off);
        const hit = (e) => {
            const m = moduleOfElement(e.target, paths);
            return m && offSet.has(m.key) ? m.el : null;
        };
        const block = (e) => {
            if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
            if (!hit(e)) return;
            e.preventDefault();
            e.stopPropagation();
        };
        const tip = (e) => {
            const el = hit(e);
            if (!el) return;
            if (!el.hasAttribute("data-module-title")) el.setAttribute("data-module-title", el.getAttribute("title") || "");
            el.setAttribute("title", OFF_TIP);
            el.setAttribute("aria-disabled", "true");
        };
        document.addEventListener("click", block, true);
        document.addEventListener("keydown", block, true);
        document.addEventListener("mouseover", tip, true);
        document.addEventListener("focusin", tip, true);
        return () => {
            document.removeEventListener("click", block, true);
            document.removeEventListener("keydown", block, true);
            document.removeEventListener("mouseover", tip, true);
            document.removeEventListener("focusin", tip, true);
            // A module switched back on: give the elements their own title back.
            document.querySelectorAll("[data-module-title]").forEach(el => {
                const t = el.getAttribute("data-module-title");
                if (t) el.setAttribute("title", t); else el.removeAttribute("title");
                el.removeAttribute("data-module-title");
                el.removeAttribute("aria-disabled");
            });
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [offKey, paths]);

    if (!off.length) return null;
    const sel = off.flatMap(k => [`[data-module-link="${k}"]`, ...((paths || {})[k] || []).flatMap(linkMatchers)]);
    const inner = sel.map(s => `${s} *`);
    // The sidebar's own disabled look (.cs-item.off / .ln-item.off).
    const css = `${sel.join(",")}{opacity:.45!important;cursor:not-allowed!important}`
        + `${inner.join(",")}{cursor:not-allowed!important}`;
    return <style data-module-link-guard>{css}</style>;
}
