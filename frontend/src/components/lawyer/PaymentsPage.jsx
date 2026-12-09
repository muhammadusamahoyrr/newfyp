'use client';
// Payments — lawyer raises peshi/professional fee requests on their cases and
// tracks what's been collected. The client pays securely (Safepay; mock in dev).
import { listAllCases } from "@/lib/allCases.js";
import { formatPkt } from "@/lib/bookingTime.js";
import { useEffect, useRef, useState } from "react";
import { useTheme } from "./theme.js";
import { useToast } from "@/components/lawyer/Toast.jsx";
import {
    listPayments, paymentSummary, createFeeRequest, downloadReceipt, listCases, cancelFeeRequest,
    listEngagements,
} from "@/lib/api.js";

// The engagement a new fee on this case is billed under: the lawyer's own
// accepted or completed one. A terminated engagement bills nothing new
// (AGREEMENTS_PRODUCT_PLAN.md §17 R5-5). This only finds the id to send —
// the server validates it against the case, the lawyer and the client.
function billableEngagementFor(engagements, caseId) {
    return engagements.find(e => e.case_id === caseId
        && (e.status === "accepted" || e.status === "completed")) || null;
}

const STATUS_STYLE = {
    paid:    { bg: "#10b98122", fg: "#10b981", label: "Paid" },
    pending: { bg: "#f59e0b22", fg: "#f59e0b", label: "Awaiting payment" },
    created: { bg: "#6366f122", fg: "#6366f1", label: "Sent" },
    expired: { bg: "#6b728022", fg: "#9ca3af", label: "Expired" },
    failed:  { bg: "#ef444422", fg: "#ef4444", label: "Failed" },
    cancelled:{ bg: "#6b728022", fg: "#9ca3af", label: "Cancelled" },
    // (2026-12-09) it showed as "Sent".
    refunded: { bg: "#6b728022", fg: "#9ca3af", label: "Refunded" },
};

function StatusChip({ status }) {
    const s = STATUS_STYLE[status] || STATUS_STYLE.created;
    return <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 9px", borderRadius: 10, background: s.bg, color: s.fg }}>{s.label}</span>;
}

function Tile({ t, label, value, accent }) {
    return (
        <div style={{ flex: 1, minWidth: 150, background: t.card, border: `1px solid ${t.border}`, borderRadius: 12, padding: 14 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: t.textFaint, textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: accent || t.text, marginTop: 4 }}>PKR {Number(value || 0).toLocaleString()}</div>
        </div>
    );
}

