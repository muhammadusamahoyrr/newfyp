"use client";
/* Share a document through a link (Module 6, 2026-12-05).
 *
 * The link opens a read-only PDF of the version shared, without signing in,
 * for 7 days or until it is revoked. It is shown ONCE, when made (the server
 * keeps only a hash of it), so the dialog offers Copy right away. */
import { useEffect, useState } from "react";
import { useT } from "../theme.js";
import { createShareLink, listShareLinks, revokeShareLink } from "@/lib/api.js";
import { formatPkt } from "@/lib/bookingTime.js";
import { Btn, Card, ModalPortal, BACKDROP } from "./ui.jsx";

export function shareUrl(token, origin = typeof window !== "undefined" ? window.location.origin : "") {
    return `${origin}/api/v1/share/${encodeURIComponent(token)}`;
}

// `revision` (2026-12-10): from the editor, the version ON SCREEN is shared
// and the link is copied as soon as it is made.
export default function ShareLinkDialog({ row, onClose, revision = null }) {
    const t = useT();
    const [links, setLinks] = useState({ state: "loading", items: [] });
    const [made, setMade] = useState(null);       // { url, expires_at }
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(null);
    const [copied, setCopied] = useState(false);

    const load = () => Promise.resolve(listShareLinks(row.id)).then(r => {
        if (r?.error || !Array.isArray(r?.data?.items)) setLinks(l => ({ ...l, state: "error" }));
        else setLinks({ state: "ready", items: r.data.items });
    }).catch(() => setLinks(l => ({ ...l, state: "error" })));
    useEffect(() => { load(); }, [row.id]);

    const make = async () => {
        setBusy(true); setProblem(null); setCopied(false);
        const r = revision?.revision_id ? await createShareLink(row.id, revision.revision_id) : await createShareLink(row.id);
        setBusy(false);
        if (r?.error || !r?.data?.token) { setProblem(r?.error?.message || "Could not make a link."); return; }
        const url = shareUrl(r.data.token);
        setMade({ url, expires_at: r.data.expires_at });
        if (revision) {
            try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); }
        }
        load();
    };
    const copy = async () => {
        try { await navigator.clipboard.writeText(made.url); setCopied(true); } catch { setCopied(false); }
    };
    const revoke = async (id) => {
        const r = await revokeShareLink(row.id, id);
        if (r?.error) {
            // Said (2026-12-09): a failed "Turn off" left the client believing
            // the link was off while it still worked.
            setProblem(r.error.message || "The link could not be turned off. Try again.");
            return;
        }
        setProblem(null);
        if (made && links.items[0]?.id === id) setMade(null);
        load();
    };
    const when = (iso) => formatPkt(iso, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

    return (
        <ModalPortal>
            <div data-docs-font style={BACKDROP} onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose?.(); }}>
                <Card role="dialog" aria-modal="true" aria-labelledby="sl-title" data-share-dialog
                    style={{ width: "min(560px, calc(100vw - 32px))", margin: "12vh auto 0", padding: 24, boxSizing: "border-box" }}>
                    <h2 id="sl-title" style={{ margin: 0, fontSize: 19, color: t.text }}>Share “{row.title || "Untitled document"}”</h2>
                    <p style={{ margin: "8px 0 0", fontSize: 13.5, color: t.textMuted, lineHeight: 1.5 }}>
                        A read-only PDF of {revision ? `version ${revision.version}` : "this version"}, without signing in, for 7 days.
                        Send the link yourself, by WhatsApp or email.</p>
                    <div data-share-warning role="note" style={{ marginTop: 10, padding: "9px 12px", borderRadius: 10, fontSize: 13, lineHeight: 1.5, color: t.text,
                        background: `color-mix(in srgb, ${t.warn || "#f2b33d"} 14%, transparent)`, border: `1px solid color-mix(in srgb, ${t.warn || "#f2b33d"} 45%, transparent)` }}>
                        Anyone who has the link can see this document. You can turn the link off after sharing.</div>
                    {made ? (
                        <div data-share-made style={{ marginTop: 16 }}>
                            <div style={{ display: "flex", gap: 8 }}>
                                <input readOnly value={made.url} aria-label="Share link" data-share-url onFocus={e => e.target.select()}
                                    style={{ flex: 1, minWidth: 0, padding: "10px 12px", borderRadius: 10, border: `1px solid ${t.border}`, background: t.inputBg || "transparent", color: t.text, font: "inherit", fontSize: 13 }} />
                                <Btn kind="primary" onClick={copy} data-share-copy>{copied ? "Copied" : "Copy"}</Btn>
                            </div>
                            <div style={{ fontSize: 12.5, color: t.textMuted, marginTop: 6 }}>{copied ? "Copied to your clipboard. " : ""}Works until {when(made.expires_at)}. This is the only time the link is shown.</div>
                        </div>
                    ) : (
                        <div style={{ marginTop: 16 }}>
                            <Btn kind="primary" onClick={make} disabled={busy} data-share-make>{busy ? "Making a link…" : revision ? "Make and copy link" : "Make a link"}</Btn>
                        </div>
                    )}
                    {problem && <p role="alert" data-share-error style={{ color: t.danger, fontSize: 13.5, marginTop: 10 }}>{problem}</p>}
                    <div style={{ marginTop: 18 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: t.textMuted }}>Active links</div>
                        {links.state === "error" && <p role="alert" style={{ fontSize: 13, color: t.textMuted }}>Could not load the links.</p>}
                        {links.state === "ready" && links.items.length === 0 && <p style={{ fontSize: 13, color: t.textMuted, margin: "6px 0 0" }}>None.</p>}
                        {links.items.map(l => (
                            <div key={l.id} data-share-link={l.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: `1px solid ${t.border}`, fontSize: 13, color: t.text }}>
                                <span style={{ flex: 1 }}>Version {l.version || "—"} · made {when(l.created_at)} · until {when(l.expires_at)} · opened {l.views}×</span>
                                <Btn kind="danger" onClick={() => revoke(l.id)} data-share-revoke={l.id}
                                    style={{ minHeight: 32, background: `color-mix(in srgb, ${t.danger} 14%, transparent)` }}>Turn off</Btn>
                            </div>
                        ))}
                    </div>
                    <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
                        <Btn kind="primary" onClick={onClose} disabled={busy} style={{ background: "color-mix(in srgb, currentColor 10%, transparent)", color: t.text }}>Done</Btn>
                    </div>
                </Card>
            </div>
        </ModalPortal>
    );
}
