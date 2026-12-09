'use client';
import { useCallback, useEffect, useState } from 'react';

import { listOpenDisputes, resolveDispute, adminReportedReviews, adminModerateReview } from '@/lib/api.js';

/* Lawyer reviews a lawyer reported (2026-12-09): there was no way to take a
 * review down -- one naming a client or a CNIC stayed public for ever. */
function ReportedReviews({ t }) {
    const [rows, setRows] = useState(null);
    const [busy, setBusy] = useState(null);
    const [note, setNote] = useState('');
    const load = () => Promise.resolve(adminReportedReviews()).then(({ data, error }) => {
        if (error || !Array.isArray(data)) { setNote('Reported reviews could not be loaded.'); setRows([]); return; }
        setRows(data);
    });
    useEffect(() => { load(); }, []);
    const decide = async (r, hide) => {
        setBusy(r.id);
        const { error } = await adminModerateReview(r.id, hide);
        setBusy(null);
        if (error) { setNote(error.message || 'The decision could not be saved.'); return; }
        setNote(hide ? 'Review hidden; the rating was recalculated.' : 'Review kept.');
        load();
    };
    if (rows === null) return null;
    return (
        <div data-reported-reviews style={{ marginTop: 22 }}>
            <PageHeader title="Reported reviews" sub="A lawyer asked support to look at these. Hide one to remove it from the profile and the rating." />
            {note && <div role="status" style={{ fontSize: 12, marginBottom: 10 }}>{note}</div>}
            {rows.length === 0 && <div className="ak-card ak-empty"><b>No reported reviews.</b></div>}
            {rows.map(r => (
                <div key={r.id} className="ak-card" style={{ padding: 14, marginBottom: 10 }}>
                    <div style={{ fontWeight: 700 }}>{'★'.repeat(r.stars || 0)} · about {r.lawyer_name || 'a lawyer'}</div>
                    {r.comment && <p style={{ margin: '6px 0', whiteSpace: 'pre-wrap' }}>{r.comment}</p>}
                    {(r.reports || []).map((x, i) => <div key={i} className="ak-faint" style={{ fontSize: 12 }}>Reported: {x.reason}</div>)}
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                        <button type="button" className="ak-btn fill sm" disabled={busy === r.id} onClick={() => decide(r, true)}>Hide review</button>
                        <button type="button" className="ak-btn fill sm" disabled={busy === r.id} onClick={() => decide(r, false)}>Keep it</button>
                    </div>
                </div>
            ))}
        </div>
    );
}
import { PageHeader, NumberRow } from './adminKit.jsx';
import { IC } from './icons.js';

/** The support queue for appointment reports.
 *
 * WHAT A DECISION HERE DOES. `correct_to_completed` changes a real
 * appointment's status, which restores the client's right to review their
 * lawyer — `exists_completed` gates it. That is the only place in the product
 * where anyone may make that correction, and it is deliberately a person's
 * decision rather than a rule: a client who could correct their own record by
 * asserting it could manufacture the eligibility the review system exists to
 * protect.
 *
 * PRIVATE NOTES ARE STRUCTURALLY SEPARATE, not merely styled differently. The
 * client sees the public explanation and never the note; keeping the two in
 * one box invites an officer to write the wrong thing in the wrong field, and
 * the wrong thing here is a private assessment of a lawyer delivered to the
 * client who complained about them.
 *
 * A 409 RELOADS. Two officers working the same queue will sometimes decide one
 * report at the same moment. The loser must see the decision that actually
 * landed — pretending theirs succeeded would tell them they resolved something
 * somebody else resolved differently.
 */
const DECISIONS = [
    { id: 'correct_to_completed',
      label: 'Correct to completed',
      hint: 'Changes the appointment and restores the review right.' },
    { id: 'confirm_no_show',
      label: 'Confirm the record stands',
      hint: 'Leaves the appointment exactly as it is.' },
    { id: 'dismiss_report',
      label: 'Dismiss the report',
      hint: 'Leaves the appointment exactly as it is.' },
];

const PAGE_SIZE = 25;

const CATEGORY_LABEL = {
    incorrect_no_show: 'Client disputes a no-show',
    outcome_not_recorded: 'Consultation finished with no outcome recorded',
    // 2026-12-09: the lawyer's "I couldn't attend" / "It didn't take place".
    incorrect_outcome: 'Client disputes the outcome the lawyer recorded',
};
const OUTCOME_WORDS = { lawyer_no_show: "Lawyer: “I couldn't attend”", did_not_take_place: "Lawyer: “It didn't take place”" };
const MODE_WORDS = { video: 'Video call', in_person: 'In person', phone: 'Phone' };

/** What the appointment's own record says (2026-12-09): support used to decide
 *  on the two accounts alone. */
