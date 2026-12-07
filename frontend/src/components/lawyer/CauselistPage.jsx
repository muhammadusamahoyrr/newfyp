'use client';
// Cause List Watcher — the munshi's evening job, automated.
// Watch a court case number; the backend checks the LHC cause list on a
// schedule (and on demand) and matched listings land here + as notifications.
import { useEffect, useRef, useState } from "react";
import { useCase, useTheme } from "./theme.js";
import { DRAFTING_TOKENS_CSS, draftingMode } from "./draftingTheme.js";
import { LX_PAGE_CSS } from "./pageShell.js";
import { Icon, I } from "./icons.jsx";
import { useToast } from "@/components/lawyer/Toast.jsx";
import {
    createCauselistWatch, listCauselistWatches, deleteCauselistWatch, linkCauselistWatch,
    checkCauselist, listCauselistEntries, matchCauselistText, listCases,
} from "@/lib/api.js";

const fmtDate = (iso) => iso
    ? new Date(iso + "T00:00:00").toLocaleDateString("en-PK", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : "—";

function shareEntryOnWhatsApp(e) {
    const lines = [
        "⚖️ Cause List Alert — Attorney.AI",
        "",
        `Case: ${e.case_no}${e.title ? ` — ${e.title}` : ""}`,
        `Listed: ${fmtDate(e.hearing_date)}`,
        e.judge ? `Court: ${e.judge}` : null,
        e.court_room ? `Room: ${e.court_room}` : null,
        e.seq ? `Serial #: ${e.seq}` : null,
        e.list_type ? `List: ${e.list_type}` : null,
    ].filter(Boolean).join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(lines)}`, "_blank", "noopener,noreferrer");
}

function CauselistPage() {
    const { t } = useTheme();
    const toast = useToast();
    const { setPage, setOpenCaseId } = useCase();
    const [watches, setWatches] = useState([]);
    const [entries, setEntries] = useState([]);
    const [caseNo, setCaseNo] = useState("");
    const [titleHint, setTitleHint] = useState("");
    const [adding, setAdding] = useState(false);
    const [checking, setChecking] = useState(false);
    const [pasteText, setPasteText] = useState("");
    const [pasteHits, setPasteHits] = useState(null);
    const [matching, setMatching] = useState(false);
    const [pasteOpen, setPasteOpen] = useState(false);
    const [addOpen, setAddOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [expanded, setExpanded] = useState(() => new Set());
    const caseNoRef = useRef(null);
    // The lawyer's own cases, to link a watch to (2026-12-04): a linked watch
    // gets "Open case" on its row.
    const [cases, setCases] = useState([]);
    const [linkCase, setLinkCase] = useState("");
    const [linking, setLinking] = useState(null);     // row key whose link picker is open

    const refresh = async () => {
        const [w, e] = await Promise.all([listCauselistWatches(), listCauselistEntries()]);
        if (Array.isArray(w.data)) setWatches(w.data);
        if (Array.isArray(e.data)) setEntries(e.data);
    };
    useEffect(() => {
        refresh();
        listCases({ page_size: 50 }).then(({ data }) => {
            if (Array.isArray(data?.items)) setCases(data.items.filter(c => c?._id));
        });
    }, []);
    const caseById = (id) => cases.find(c => c._id === id) || null;
    const caseName = (c) => [c.case_number, c.title].filter(Boolean).join(" — ") || "Case";
    const openCase = (id) => {
        const c = caseById(id);
        setOpenCaseId?.(c?.case_number || id);
        setPage?.("cases");
    };
    // Picking a case fills the court number when the case has one and the box is empty.
    const pickCase = (id) => {
        setLinkCase(id);
        const c = caseById(id);
        if (c?.court_case_number && !caseNo.trim()) setCaseNo(c.court_case_number);
        if (c?.title && !titleHint.trim()) setTitleHint(c.title);
    };
    const setWatchCase = async (watchId, caseId) => {
        const { error } = await linkCauselistWatch(watchId, caseId || null);
        setLinking(null);
        if (error) { toast.show("❌ " + (error.message || "Could not link the case"), "error", 3500); return; }
        toast.show(caseId ? "✅ Linked to your case" : "Link removed", "success", 2500);
        refresh();
    };

    const addWatch = async () => {
        if (!caseNo.trim() || adding) return;
        setAdding(true);
        const { error } = await createCauselistWatch({ case_no: caseNo.trim(), title_hint: titleHint.trim(), case_id: linkCase || null });
        setAdding(false);
        if (error) { toast.show("❌ " + (error.message || "Could not add watch"), "error", 3500); return; }
        setCaseNo(""); setTitleHint(""); setLinkCase(""); setAddOpen(false);
        toast.show("✅ Watching — we'll alert you when it's listed", "success", 3000);
        refresh();
    };

    const removeWatch = async (id) => {
        const { error } = await deleteCauselistWatch(id);
        if (error) { toast.show("❌ " + (error.message || "Delete failed"), "error", 3000); return; }
        refresh();
    };

    const checkNow = async () => {
        if (checking) return;
        setChecking(true);
        const { data, error } = await checkCauselist();
        setChecking(false);
        if (error) { toast.show("❌ " + (error.message || "Check failed"), "error", 4000); return; }
        const n = data?.new_entries?.length || 0;
        const errs = data?.source_errors || 0;
        toast.show(
            n > 0 ? `📋 ${n} new listing${n === 1 ? "" : "s"} found!`
                : errs > 0 ? "⚠️ Court website unreachable — try again shortly"
                    : "✓ Checked — no new listings",
            n > 0 ? "success" : errs > 0 ? "warn" : "info", 3500,
        );
        refresh();
    };

    const runPasteMatch = async () => {
        if (!pasteText.trim() || matching) return;
        setMatching(true);
        const { data, error } = await matchCauselistText(pasteText);
        setMatching(false);
        if (error) { toast.show("❌ " + (error.message || "Match failed"), "error", 3000); return; }
        setPasteHits(Array.isArray(data) ? data : []);
    };

    const listDay = (iso) => iso ? new Date(iso + "T00:00:00") : null;
    const shortDay = (iso) => listDay(iso)?.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) || "—";
    const daysAway = (iso) => {
        const d = listDay(iso);
        if (!d) return null;
        const today = new Date(); today.setHours(0, 0, 0, 0);
        return Math.round((d - today) / 864e5);
    };
    const relDay = (n) => n == null ? "" : n < 0 ? "Past" : n === 0 ? "Today" : n === 1 ? "Tomorrow" : `in ${n} days`;
    const room = (r) => String(r || "").replace(/^Court Room\s*/i, "Room ");
    const whereLine = (e) => [room(e.court_room) || null, e.seq ? `Seq #${e.seq}` : null].filter(Boolean).join(" · ");
    const benchLine = (e) => [e.judge, e.bench].filter(Boolean).join(" · ");
    const byDate = (a, b) => String(a.hearing_date || "").localeCompare(String(b.hearing_date || ""));
    // The paste box stays folded until asked for; it opens by itself when
    // there is text or a result in it.
    const pasteShown = pasteOpen || !!pasteText || pasteHits !== null;

    // Layout B (2026-12-04): ONE list, one row per watched case with its next
    // hearing. A listing belongs to its watch (watch_id, else the same case
    // number); a listing whose watch is gone still shows, as its own row.
    const rows = (() => {
        const used = new Set();
        const out = watches.map(w => {
            const mine = entries.filter(e => e.watch_id ? e.watch_id === w.id : e.case_no === w.case_no).sort(byDate);
            mine.forEach(e => used.add(e.id));
            return { key: w.id, watch: w, case_no: w.case_no, label: w.title_hint, listings: mine };
        });
        const orphans = {};
        for (const e of entries) {
            if (used.has(e.id)) continue;
            (orphans[e.case_no] = orphans[e.case_no] || []).push(e);
        }
        for (const [no, list] of Object.entries(orphans)) {
            out.push({ key: `e:${no}`, watch: null, case_no: no, label: null, listings: list.sort(byDate) });
        }
        // Soonest hearing first; cases not listed yet go last.
        const when = (r) => r.listings[0]?.hearing_date || "\uffff";
        return out.sort((a, b) => when(a).localeCompare(when(b)));
    })();
    const q = query.trim().toLowerCase();
    const shown = q ? rows.filter(r => [r.case_no, r.label, ...r.listings.map(e => e.title)].join(" ").toLowerCase().includes(q)) : rows;
    const nextUp = rows.find(r => r.listings[0])?.listings[0] || null;
    const checkedAt = watches.map(w => w.last_checked_at).filter(Boolean).sort().pop();
    const fmtChecked = (v) => {
        const d = new Date(v);
        return isNaN(d) ? null : d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    };
    const openAdd = () => { setAddOpen(true); setTimeout(() => caseNoRef.current?.focus(), 0); };

    return (
        <div data-lx-page data-causelist data-drafting-theme data-mode={draftingMode(t)} data-lenis-prevent>
            <style>{`${DRAFTING_TOKENS_CSS}\n${LX_PAGE_CSS}\n${CZ_CSS}`}</style>
            <div className="lx-crumbs">Practice / <b>Cause lists</b></div>
            <div className="lx-head" style={{ flexWrap: "nowrap", alignItems: "flex-end" }}>
                <div style={{ minWidth: 0 }}>
                    <h1>Cause lists</h1>
                    <p data-next-up>
                        {nextUp
                            ? <>Next in court: <b>{relDay(daysAway(nextUp.hearing_date))}, {nextUp.case_no}</b>{whereLine(nextUp) ? ` · ${whereLine(nextUp)}` : ""}</>
                            : "Lahore High Court lists are checked every few hours. You're told when a watched case is listed."}
                    </p>
                </div>
                <div className="lx-head-end" style={{ flexShrink: 0, display: "flex", gap: 10 }}>
                    <button type="button" className="lx-btn mint" onClick={openAdd} data-watch-open>+ Watch a case</button>
                    <button type="button" className="lx-btn teal" onClick={checkNow} disabled={checking || !watches.length}
                        title={watches.length ? "Check the court's lists now" : "Watch a case first"}>
                        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
                        {checking ? "Checking LHC…" : "Check now"}
                    </button>
                </div>
            </div>

            {/* Watch a case: opens from the header button (and on an empty page). */}
            {(addOpen || watches.length === 0) && (
                <section className="lx-card cz-add" aria-label="Watch a case" data-watch-bar>
                    <label className="lx-field">
                        <span>Court case number</span>
                        <input ref={caseNoRef} className="lx-input sm cz-inp" value={caseNo} onChange={e => setCaseNo(e.target.value)}
                            onKeyDown={e => e.key === "Enter" && addWatch()} placeholder="As printed on the list, e.g. 39043/26" />
                    </label>
                    <label className="lx-field">
                        <span>Label <i>(optional)</i></span>
                        <input className="lx-input sm cz-inp" value={titleHint} onChange={e => setTitleHint(e.target.value)}
                            onKeyDown={e => e.key === "Enter" && addWatch()} placeholder="e.g. Fayyaz bail matter" />
                    </label>
                    <label className="lx-field">
                        <span>Link to my case <i>(optional)</i></span>
                        <select className="lx-input sm cz-inp cz-sel" value={linkCase} onChange={e => pickCase(e.target.value)} data-watch-case>
                            <option value="">Not linked</option>
                            {cases.map(c => <option key={c._id} value={c._id}>{caseName(c)}</option>)}
                        </select>
                    </label>
                    {watches.length > 0 && <button type="button" className="lx-btn fill cz-solid" onClick={() => setAddOpen(false)}>Cancel</button>}
                    <button type="button" className="lx-btn mint" onClick={addWatch} disabled={!caseNo.trim() || adding}>
                        {adding ? "Adding…" : "Start watching"}
                    </button>
                </section>
            )}

            {rows.length > 0 && (
                <label className="cz-search">
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                    <span className="lx-sr">Find a watched case</span>
                    <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a case number, label or party" data-causelist-search />
                </label>
            )}

            {/* One row per watched case */}
            <section className="lx-card cz-list" aria-label="Watched cases" data-watches data-listings>
                <div className="cz-row cz-hd"><span>Case</span><span>Next hearing</span><span>Where</span><span /></div>
                {rows.length === 0 ? (
                    <div className="cz-empty">No cases watched yet. Add a court case number above; when it appears on a cause list it shows here and as a notification.</div>
                ) : shown.length === 0 ? (
                    <div className="cz-empty">No watched case matches “{query}”.</div>
                ) : shown.map(r => {
                    const e = r.listings[0];
                    const n = e ? daysAway(e.hearing_date) : null;
                    const more = r.listings.slice(1);
                    const open = expanded.has(r.key);
                    return (
                        <div key={r.key} className="cz-row" data-watch={r.watch?.id} data-listing={e?.id}>
                            <div style={{ minWidth: 0 }}>
                                <span className="lx-mono cz-no">{r.case_no}</span>
                                {(r.label || e?.title) && <span className="cz-lb">{r.label || e.title}</span>}
                                {r.label && e?.title && <span className="cz-sub">{e.title}</span>}
                                {r.watch && (linking === r.key ? (
                                    <select className="cz-linksel" autoFocus defaultValue={r.watch.case_id || ""} data-link-picker
                                        onChange={ev => setWatchCase(r.watch.id, ev.target.value)} onBlur={() => setLinking(null)}>
                                        <option value="">Not linked</option>
                                        {cases.map(c => <option key={c._id} value={c._id}>{caseName(c)}</option>)}
                                    </select>
                                ) : r.watch.case_id ? (
                                    <button type="button" className="cz-link on" onClick={() => setLinking(r.key)} data-linked-case title="Change the linked case">
                                        Case: {caseById(r.watch.case_id) ? caseName(caseById(r.watch.case_id)) : "linked"}
                                    </button>
                                ) : cases.length > 0 && (
                                    <button type="button" className="cz-link" onClick={() => setLinking(r.key)} data-link-case>+ Link to my case</button>
                                ))}
                            </div>
                            <div className="cz-date">
                                {e ? (<>
                                    <b title={fmtDate(e.hearing_date)}>{shortDay(e.hearing_date)}</b>
                                    <span className={n != null && n <= 2 ? "soon" : ""}>{relDay(n)}</span>
                                    {more.length > 0 && (
                                        <button type="button" className="cz-more" aria-expanded={open} data-more-dates
                                            onClick={() => setExpanded(s => { const x = new Set(s); x.has(r.key) ? x.delete(r.key) : x.add(r.key); return x; })}>
                                            {open ? "Hide" : `+${more.length} more date${more.length === 1 ? "" : "s"}`}
                                        </button>
                                    )}
                                </>) : (<>
                                    <span className="cz-none">Not listed yet</span>
                                    <span>We'll tell you when it is</span>
                                </>)}
                            </div>
                            <div className="cz-where">
                                {e ? (<>
                                    <b>{whereLine(e) || "—"}</b>
                                    {benchLine(e) && <span>{benchLine(e)}</span>}
                                    {(e.list_type || e.connected) && (
                                        <span className="cz-tags">
                                            {e.list_type && <span className="lx-tag teal">{e.list_type}</span>}
                                            {e.connected && <span className="lx-tag gold">Connected matter</span>}
                                        </span>
                                    )}
                                    {e.remarks && <span className="cz-rem">{e.remarks}</span>}
                                </>) : <span className="cz-dash">—</span>}
                            </div>
                            <div className="cz-acts">
                                {(r.watch?.case_id || e?.case_id) && (
                                    <button type="button" className="lx-btn mint sm" onClick={() => openCase(r.watch?.case_id || e.case_id)} data-open-case>Open case</button>
                                )}
                                {e && (
                                    <button type="button" className="lx-btn sm cz-wa" onClick={() => shareEntryOnWhatsApp(e)} title="Share on WhatsApp">
                                        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.5 11.5a8.5 8.5 0 0 1-12.6 7.4L3.5 20l1.2-4.2A8.5 8.5 0 1 1 20.5 11.5z" /></svg>
                                        Share
                                    </button>
                                )}
                                {r.watch && (
                                    <button type="button" className="cz-x" onClick={() => removeWatch(r.watch.id)} title="Stop watching" aria-label={`Stop watching ${r.case_no}`}>
                                        <Icon d={I.x} size={13} />
                                    </button>
                                )}
                            </div>
                            {open && more.length > 0 && (
                                <div className="cz-later" data-later-dates>
                                    {more.map(x => (
                                        <div key={x.id} data-listing={x.id}>
                                            <b>{shortDay(x.hearing_date)}</b>
                                            {[whereLine(x), benchLine(x)].filter(Boolean).map(s => ` · ${s}`).join("")}
                                            {x.list_type && <span className="lx-tag teal" style={{ marginLeft: 8, height: 22 }}>{x.list_type}</span>}
                                            <button type="button" className="cz-share-sm" onClick={() => shareEntryOnWhatsApp(x)}>Share</button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    );
                })}
            </section>
            {watches.length > 0 && (
                <div className="cz-checked" data-last-checked>
                    <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                    {checkedAt && fmtChecked(checkedAt)
                        ? `Lahore High Court lists checked ${fmtChecked(checkedAt)}. Checked again every few hours.`
                        : "Lahore High Court lists are checked every few hours."}
                </div>
            )}

            {/* Paste a district list: folded until needed */}
            <section className="lx-card" aria-label="Paste a cause list" data-paste style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <div style={{ flex: 1 }}>
                        <div className="lx-title" style={{ fontSize: 14.5 }}>Got a district court list on WhatsApp?</div>
                        <div className="lx-sub">Paste the text and we'll look for your watched cases in it.</div>
                    </div>
                    {!pasteShown && <button type="button" className="lx-btn teal sm" onClick={() => setPasteOpen(true)} aria-expanded="false">Paste a list</button>}
                </div>
                {pasteShown && (<>
                    <label>
                        <span className="lx-sr">Cause list text</span>
                        <textarea className="lx-input" value={pasteText} onChange={e => setPasteText(e.target.value)} rows={5} autoFocus
                            placeholder="Paste the cause list text here" />
                    </label>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        {pasteHits !== null && (
                            <span style={{ fontSize: 13, fontWeight: 600, color: pasteHits.length ? "var(--brand-text)" : "var(--muted)" }}>
                                {pasteHits.length ? `${pasteHits.length} match${pasteHits.length === 1 ? "" : "es"} found` : "No watched cases in this list"}
                            </span>
                        )}
                        <button type="button" className="lx-btn fill sm cz-solid" style={{ marginLeft: "auto" }} onClick={() => { setPasteOpen(false); setPasteText(""); setPasteHits(null); }}>Close</button>
                        <button type="button" className="lx-btn mint sm" onClick={runPasteMatch} disabled={!pasteText.trim() || matching}>
                            {matching ? "Scanning…" : "Find my cases"}
                        </button>
                    </div>
                    {pasteHits?.length > 0 && pasteHits.map((h, i) => (
                        <div key={i} style={{ padding: "9px 12px", borderRadius: 10, background: "color-mix(in srgb, var(--brand-text) 10%, transparent)", fontSize: 13 }}>
                            <span className="lx-mono">{h.case_no}</span>
                            <span style={{ color: "var(--muted)" }}> — {h.line}</span>
                        </div>
                    ))}
                </>)}
            </section>
        </div>
    );
}

const CZ_CSS = `
[data-causelist] .lx-head p b{color:var(--ink)}
[data-causelist] .cz-add{padding:16px 18px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) auto auto;gap:12px;align-items:end}
[data-causelist] .cz-inp{background:var(--surface-2);border-color:transparent}
[data-causelist] .cz-sel{appearance:auto;cursor:pointer}
[data-causelist] .cz-link{display:block;margin-top:4px;padding:0;border:0;background:none;font:inherit;font-size:12.5px;font-weight:700;color:var(--teal-ink);cursor:pointer;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left}
[data-causelist] .cz-link:hover{text-decoration:underline}
[data-causelist] .cz-link.on{color:var(--brand-text)}
[data-causelist] .cz-linksel{margin-top:4px;height:32px;max-width:100%;padding:0 8px;border-radius:8px;border:1px solid var(--hover-line);background:var(--surface-2);color:var(--ink);font:inherit;font-size:12.5px}
[data-causelist] .cz-solid{background:var(--surface-2);border-color:transparent}
[data-causelist] .cz-search{display:flex;align-items:center;gap:10px;height:40px;max-width:420px;padding:0 14px;border-radius:10px;background:var(--surface-2);color:var(--faint)}
[data-causelist] .cz-search:focus-within{box-shadow:0 0 0 2px var(--hover-line)}
[data-causelist] .cz-search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--ink);font:inherit;font-size:14px}
[data-causelist] .cz-search input::placeholder{color:var(--faint)}
[data-causelist] .cz-list{padding:0;overflow:hidden}
[data-causelist] .cz-row{display:grid;grid-template-columns:minmax(200px,1.2fr) minmax(130px,.8fr) minmax(180px,1fr) 250px;gap:16px;align-items:center;padding:15px 20px;border-top:1px solid var(--line)}
[data-causelist] .cz-row:hover{background:var(--hover-tint)}
[data-causelist] .cz-hd{padding:11px 20px;border-top:0;background:var(--surface-2);font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--faint)}
[data-causelist] .cz-hd:hover{background:var(--surface-2)}
[data-causelist] .cz-no{display:block;font-size:13.5px}
[data-causelist] .cz-lb{display:block;font-weight:700;color:var(--ink);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-causelist] .cz-sub{display:block;font-size:12.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-causelist] .cz-date{display:flex;flex-direction:column;align-items:flex-start}
[data-causelist] .cz-date b{font-size:15px;font-weight:800;color:var(--ink)}
[data-causelist] .cz-date span{font-size:12.5px;font-weight:700;color:var(--faint)}
[data-causelist] .cz-date span.soon{color:var(--gold)}
[data-causelist] .cz-date .cz-none{font-size:13.5px;color:var(--muted)}
[data-causelist] .cz-more{margin-top:3px;padding:0;border:0;background:none;font:inherit;font-size:12.5px;font-weight:700;color:var(--teal-ink);cursor:pointer}
[data-causelist] .cz-more:hover{text-decoration:underline}
[data-causelist] .cz-where{display:flex;flex-direction:column;gap:2px;font-size:13px;color:var(--muted);min-width:0}
[data-causelist] .cz-where b{color:var(--ink);font-weight:700}
[data-causelist] .cz-tags{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}
[data-causelist] .cz-tags .lx-tag{height:22px;font-size:11.5px;font-weight:800}
[data-causelist] .cz-rem{font-size:12px;color:var(--faint)}
[data-causelist] .cz-dash{color:var(--faint)}
[data-causelist] .cz-acts{display:flex;gap:8px;align-items:center;justify-content:flex-end}
[data-causelist] .cz-wa{border:0;background:#1FA855;color:#fff}
[data-causelist] .cz-x{width:34px;height:34px;flex:none;border-radius:999px;border:0;background:var(--surface-2);color:var(--muted);display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
[data-causelist] .cz-x:hover{background:color-mix(in srgb,var(--danger) 22%,var(--surface-2));color:var(--danger)}
[data-causelist] .cz-later{grid-column:1/-1;display:flex;flex-direction:column;gap:6px;padding:10px 14px;border-radius:12px;background:var(--surface-2);font-size:13px;color:var(--muted)}
[data-causelist] .cz-later > div{display:flex;align-items:center;flex-wrap:wrap}
[data-causelist] .cz-later b{color:var(--ink);margin-right:2px}
[data-causelist] .cz-share-sm{margin-left:auto;height:28px;padding:0 12px;border:0;border-radius:999px;background:#1FA855;color:#fff;font:inherit;font-size:12px;font-weight:800;cursor:pointer}
[data-causelist] .cz-empty{padding:24px 20px;color:var(--muted);font-size:13.5px}
[data-causelist] .cz-checked{display:flex;align-items:center;gap:6px;margin-top:-6px;padding-left:4px;font-size:12.5px;color:var(--faint)}
`;

export { CauselistPage };
