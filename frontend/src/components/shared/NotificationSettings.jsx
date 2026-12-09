"use client";
/* Notification preferences and personal reminders (Module 7, 2026-12-05).
 *
 * Shared by the client Profile ("Notifications" tab) and the lawyer Settings
 * ("Notifications" section). Each host passes its OWN class names, so the
 * panel takes the host's look and neither app's styles change the other's.
 *
 *   classes = { card, head, input, btn, btnGo, btnQuiet }
 *
 * A switch turned off stops that category of in-app notification (the server
 * neither stores nor pushes it). Account and safety notices are not listed:
 * they cannot be turned off. A reminder becomes an in-app notification at its
 * time; it can be tied to one of the user's cases.
 */
import { useEffect, useState } from "react";
import { getNotificationPrefs, setNotificationPrefs, listReminders, createReminder, cancelReminder } from "@/lib/api.js";
import { formatPkt, pktSlotToUtcISO, pktToday, pktMaxDate, REMINDER_HORIZON_DAYS } from "@/lib/bookingTime.js";

export default function NotificationSettings({ classes = {}, cases = [] }) {
    const c = { card: "", head: "", input: "", btn: "", btnGo: "", btnQuiet: "", ...classes };
    const [prefs, setPrefs] = useState({ state: "loading", categories: [] });
    const [savingCat, setSavingCat] = useState(null);
    const [rem, setRem] = useState({ state: "loading", items: [] });
    const [form, setForm] = useState({ title: "", date: "", time: "09:00", note: "", case_id: "" });
    const [formError, setFormError] = useState(null);
    const [adding, setAdding] = useState(false);

    const loadPrefs = () => Promise.resolve(getNotificationPrefs()).then(r => {
        if (r?.error || !Array.isArray(r?.data?.categories)) setPrefs(p => ({ ...p, state: "error" }));
        else setPrefs({ state: "ready", categories: r.data.categories });
    }).catch(() => setPrefs(p => ({ ...p, state: "error" })));
    const loadRem = () => Promise.resolve(listReminders()).then(r => {
        if (r?.error || !Array.isArray(r?.data?.items)) setRem(p => ({ ...p, state: "error" }));
        else setRem({ state: "ready", items: r.data.items });
    }).catch(() => setRem(p => ({ ...p, state: "error" })));
    useEffect(() => { loadPrefs(); loadRem(); }, []);

    // One save at a time, and a failure is said (2026-12-09): a second switch
    // flipped before the first saved sent a list without it, undoing it, and
    // a failed save left the switch where it was with no word.
    const [prefsError, setPrefsError] = useState(null);
    const toggle = async (id) => {
        if (savingCat) return;
        const next = prefs.categories.map(x => (x.id === id ? { ...x, on: !x.on } : x));
        setSavingCat(id);
        setPrefsError(null);
        const r = await setNotificationPrefs(next.filter(x => !x.on).map(x => x.id));
        setSavingCat(null);
        if (!r?.error && Array.isArray(r?.data?.categories)) setPrefs({ state: "ready", categories: r.data.categories });
        else setPrefsError("That change could not be saved. Try again.");
    };

    const add = async () => {
        setFormError(null);
        if (!form.title.trim()) { setFormError("Give the reminder a title."); return; }
        if (!form.date || !form.time) { setFormError("Choose a date and a time."); return; }
        const at = pktSlotToUtcISO(form.date, form.time);
        if (!at || new Date(at).getTime() <= Date.now()) { setFormError("Choose a time in the future."); return; }
        setAdding(true);
        const r = await createReminder({ title: form.title.trim(), remind_at: at, note: form.note.trim(), case_id: form.case_id || null });
        setAdding(false);
        if (r?.error) { setFormError(r.error.message || "Could not add the reminder."); return; }
        setForm({ title: "", date: "", time: "09:00", note: "", case_id: "" });
        loadRem();
    };
    const remove = async (id) => { const r = await cancelReminder(id); if (!r?.error) loadRem(); };

    const caseName = (id) => (cases.find(x => (x._id || x.id) === id)?.title) || null;
    const upcoming = rem.items.filter(r => r.status === "pending");
    const past = rem.items.filter(r => r.status === "sent").slice(-5).reverse();
    const field = { display: "grid", gap: 6, fontSize: 12.5, fontWeight: 700 };

    return (
        <div data-notification-settings style={{ display: "grid", gap: 16 }}>
            <section className={c.card} aria-label="Notifications" style={{ padding: 20 }}>
                <div className={c.head}>
                    <h3 style={{ margin: 0 }}>Notifications</h3>
                    <p style={{ margin: "4px 0 0", opacity: .75, fontSize: 13 }}>Choose what appears in your notifications. Account and safety notices are always sent.</p>
                </div>
                {prefs.state === "error" && <p role="alert" data-prefs-error style={{ marginTop: 12 }}>Could not load your preferences. <button type="button" className={c.btnQuiet} onClick={loadPrefs}>Retry</button></p>}
                {prefs.state === "loading" && <p style={{ marginTop: 12, opacity: .7 }}>Loading…</p>}
                {prefsError && <p role="alert" data-prefs-save-error style={{ marginTop: 10, color: "#E5484D", fontSize: 13 }}>{prefsError}</p>}
                <div style={{ display: "grid", gap: 2, marginTop: 10 }}>
                    {prefs.categories.map(x => (
                        <label key={x.id} data-pref={x.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 2px", cursor: "pointer", borderBottom: "1px solid color-mix(in srgb, currentColor 10%, transparent)" }}>
                            <span style={{ fontWeight: 600, fontSize: 14 }}>{x.label}</span>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12.5, opacity: .85 }}>
                                {x.on ? "On" : "Off"}
                                <input type="checkbox" role="switch" aria-label={x.label} checked={x.on} disabled={!!savingCat}
                                    onChange={() => toggle(x.id)} style={{ width: 18, height: 18, accentColor: "#22B3B9", cursor: "pointer" }} />
                            </span>
                        </label>
                    ))}
                </div>
            </section>

            <section className={c.card} aria-label="My reminders" style={{ padding: 20 }}>
                <div className={c.head}>
                    <h3 style={{ margin: 0 }}>My reminders</h3>
                    <p style={{ margin: "4px 0 0", opacity: .75, fontSize: 13 }}>We notify you at the time you choose (Pakistan time).</p>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0,2fr) minmax(0,1fr) minmax(0,1fr)", gap: 10, marginTop: 14 }}>
                    <label style={field}>Title<input className={c.input} data-rem-title maxLength={120} value={form.title} placeholder="e.g. Call my lawyer about the notice" onChange={e => setForm({ ...form, title: e.target.value })} /></label>
                    <label style={field}>Date<input className={c.input} data-rem-date type="date" min={pktToday()} max={pktMaxDate(REMINDER_HORIZON_DAYS)} value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} /></label>
                    <label style={field}>Time<input className={c.input} data-rem-time type="time" value={form.time} onChange={e => setForm({ ...form, time: e.target.value })} /></label>
                    <label style={{ ...field, gridColumn: cases.length ? "span 2" : "span 3" }}>Note (optional)<input className={c.input} data-rem-note maxLength={500} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></label>
                    {cases.length > 0 && (
                        <label style={field}>Case (optional)
                            <select className={c.input} data-rem-case value={form.case_id} onChange={e => setForm({ ...form, case_id: e.target.value })}>
                                <option value="">No case</option>
                                {cases.map(x => <option key={x._id || x.id} value={x._id || x.id}>{x.title || "Untitled case"}</option>)}
                            </select>
                        </label>
                    )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}>
                    <button type="button" className={c.btnGo} data-rem-add onClick={add} disabled={adding}>{adding ? "Adding…" : "Add reminder"}</button>
                    {formError && <span role="alert" data-rem-error style={{ fontSize: 13, color: "#E0A13B" }}>{formError}</span>}
                </div>
                {rem.state === "error" && <p role="alert" style={{ marginTop: 12 }}>Could not load your reminders. <button type="button" className={c.btnQuiet} onClick={loadRem}>Retry</button></p>}
                <div style={{ display: "grid", gap: 8, marginTop: 16 }} data-rem-list>
                    {rem.state === "ready" && upcoming.length === 0 && <p style={{ margin: 0, opacity: .7, fontSize: 13 }}>No upcoming reminders.</p>}
                    {upcoming.map(r => (
                        <div key={r.id} data-reminder={r.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 10, background: "color-mix(in srgb, currentColor 6%, transparent)" }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <b style={{ fontSize: 14 }}>{r.title}</b>
                                <div style={{ fontSize: 12.5, opacity: .75 }}>
                                    {formatPkt(r.remind_at, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} PKT
                                    {r.case_id && caseName(r.case_id) ? ` · ${caseName(r.case_id)}` : ""}{r.note ? ` · ${r.note}` : ""}
                                </div>
                            </div>
                            <button type="button" className={c.btn} data-rem-cancel={r.id} onClick={() => remove(r.id)}>Cancel</button>
                        </div>
                    ))}
                    {past.length > 0 && <div style={{ fontSize: 12, fontWeight: 700, opacity: .6, marginTop: 6 }}>Recently sent</div>}
                    {past.map(r => (
                        <div key={r.id} data-reminder-sent={r.id} style={{ fontSize: 13, opacity: .7 }}>{r.title} · {formatPkt(r.remind_at, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</div>
                    ))}
                </div>
            </section>
        </div>
    );
}