function Evidence({ ev }) {
    const when = ev.scheduled_at ? new Date(ev.scheduled_at).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null;
    const facts = [MODE_WORDS[ev.mode] || ev.mode, when, OUTCOME_WORDS[ev.outcome_code]].filter(Boolean);
    return (
        <div data-report-evidence style={{ marginTop: 10, padding: '10px 12px', borderRadius: 12, background: 'var(--ak-surface2)', fontSize: 13, lineHeight: 1.5 }}>
            <div className="ak-lbl" style={{ marginTop: 0 }}>What the record shows</div>
            <div>{facts.join(' · ')}</div>
            {ev.mode === 'video' && (
                <div data-video-evidence={ev.video_met ? 'met' : 'none'} style={{ marginTop: 4, fontWeight: 700, color: ev.video_met ? 'var(--ak-brand)' : 'var(--ak-muted)' }}>
                    {ev.video_met ? 'The in-app video shows both the lawyer and the client in the call.' : 'No in-app video record of both being in the call.'}
                </div>
            )}
        </div>
    );
}

export function AppointmentDisputes({ T }) {
    const t = T || {};
    const [state, setState] = useState('loading');   // loading | ready | error
    const [items, setItems] = useState([]);
    const [total, setTotal] = useState(0);
    const [pages, setPages] = useState(1);
    const [page, setPage] = useState(1);
    const [busyId, setBusyId] = useState(null);
    const [notice, setNotice] = useState('');

    const load = useCallback(async (which = 1) => {
        setState('loading');
        const { data, error } = await listOpenDisputes({
            page: which, page_size: PAGE_SIZE,
        });
        if (error || !data) {
            // NOT an empty queue. `apiFetch` resolves on failure, so an
            // unchecked result would tell support there is nothing to review
            // when in fact nobody managed to ask.
            setState('error');
            return;
        }
        setItems(data.items || []);
        setTotal(data.total || 0);
        setPages(data.pages || 1);
        setPage(data.page || which);
        setState('ready');
    }, []);

    useEffect(() => { load(1); }, [load]);

    const decide = async (dispute, decision, explanation, supportNote) => {
        if (!explanation.trim()) {
            setNotice('A public explanation is required — the client reads it.');
            return;
        }
        setBusyId(dispute.id);
        setNotice('');
        const { error, status } = await resolveDispute(dispute.id, {
            expected_version: dispute.version,
            decision,
            resolution_explanation: explanation.trim(),
            support_note: supportNote.trim() || null,
        });
        setBusyId(null);
        if (error) {
            if (status === 409) {
                setNotice('Someone else decided this report while you were '
                          + 'working on it. Reloading the queue.');
                await load(page);
                return;
            }
            setNotice(error.message || 'The decision could not be saved.');
            return;
        }
        await load(page);
    };

    if (state === 'loading') {
        return <div className="ak-card ak-empty">Loading reports…</div>;
    }
    if (state === 'error') {
        return (
            <div className="ak-card ak-empty">
                <div role="alert" style={{ fontSize: 13, marginBottom: 10, color: 'var(--ak-red)', fontWeight: 700 }}>
                    The report queue could not be loaded. That is not the same
                    as having none — the request failed.
                </div>
                <button type="button" onClick={() => load(page)} style={btn(t)}>
                    Retry
                </button>
            </div>
        );
    }

    return (
        <div data-admin-reports>
            <PageHeader title="Appointment reports"
                sub="When a client disputes how an appointment was recorded, you decide what stands." />
            <NumberRow items={[
                { label: 'Waiting for a decision', value: total, color: 'var(--ak-gold)', icon: IC.flag },
                { label: 'No-show disputes (this page)', value: items.filter(d => d.category === 'incorrect_no_show').length, color: 'var(--ak-red)', icon: IC.users },
                { label: 'Outcome disputes (this page)', value: items.filter(d => d.category !== 'incorrect_no_show').length, color: 'var(--ak-blue)', icon: IC.clock },
                { label: 'Oldest waiting', value: oldest(items), color: 'var(--ak-violet)', icon: IC.calendar },
            ]} />
            <div className="ak-faint" style={{ marginBottom: 12 }}>
                {total} open {total === 1 ? 'report' : 'reports'} · page {page} of {pages}
            </div>

            {notice && (
                <div role="status" style={{
                    fontSize: 12, marginBottom: 12, padding: '8px 10px',
                    borderRadius: 8, border: '1px solid rgba(232,82,106,0.4)',
                }}>{notice}</div>
            )}

            {items.length === 0 && (
                <div className="ak-card ak-empty">
                    <b>No reports are waiting for a decision.</b>
                </div>
            )}

            {items.map(dispute => (
                <DisputeCard key={dispute.id} dispute={dispute} t={t}
                    busy={busyId === dispute.id} onDecide={decide} />
            ))}

            {pages > 1 && (
                <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                    <button type="button" disabled={page <= 1} className="ak-btn fill sm"
                        onClick={() => load(page - 1)}>Previous</button>
                    <button type="button" disabled={page >= pages} className="ak-btn fill sm"
                        onClick={() => load(page + 1)}>Next</button>
                </div>
            )}
            <ReportedReviews t={t} />
        </div>
    );
}

