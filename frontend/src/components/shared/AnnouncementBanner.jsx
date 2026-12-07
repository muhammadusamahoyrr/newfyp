"use client";
/* The admin's announcement (Module 9, 2026-12-05): a strip at the top of the
 * client and lawyer apps while the admin has one published. Read on load and
 * every five minutes. Closing it hides THIS text for the browser session; a
 * new announcement shows again. Text only: it is never parsed as markup. */
import { useEffect, useState } from "react";
import { getPublicSettings } from "@/lib/api.js";

const KEY = "aai-announcement-dismissed";

export default function AnnouncementBanner() {
    const [text, setText] = useState("");
    const [hidden, setHidden] = useState(null);
    useEffect(() => {
        let live = true;
        try { setHidden(sessionStorage.getItem(KEY)); } catch { /* storage blocked */ }
        const read = () => Promise.resolve(getPublicSettings()).then(r => {
            if (live && r?.data && typeof r.data.announcement === "string") setText(r.data.announcement.trim());
        }).catch(() => {});
        read();
        const id = setInterval(read, 5 * 60 * 1000);
        return () => { live = false; clearInterval(id); };
    }, []);
    if (!text || hidden === text) return null;
    const close = () => { setHidden(text); try { sessionStorage.setItem(KEY, text); } catch { /* storage blocked */ } };
    return (
        <div role="status" data-announcement-banner style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 16px",
            background: "#F2C35E", color: "#2A2108", fontSize: 13.5, fontWeight: 600, flex: "none" }}>
            <span aria-hidden="true">📢</span>
            <span style={{ flex: 1, minWidth: 0 }}>{text}</span>
            <button type="button" onClick={close} aria-label="Hide this announcement" data-announcement-close
                style={{ border: 0, borderRadius: 8, padding: "4px 10px", background: "rgba(42,33,8,.14)", color: "inherit", font: "inherit", fontSize: 12.5, cursor: "pointer" }}>Hide</button>
        </div>
    );
}