function RaiseFeeModal({ t, cases, engagements, engagementsError, onClose, onDone }) {
    const toast = useToast();
    const [caseId, setCaseId] = useState(cases[0]?._id || "");
    // Cases arrive after the modal can open (2026-12-09): the select showed
    // the first case while the state was still "" ("Pick a case").
    useEffect(() => { if (!caseId && cases[0]?._id) setCaseId(cases[0]._id); }, [cases, caseId]);
    // One id per open dialog: a retry after a lost reply is the same request.
    const requestId = useRef(`fee-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
    const [amount, setAmount] = useState("");
    const [purpose, setPurpose] = useState("peshi_fee");
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);

    const submit = async () => {
        const amt = Number(amount);
        if (!caseId) return toast.show("Pick a case", "error", 2500);
        if (!amt || amt <= 0) return toast.show("Enter a valid amount", "error", 2500);
        // A failed engagements read is not "this case has no engagement".
        if (engagementsError) return toast.show("Could not load your engagements. Please try again.", "error", 3000);
        if (engagements === null) return toast.show("Still loading your engagements — try again in a moment.", "info", 2500);
        const engagement = billableEngagementFor(engagements, caseId);
        if (!engagement) return toast.show("This case has no active engagement to bill under. New fees cannot be raised under a terminated engagement.", "error", 4000);
        setBusy(true);
        const { data, error } = await createFeeRequest({
            case_id: caseId, amount: amt, purpose, note, engagement_id: engagement.id, request_id: requestId.current,
        });
        setBusy(false);
        if (error) return toast.show("❌ " + (error.message || "Failed to raise fee"), "error", 3000);
        toast.show("✅ Fee request sent to the client", "success", 2500);
        onDone(data);
    };

    const field = { width: "100%", height: 40, padding: "0 12px", borderRadius: 9, border: `1.5px solid ${t.border}`, background: t.inputBg, color: t.text, fontSize: 13.5, outline: "none", fontFamily: "inherit" };

    return (
        <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "#0008", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ width: 460, maxWidth: "100%", background: t.card, border: `1px solid ${t.border}`, borderRadius: 16, padding: 22 }}>
                <div className="serif" style={{ fontSize: 18, fontWeight: 700, color: t.text, marginBottom: 14 }}>Raise a fee</div>

                <label style={{ fontSize: 11, fontWeight: 700, color: t.textFaint }}>CASE</label>
                <select value={caseId} onChange={e => setCaseId(e.target.value)} style={{ ...field, marginTop: 4, marginBottom: 12 }}>
                    {cases.length === 0 && <option value="">No cases assigned to you</option>}
                    {cases.map(c => <option key={c._id} value={c._id}>{c.title || c.case_number || c._id}</option>)}
                </select>

                <label style={{ fontSize: 11, fontWeight: 700, color: t.textFaint }}>PURPOSE</label>
                <div style={{ display: "flex", gap: 8, margin: "4px 0 12px" }}>
                    {[["peshi_fee", "Appearance (Peshi)"], ["professional_fee", "Professional fee"]].map(([v, l]) => (
                        <button key={v} onClick={() => setPurpose(v)} style={{
                            flex: 1, height: 38, borderRadius: 9, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                            border: `1.5px solid ${purpose === v ? t.primary : t.border}`,
                            background: purpose === v ? t.primary + "18" : "transparent",
                            color: purpose === v ? t.primary : t.textMuted,
                        }}>{l}</button>
                    ))}
                </div>

                <label style={{ fontSize: 11, fontWeight: 700, color: t.textFaint }}>AMOUNT (PKR)</label>
                <input value={amount} onChange={e => setAmount(String(Math.min(Number(e.target.value.replace(/[^\d]/g, "").slice(0, 8)) || 0, 10000000) || ""))} inputMode="numeric" placeholder="e.g. 5000" style={{ ...field, marginTop: 4, marginBottom: 12 }} />

                <label style={{ fontSize: 11, fontWeight: 700, color: t.textFaint }}>NOTE (optional)</label>
                <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Hearing on 10 July" maxLength={500} style={{ ...field, marginTop: 4, marginBottom: 18 }} />

                <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
                    <button onClick={onClose} style={{ padding: "0 18px", height: 40, borderRadius: 9, border: `1px solid ${t.border}`, background: "transparent", color: t.textMuted, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Cancel</button>
                    <button onClick={submit} disabled={busy || cases.length === 0} style={{ padding: "0 22px", height: 40, borderRadius: 9, border: "none", background: (busy || cases.length === 0) ? t.border : t.primary, color: t.mode === "dark" ? "#111B1F" : "#fff", fontSize: 13, fontWeight: 700, cursor: busy ? "default" : "pointer", fontFamily: "inherit" }}>{busy ? "Sending…" : "Send request"}</button>
                </div>
            </div>
        </div>
    );
}

function PaymentsPage() {
    const { t } = useTheme();
    const toast = useToast();
    const [summary, setSummary] = useState(null);
    const [payments, setPayments] = useState([]);
    const [cases, setCases] = useState([]);
    const [engagements, setEngagements] = useState(null);   // null = not read yet (2026-12-09)
    const [engagementsError, setEngagementsError] = useState(false);
    const [showModal, setShowModal] = useState(false);
    const [loading, setLoading] = useState(true);

    const load = async () => {
        const [s, p] = await Promise.all([paymentSummary(), listPayments()]);
        if (s.data) setSummary(s.data);
        if (Array.isArray(p.data)) setPayments(p.data);
        setLoading(false);
    };

    // Withdraw an unpaid fee (2026-12-09); the client is told.
    const cancelFee = async (p) => {
        const reason = window.prompt(`Withdraw the fee of PKR ${Number(p.amount).toLocaleString()}? The client is told nothing is owed for it.\n\nOptional: why`);
        if (reason === null) return;
        const { error } = await cancelFeeRequest(p.id, reason.trim() || null);
        if (error) { toast.show("❌ " + (error.message || "Could not cancel the fee"), "error", 3500); return; }
        toast.show("Fee withdrawn — the client was told.", "success", 2500);
        load();
    };

    useEffect(() => {
        load();
        // Every case (2026-12-09: only the first 50 were offered), and not
        // walk-in cases: there is no client account to bill.
        Promise.resolve().then(() => listAllCases(listCases)).then(res => {
            const rows = Array.isArray(res?.data?.items) ? res.data.items : [];
            setCases(rows.filter(c => !c.walk_in && c.client_id && !["closed", "dismissed"].includes(c.status)));
        }).catch(() => {});
        listEngagements().then(({ data, error }) => {
            if (error || !Array.isArray(data)) setEngagementsError(true);
            else setEngagements(data);
        }).catch(() => setEngagementsError(true));
    }, []);

    return (
        <div style={{ maxWidth: 860 }}>
            <div className="fade-up" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
                <div>
                    <div className="serif" style={{ fontSize: 22, fontWeight: 700, color: t.text }}>Payments</div>
                    <div style={{ fontSize: 13, color: t.textMuted, marginTop: 3 }}>Collect appearance (peshi) and professional fees from your clients</div>
                </div>
                <button onClick={() => setShowModal(true)} style={{ padding: "0 18px", height: 42, borderRadius: 10, border: "none", background: t.primary, color: t.mode === "dark" ? "#111B1F" : "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>+ Raise fee</button>
            </div>

            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
                <Tile t={t} label="Received" value={summary?.earned} accent="#10b981" />
                <Tile t={t} label="Net (after fee)" value={summary?.net} />
                <Tile t={t} label="Awaiting" value={summary?.pending} accent="#f59e0b" />
            </div>

            <div style={{ background: t.card, border: `1px solid ${t.border}`, borderRadius: 14, padding: 8 }}>
                {loading && <div style={{ padding: 20, fontSize: 13, color: t.textMuted }}>Loading…</div>}
                {!loading && payments.length === 0 && (
                    <div style={{ padding: 24, textAlign: "center", fontSize: 13, color: t.textMuted }}>
                        No fee requests yet. Click <b>Raise fee</b> to bill a client for a hearing or your professional fee.
                    </div>
                )}
                {payments.map(p => (
                    <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 12px", borderBottom: `1px solid ${t.border}`, flexWrap: "wrap" }}>
                        <div style={{ flex: 1, minWidth: 200 }}>
                            <div style={{ fontSize: 13.5, fontWeight: 700, color: t.text }}>
                                PKR {Number(p.amount).toLocaleString()}
                                <span style={{ fontSize: 11, fontWeight: 500, color: t.textMuted }}> · {p.purpose === "peshi_fee" ? "Peshi" : "Professional"}</span>
                            </div>
                            <div style={{ fontSize: 11.5, color: t.textMuted, marginTop: 2 }}>
                                {(p.case_snapshot?.title) || "—"} · {p.payer_snapshot?.name || "Client"}
                                {/* When (2026-12-09): rows had no date at all. */}
                                {(p.paid_at || p.created_at) && ` · ${p.paid_at ? "paid" : "asked"} ${formatPkt(p.paid_at || p.created_at, { day: "numeric", month: "short", year: "numeric" })}`}
                                {p.status === "paid" && <span style={{ color: "#10b981" }}> · net PKR {Number(p.net_to_payee).toLocaleString()}</span>}
                            </div>
                        </div>
                        <StatusChip status={p.status} />
                        {["created", "failed", "expired"].includes(p.status) && (
                            <button data-cancel-fee={p.id} onClick={() => cancelFee(p)}
                                style={{ fontSize: 11, fontWeight: 700, color: "#E5534B", border: "1px solid #E5534B55", borderRadius: 8, padding: "5px 10px", background: "transparent", cursor: "pointer" }}>Cancel</button>
                        )}
                        {p.status === "paid" && (
                            <button onClick={async () => {
                                // Said, not swallowed (2026-12-09).
                                const res = await downloadReceipt(p.id, `receipt-${p.id}.pdf`);
                                if (res?.error) toast.show("❌ " + (typeof res.error === "string" ? res.error : (res.error.message || "Could not download the receipt")), "error", 3500);
                            }} style={{ fontSize: 11, fontWeight: 700, color: t.primary, border: `1px solid ${t.primary}40`, borderRadius: 8, padding: "5px 10px", background: "transparent", cursor: "pointer", fontFamily: "inherit" }}>Receipt ↓</button>
                        )}
                    </div>
                ))}
            </div>

            {showModal && (
                <RaiseFeeModal t={t} cases={cases} engagements={engagements}
                    engagementsError={engagementsError} onClose={() => setShowModal(false)}
                    onDone={() => { setShowModal(false); load(); }} />
            )}
        </div>
    );
}

export { PaymentsPage, RaiseFeeModal, StatusChip, billableEngagementFor };