function DisputeCard({ dispute, t, busy, onDecide }) {
    const [decision, setDecision] = useState('');
    const [explanation, setExplanation] = useState('');
    const [note, setNote] = useState('');

    return (
        <div className="ak-card" data-report={dispute.id} style={{
            padding: 18, marginBottom: 12, display: 'grid',
            gridTemplateColumns: 'minmax(0,1fr) minmax(300px,380px)', gap: 20,
        }}>
            <div style={{ minWidth: 0 }}>
            <span className="ak-chip" style={{ '--c': dispute.category === 'incorrect_no_show' ? 'var(--ak-gold)' : 'var(--ak-blue)' }}>
                {CATEGORY_LABEL[dispute.category] || 'Client disputes the record'}
            </span>
            {dispute.evidence && <Evidence ev={dispute.evidence} />}
            <div className="ak-faint" style={{ marginTop: 8 }}>
                Appointment {dispute.appointment_id} · report {dispute.id}
            </div>

            <div style={{ marginTop: 12 }}>
                <div className="ak-lbl" style={{ marginTop: 0 }}>
                    What the client said
                </div>
                <div style={{ fontSize: 13.5, lineHeight: 1.55, whiteSpace: 'pre-wrap', padding: '12px 14px', borderRadius: 12, background: 'var(--ak-surface2)' }}>
                    {dispute.statement}
                </div>
            </div>
            </div>
            <div>

            <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
                <legend style={{ fontSize: 12, fontWeight: 700, padding: 0 }}>
                    Decision
                </legend>
                {DECISIONS.map(option => (
                    <label key={option.id} style={{ display: 'block', fontSize: 12.5, marginTop: 6, padding: '9px 12px', borderRadius: 10, background: 'var(--ak-surface2)', cursor: 'pointer' }}>
                        <input type="radio" name={`decision-${dispute.id}`}
                            value={option.id}
                            checked={decision === option.id}
                            onChange={() => setDecision(option.id)}
                            style={{ marginRight: 8 }} />
                        {option.label}
                        <span style={{ opacity: 0.65 }}> — {option.hint}</span>
                    </label>
                ))}
            </fieldset>

            <label style={{ display: 'block', fontSize: 12, marginTop: 12 }}>
                <span style={{ fontWeight: 700 }}>Explanation for the client</span>
                <span style={{ opacity: 0.7 }}> — they will read this.</span>
                <textarea value={explanation} rows={3} maxLength={2000}
                    aria-label="Explanation for the client"
                    onChange={e => setExplanation(e.target.value)}
                    style={field(t)} />
            </label>

            {/* STRUCTURALLY SEPARATE, in its own bordered block with its own
                heading. Nothing written here reaches the client or the
                lawyer. */}
            <div style={{
                marginTop: 12, padding: 10, borderRadius: 8,
                border: '1px dashed var(--ak-line-hi)',
            }}>
                <label style={{ display: 'block', fontSize: 12 }}>
                    <span style={{ fontWeight: 700 }}>Private support note</span>
                    <span style={{ opacity: 0.7 }}> — internal only. Never shown
                        to the client or the lawyer.</span>
                    <textarea value={note} rows={2} maxLength={2000}
                        aria-label="Private support note"
                        onChange={e => setNote(e.target.value)}
                        style={field(t)} />
                </label>
            </div>

            <button type="button"
                disabled={busy || !decision}
                aria-busy={busy || undefined}
                onClick={() => onDecide(dispute, decision, explanation, note)}
                className="ak-btn mint" style={{ marginTop: 12, width: '100%', justifyContent: 'center' }}>
                {busy ? 'Saving…' : 'Save decision'}
            </button>
            </div>
        </div>
    );
}

// A filled button (no see-through buttons, 2026-12-05).
function btn(t = {}) {
    return {
        minHeight: 38, padding: '0 16px', borderRadius: 999, border: 'none',
        background: t.fill || 'rgba(127,127,127,0.15)', color: t.text || 'inherit',
        fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
    };
}

// How long the oldest report on this page has waited ("3 days").
function oldest(items) {
    const times = items.map(d => d.created_at && new Date(d.created_at).getTime()).filter(Boolean);
    if (!times.length) return '—';
    const days = Math.floor((Date.now() - Math.min(...times)) / 864e5);
    return days < 1 ? 'today' : `${days} day${days === 1 ? '' : 's'}`;
}

function field(t = {}) {
    return {
        display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 6,
        padding: '8px 10px', borderRadius: 8,
        border: `1px solid ${t.border || 'rgba(255,255,255,0.2)'}`, background: t.inputBg || 'transparent',
        color: t.text || 'inherit', fontSize: 12, fontFamily: 'inherit', resize: 'vertical',
    };
}
