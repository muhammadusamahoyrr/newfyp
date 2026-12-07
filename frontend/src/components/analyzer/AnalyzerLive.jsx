'use client';
/* Document analyzer — the REAL flow, shown only when the server offers it.
 *
 * DocsAnalyzer asks GET /documents/analyses/attestation first; only a 200
 * renders this screen. Off (404) or unsafe (503) keeps the fictional
 * demonstration, unchanged.
 *
 * What this version does, and says so: it reads and maps a document, then
 * runs GENERAL drafting checks (labelled "General document review" -- none
 * is a legal requirement). A legal checklist runs only once a qualified
 * lawyer has approved its exact text; until then the report says it exists
 * and was not run. AI drafting notes, when the server produced them, sit in
 * their own Summary / Risks / Obligations tabs, labelled as general drafting
 * attention items (no law applied, not legal advice), with their state --
 * complete, partial, failed or unavailable -- always said.
 *
 * Demo data only: the server's own warning is shown, the file picker stays
 * disabled until the user ticks the confirmation, and the confirmation is
 * sent as headers the server checks before it accepts the file.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/components/shared/ui/theme.js";
import { Btn, Card, Icon, Label } from "@/components/lawyer/ui.jsx";
import DraftingReview from "@/components/analyzer/DraftingReview.jsx";
import MaskingNote from "@/components/analyzer/MaskingNote.jsx";
import PiiConfirmation, { PII_REVIEW_REASONS } from "@/components/analyzer/PiiConfirmation.jsx";
import ProcessingReceipt from "@/components/analyzer/ProcessingReceipt.jsx";
import {
    cancelAnalysisRun, confirmAnalysisDocument, confirmAnalysisOcr, confirmAnalysisTerms,
    createAnalysis, deleteAnalysis, getAnalysisReport, getAnalysisRun, getAnalysisText,
    idempotencyKey, listAnalyses,
} from "@/lib/api.js";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ACCEPT = ".pdf,.docx,.jpg,.jpeg,.png";
const ACCEPTED_EXT = /\.(pdf|docx|jpe?g|png)$/i;
export const POLL_MS = 2000;
/* A run made by the drafting-question engine opens the INTERNAL review. */
export const HYPOTHESIS_ENGINE = "ai-hypothesis.1";

export const STAGE_LABEL = {
    queued_extract: "Waiting to read the document",
    extracting: "Reading the document",
    needs_ocr_confirmation: "Check the scanned text",
    queued_segmentation: "Waiting to map the document",
    segmenting: "Mapping clauses and sentences",
    needs_document_confirmation: "Confirm what this document is",
    queued_terms: "Waiting to find key terms",
    extracting_terms: "Finding key terms",
    needs_terms_confirmation: "Confirm the key terms",
    queued_analysis: "Waiting to check the document",
    analyzing: "Checking the document",
    queued_ai_report: "Waiting to prepare AI drafting notes",
    ai_reporting: "Preparing AI drafting notes",
    queued_hypothesis_scan: "Waiting to run the drafting questions",
    hypothesis_scanning: "Running the drafting questions",
    queued_hypothesis_review: "Waiting for the AI review signal",
    hypothesis_reviewing: "Preparing the AI review signal",
    done: "Checked",
    failed: "Could not be read",
    cancelled: "Cancelled",
    superseded: "Replaced by a newer version",
};

/* Statuses where the server is working and the screen should keep asking. */
const WORKING = new Set(["queued_extract", "extracting", "queued_segmentation", "segmenting",
    "queued_terms", "extracting_terms", "queued_analysis", "analyzing", "queued_ai_report", "ai_reporting",
    "queued_hypothesis_scan", "hypothesis_scanning", "queued_hypothesis_review", "hypothesis_reviewing"]);
const OPEN = new Set([...WORKING, "needs_ocr_confirmation", "needs_document_confirmation",
    "needs_terms_confirmation"]);
export const shouldPoll = status => WORKING.has(status);

export const ERROR_TEXT = {
    too_many_pages: "The document has more than 40 pages, which this version cannot read.",
    text_too_long: "The document's text is longer than this version can read.",
    no_readable_text: "No readable text was found. Scanned pages need OCR, and Urdu is not supported yet.",
    timeout: "Reading the document took too long and was stopped.",
    encrypted: "The PDF is password-protected.",
    page_map_unavailable: "The pages of this document could not be mapped reliably.",
    text_not_confirmed: "The scanned text was not confirmed.",
    internal_error: "Something went wrong while reading the document.",
    playbook_invalid: "A checklist could not be loaded, so the document was not checked.",
    security_scan_mismatch: "The security check did not match this document's text, so it was not checked.",
};

/* How each result is worded. Never "missing": a check that found nothing
 * says the reader did not locate it, not that the document lacks it. */
export const RESULT_TEXT = {
    present: "Found",
    not_located: "Not located automatically",
    unable_to_determine: "Could not check",
    not_applicable: "Does not apply",
};
const PACK_STATUS_TEXT = {
    awaiting_approval: "Pending qualified lawyer validation. A legal checklist for this kind of document exists but has not been approved by a qualified lawyer yet, so it was not run.",
    unable_to_determine: "Whether a legal checklist applies could not be decided from what you confirmed.",
};
export const errorText = code => ERROR_TEXT[code] || "The document could not be read.";

const TERM_LABEL = {
    term_months: "Length of the tenancy (months)",
    rent_period: "Rent is paid",
    tenancy_year_to_year: "Continues from year to year",
    rent_amount: "Rent amount (PKR)",
    security_deposit: "Security deposit (PKR)",
    landlord_notice_days: "Landlord's notice (days)",
    nda_mutual: "Both parties share confidential information (mutual)",
    confidentiality_years: "Confidentiality lasts (years)",
    non_compete: "Contains a non-compete",
    non_compete_months: "Non-compete lasts (months)",
    probation_months: "Probation (months)",
    notice_days: "Notice to end employment (days)",
    salary_amount: "Salary (PKR)",
};
/* True/false terms: "Other" accepts yes / no. */
const BOOLEAN_TERMS = new Set(["tenancy_year_to_year", "nda_mutual", "non_compete"]);
const DOCUMENT_TYPE_OPTIONS = [
    ["tenancy", "Tenancy / rent agreement"],
    ["nda", "Non-disclosure agreement (NDA)"],
    ["employment", "Employment agreement / offer letter"],
    ["other", "Something else"],
];

/* A file the server would refuse anyway is refused here first, with the same reason. */
export function checkFile(file) {
    if (!file) return "Choose a file.";
    if (!ACCEPTED_EXT.test(file.name || "")) return "Only PDF, DOCX, JPG and PNG files are accepted.";
    if (file.size > MAX_UPLOAD_BYTES) return "The file is larger than 10 MB.";
    if (file.size === 0) return "The file is empty.";
    return null;
}

const msgOf = (error, fallback) => error?.message || fallback;

function Evidence({ t, items }) {
    if (!items?.length) return <div style={{ fontSize: 12.5, color: t.textMuted }}>No sentence states this.</div>;
    return (
        <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13, color: t.textMuted }}>
            {items.map(e => <li key={e.sentence_id}><q data-evidence>{e.text}</q></li>)}
        </ul>
    );
}

/* ── the canonical-text viewer ───────────────────────────────────────────── */

function TextViewer({ t, runId }) {
    const [doc, setDoc] = useState(null);
    const [issue, setIssue] = useState(null);
    useEffect(() => {
        let live = true;
        getAnalysisText(runId).then(r => {
            if (!live) return;
            if (r.error) setIssue(msgOf(r.error, "The text could not be loaded."));
            else setDoc(r.data);
        });
        return () => { live = false; };
    }, [runId]);
    if (issue) return <div role="alert" style={{ color: t.danger || "#c0392b" }}>{issue}</div>;
    if (!doc) return <div style={{ color: t.textMuted }}>Loading the text…</div>;
    return (
        <section data-text-viewer aria-label="Document text">
            <div style={{ fontSize: 12.5, color: t.textMuted, marginBottom: 8 }}>
                {doc.clauses.length} clauses · {doc.sentences.length} sentences ·
                {doc.text_version.page_map_available ? " page numbers available" : " no page numbers"}
                {doc.text_version.corrected ? " · includes your corrections" : ""}
            </div>
            <div data-lenis-prevent style={{ maxHeight: 420, overflowY: "auto", padding: 14, borderRadius: 10,
                background: t.inputBg, border: `1px solid ${t.border}`, whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.7 }}>
                {doc.clauses.map(c => (
                    <div key={c.clause_id} data-clause={c.clause_id} style={{ marginBottom: 8 }}>
                        {doc.text.slice(c.start, c.end)}
                    </div>
                ))}
            </div>
        </section>
    );
}

/* ── the AI drafting notes ───────────────────────────────────────────────── */
/* The model's items are a separate layer from the checks: labelled as such,
 * never law, and their state is always said -- a failure must never look
 * like "no risks found". Evidence is the server's cut of the frozen text. */

export const AI_LABELS = ["General drafting attention item", "No law applied", "Not legal advice"];
export const AI_UNAVAILABLE_TEXT = {
    ai_disabled: "AI drafting notes are switched off on this server.",
    ai_not_ready: "AI drafting notes are not configured safely on this server, so they were not run.",
    not_synthetic: "AI drafting notes run only on documents confirmed as synthetic.",
    not_recorded: "This analysis was made before AI drafting notes existed.",
    no_confirmed_text: "AI drafting notes need the confirmed text, which was not available.",
    text_integrity: "The stored text did not match its fingerprint, so it was not sent to the AI.",
    security_scan_not_recorded: "This analysis was made before the security check for embedded instructions "
        + "existed, so it was not sent to the AI. Start a new analysis to have it checked.",
    security_scan_mismatch: "The security check did not match this document's text, so it was not sent to the AI.",
    pii_confirmation_required: "Some names or addresses could not be masked with confidence, so nothing was sent "
        + "to the AI. Review them below before anything is sent.",
    pii_review_required: "Nothing is sent to the AI until you review the exact masked request below.",
    pii_review_outdated: "The request changed after your review, so nothing was sent. Review it again below.",
    pii_leak_guard: "The final request still looked like it held personal details, so nothing was sent.",
};
const SEVERITY_TEXT = { low: "Low", medium: "Medium", high: "High" };
const TAB_EMPTY = {
    summary_points: "The AI returned no summary points for this document.",
    model_risks: "The AI returned no drafting attention items for this document.",
    obligations: "The AI returned no obligations for this document.",
};

function AiEvidence({ t, items }) {
    return (
        <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13, color: t.textMuted }}>
            {items.map(e => (
                <li key={e.sentence_id}>
                    {e.integrity === "ok"
                        ? <q data-evidence>{e.text}</q>
                        : <span data-evidence-withheld>Evidence withheld: the document text no longer matches what was analysed.</span>}
                </li>
            ))}
        </ul>
    );
}

function AiNotice({ t, ai }) {
    if (ai.status === "failed") {
        return (
            <Card role="alert" data-ai-status="failed" style={{ padding: 12, fontSize: 13.5 }}>
                <b>AI drafting notes could not be produced</b> ({ai.error_code}). This is not the same as
                finding no issues: nothing was checked by the AI.
            </Card>
        );
    }
    if (ai.status === "unavailable") {
        return (
            <Card role="note" data-ai-status="unavailable" style={{ padding: 12, fontSize: 13.5 }}>
                {AI_UNAVAILABLE_TEXT[ai.reason] || "AI drafting notes are not available for this document."}
            </Card>
        );
    }
    return (
        <Card role="note" data-ai-status={ai.status} style={{ padding: 12, fontSize: 13 }}>
            {ai.simulated && (
                <div role="alert" data-ai-simulated style={{ fontWeight: 800, fontSize: 14, marginBottom: 6 }}>
                    {ai.simulation_label || "Simulated AI response — demo mode"}
                    <div style={{ fontWeight: 400, fontSize: 12.5 }}>
                        No AI model produced these items: an offline simulation answered the exact request you
                        approved, so the demo runs without any external service. They are placeholders, not analysis.
                    </div>
                </div>
            )}
            <div data-ai-labels style={{ fontSize: 12, color: t.textMuted }}>{AI_LABELS.join(" · ")}</div>
            <div style={{ marginTop: 4 }}>{ai.notice}</div>
            {ai.status === "partial" && (
                <div data-ai-partial style={{ marginTop: 4 }}>
                    {ai.dropped?.count} AI item(s) were removed because they could not be checked against the document.
                </div>
            )}
            <div data-ai-provenance style={{ fontSize: 12, color: t.textMuted, marginTop: 4 }}>
                {ai.provider} · {ai.model} · prompt {ai.prompt_version} · schema {ai.schema_version}
            </div>
            <MaskingNote t={t} pii={ai.pii} evaluation={ai.evaluation} />
        </Card>
    );
}

/* The SERVER's embedded-instruction notice. It names clauses, sentences and
 * reason categories only -- never the flagged text, which may carry an
 * attacker's words. Shown to everyone who sees the report. */
export function SecurityNotice({ t, security }) {
    if (!security) return null;
    if (security.status === "not_recorded") {
        return (
            <Card role="note" data-security="not_recorded" style={{ padding: 12, fontSize: 13.5 }}>
                {security.message}
            </Card>
        );
    }
    const n = security.notice;
    if (!n) return null;
    return (
        <Card role="alert" data-security="embedded_instruction" aria-label="Security notice"
            style={{ padding: 12, fontSize: 14, borderColor: t.danger || "#c0392b" }}>
            <div style={{ fontWeight: 700 }}>Security notice (system check, not AI)</div>
            <p style={{ margin: "4px 0" }}>{n.message}</p>
            <div data-security-where style={{ fontSize: 13 }}>
                Where: clause {n.clause_ids.join(", ")} · sentence {n.sentence_ids.join(", ")}
            </div>
            <ul data-security-reasons style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13 }}>
                {n.reason_text.map(r => <li key={r}>{r}</li>)}
            </ul>
        </Card>
    );
}

function AiItem({ t, kind, item, simulated }) {
    return (
        <Card data-ai-item={kind} style={{ padding: 12, marginBottom: 8 }}>
            {simulated && <div data-ai-item-simulated style={{ fontSize: 11.5, fontWeight: 700 }}>Simulated — demo mode</div>}
            {kind === "model_risks" && (
                <>
                    <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                        <b style={{ flex: 1 }}>{item.title}</b>
                        <span data-severity={item.severity}>{SEVERITY_TEXT[item.severity]}</span>
                    </div>
                    <div style={{ fontSize: 13 }}>{item.explanation}</div>
                    <div style={{ fontSize: 12.5, color: t.textMuted }}>Why {SEVERITY_TEXT[item.severity]?.toLowerCase()}: {item.severity_reason}</div>
                </>
            )}
            {kind === "obligations" && (
                <>
                    <div><b data-party>{item.party}</b>: {item.action}</div>
                    <div data-deadline style={{ fontSize: 12.5, color: t.textMuted }}>
                        {item.deadline_status === "stated" ? `Deadline: ${item.deadline}` : "No deadline stated in the document"}
                    </div>
                    {item.condition && <div style={{ fontSize: 12.5, color: t.textMuted }}>Condition: {item.condition}</div>}
                </>
            )}
            {kind === "summary_points" && <div style={{ fontSize: 13.5 }}>{item.point}</div>}
            <div style={{ fontSize: 12, color: t.textMuted, margin: "4px 0" }}>{AI_LABELS.join(" · ")}</div>
            <AiEvidence t={t} items={item.evidence} />
        </Card>
    );
}

const TYPE_NAME = { tenancy: "tenancy", nda: "non-disclosure", employment: "employment" };

/* How the AI layer was evaluated for this document's type -- from the
 * server's frozen record, never assumed. */
export function evaluationText(evaluation) {
    const e = evaluation || { status: "record_unavailable" };
    const kind = TYPE_NAME[e.document_type] || "this kind of";
    const status = {
        not_yet_evaluated: `Not yet evaluated: AI drafting notes for ${kind} documents have not been measured on the evaluation set.`,
        evaluated: `Evaluated on ${e.evaluated_at} with ${e.model}.`,
        not_in_evaluation_dataset: "Not evaluated: this kind of document is not in the evaluation set.",
        record_unavailable: "The evaluation record could not be read, so how well these notes work is unknown.",
        simulated_response: "Not applicable: this is a simulated demo response. No AI model produced it, so no model evaluation applies.",
    }[e.status] || "How well these notes work is unknown.";
    const labels = {
        developer_only: "Evaluation labels were written by the developer and have not been reviewed by a lawyer.",
        lawyer_reviewed: "Evaluation labels were reviewed by a qualified lawyer.",
    }[e.label_review];
    // Evaluated is not approved: say which, so a measurement never reads as an endorsement.
    const decision = e.status === "evaluated" && e.quality_decision && e.quality_decision !== "approved"
        ? `This model is not approved for use${DECISION_REASON_TEXT[e.decision_reason]
            ? `: ${DECISION_REASON_TEXT[e.decision_reason]}` : ""}.`
        : "";
    return [status, labels, decision].filter(Boolean).join(" ");
}

export const DECISION_REASON_TEXT = {
    risk_precision_below_threshold: "too many of the drafting risks it proposes are not real issues",
};

function AiTab({ t, report, kind }) {
    const ai = report.ai || { status: "unavailable", reason: "not_recorded" };
    const items = report[kind] || [];
    const usable = ai.status === "complete" || ai.status === "partial";
    return (
        <div data-ai-tab={kind} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div role="note" data-ai-evaluation={ai.evaluation?.status || "record_unavailable"}
                style={{ fontSize: 12.5, color: t.textMuted }}>
                {evaluationText(ai.evaluation)}
            </div>
            <AiNotice t={t} ai={ai} />
            {usable && items.map(item => <AiItem key={item.fingerprint} t={t} kind={kind} item={item} simulated={Boolean(ai.simulated)} />)}
            {usable && items.length === 0 && <div data-ai-empty style={{ fontSize: 13, color: t.textMuted }}>{TAB_EMPTY[kind]}</div>}
        </div>
    );
}

const REPORT_TABS = [["checks", "Checks"], ["summary_points", "Summary"], ["model_risks", "Risks"],
    ["obligations", "Obligations"]];

/* ── the report ──────────────────────────────────────────────────────────── */

function ReportView({ t, runId, onChanged }) {
    const [report, setReport] = useState(null);
    const [issue, setIssue] = useState(null);
    const [tab, setTab] = useState("checks");
    useEffect(() => {
        let live = true;
        getAnalysisReport(runId).then(r => {
            if (!live) return;
            if (r.error) setIssue(msgOf(r.error, "The report could not be loaded."));
            else setReport(r.data);
        });
        return () => { live = false; };
    }, [runId]);
    if (issue) return <div role="alert">{issue}</div>;
    if (!report) return <div style={{ color: t.textMuted }}>Loading the report…</div>;
    const shown = report.legal_checks.filter(f => f.check_result !== "not_applicable");
    const groups = ["general_review", "legal_playbook"]
        .map(scope => [scope, shown.filter(f => f.scope === scope)])
        .filter(([, items]) => items.length);
    const notices = report.packs.filter(p => PACK_STATUS_TEXT[p.status]);
    return (
        <section data-report aria-label="Report" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {PII_REVIEW_REASONS.has(report.ai?.reason) && (
                <PiiConfirmation t={t} runId={runId} onQueued={onChanged} />
            )}
            <SecurityNotice t={t} security={report.security} />
            <div role="tablist" aria-label="Report sections" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {REPORT_TABS.map(([key, label]) => (
                    <button key={key} type="button" role="tab" data-tab={key} aria-selected={tab === key}
                        onClick={() => setTab(key)} style={{ padding: "6px 12px", borderRadius: 8, cursor: "pointer",
                            border: `1px solid ${t.border}`, background: tab === key ? t.inputBg : "transparent",
                            color: "inherit", fontWeight: tab === key ? 700 : 400 }}>
                        {label}
                    </button>
                ))}
            </div>
            {tab !== "checks" && <AiTab t={t} report={report} kind={tab} />}
            {tab === "checks" && notices.map(p => (
                <Card key={p.pack_id} role="note" data-pack-status={p.status} style={{ padding: 12, fontSize: 13.5 }}>
                    <b>{p.title}:</b> {PACK_STATUS_TEXT[p.status]}
                </Card>
            ))}
            {tab === "checks" && groups.map(([scope, items]) => (
                <div key={scope} data-scope={scope}>
                    <div style={{ fontSize: 13, color: t.textMuted, marginBottom: 6 }}>{report.scope_notice[scope]}</div>
                    {items.map(f => (
                        <Card key={`${f.pack_id}.${f.check_id}`} data-finding={f.check_id} style={{ padding: 12, marginBottom: 8 }}>
                            <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                                <b style={{ flex: 1 }}>{f.title}</b>
                                <span data-result>{f.kind === "reminder" ? "Reminder" : RESULT_TEXT[f.check_result]}</span>
                            </div>
                            <div style={{ fontSize: 12, color: t.textMuted, margin: "4px 0" }}>{f.labels.join(" · ")}</div>
                            <div style={{ fontSize: 13 }}>{f.why}</div>
                            {f.reason && <div style={{ fontSize: 12.5, color: t.textMuted }}>{f.reason}</div>}
                            {f.authority?.length > 0 && (
                                <div data-authority style={{ fontSize: 12.5, color: t.textMuted }}>
                                    Cites: {f.authority.map(x => `${x.statute}, s.${x.section}`).join("; ")}
                                </div>
                            )}
                            {f.authority?.some(x => x.located && x.source?.url) && (
                                <div style={{ fontSize: 12, color: t.textMuted }}>
                                    {f.authority.filter(x => x.located && x.source?.url).map(x => (
                                        <div key={`${x.statute}.${x.section}`} data-source>
                                            Official text of s.{x.section}:{" "}
                                            <a href={x.source.url} target="_blank" rel="noopener noreferrer">
                                                {x.source.publisher}, p.{x.pages.join(", ")}
                                            </a>{" "}(read {x.source.retrieved})
                                        </div>
                                    ))}
                                </div>
                            )}
                            {f.evidence.length > 0 && <Evidence t={t} items={f.evidence} />}
                        </Card>
                    ))}
                </div>
            ))}
        </section>
    );
}

/* ── one run ─────────────────────────────────────────────────────────────── */

function OcrStep({ t, run, onDone }) {
    const review = run.ocr_review;
    const [text, setText] = useState(review.text);
    const [busy, setBusy] = useState(false);
    const [issue, setIssue] = useState(null);
    const submit = async corrected => {
        setBusy(true); setIssue(null);
        const r = await confirmAnalysisOcr(run.id, run.state_version, corrected ? text : null);
        setBusy(false);
        if (r.error) setIssue(msgOf(r.error, "Could not save the text."));
        else onDone();
    };
    const ocrPages = review.pages.filter(p => p.origin === "ocr").map(p => p.page);
    return (
        <Card style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{review.notice}</div>
            {ocrPages.length > 0 && <div style={{ fontSize: 13, color: t.textMuted }}>Read from an image: page {ocrPages.join(", ")}.</div>}
            <label htmlFor="an-ocr" style={{ position: "absolute", left: -9999 }}>Document text</label>
            <textarea id="an-ocr" data-lenis-prevent rows={12} value={text} onChange={e => setText(e.target.value)}
                style={{ width: "100%", boxSizing: "border-box", borderRadius: 10, padding: 12, fontSize: 14,
                    border: `1px solid ${t.border}`, background: t.inputBg, color: t.text }} />
            {issue && <div role="alert" style={{ color: t.danger || "#c0392b", fontSize: 13 }}>{issue}</div>}
            <div style={{ display: "flex", gap: 8 }}>
                <Btn kind="primary" disabled={busy || text === review.text} onClick={() => submit(true)}>Save corrected text</Btn>
                <Btn disabled={busy} onClick={() => submit(false)}>The text is correct</Btn>
            </div>
        </Card>
    );
}

function DocumentStep({ t, run, onDone }) {
    const review = run.document_review;
    const proposed = review.document_type.value;
    const [docType, setDocType] = useState(DOCUMENT_TYPE_OPTIONS.some(([v]) => v === proposed) ? proposed : "other");
    const [province, setProvince] = useState(review.jurisdiction.value === "punjab" ? "punjab" : "other");
    const [busy, setBusy] = useState(false);
    const [issue, setIssue] = useState(null);
    const submit = async () => {
        setBusy(true); setIssue(null);
        const r = await confirmAnalysisDocument(run.id, run.state_version, docType, province);
        setBusy(false);
        if (r.error) setIssue(msgOf(r.error, "Could not save."));
        else onDone();
    };
    const select = { height: 38, borderRadius: 9, padding: "0 8px", border: `1px solid ${t.border}`, background: t.inputBg, color: t.text };
    return (
        <Card style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
                <Label>Document type</Label>
                <select aria-label="Document type" value={docType} onChange={e => setDocType(e.target.value)} style={select}>
                    {DOCUMENT_TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <Evidence t={t} items={review.document_type.evidence} />
            </div>
            <div>
                <Label>Province</Label>
                <select aria-label="Province" value={province} onChange={e => setProvince(e.target.value)} style={select}>
                    <option value="punjab">Punjab</option>
                    <option value="other">Elsewhere / not sure</option>
                </select>
                <Evidence t={t} items={review.jurisdiction.evidence} />
            </div>
            {issue && <div role="alert" style={{ color: t.danger || "#c0392b", fontSize: 13 }}>{issue}</div>}
            <Btn kind="primary" disabled={busy} onClick={submit}>Confirm</Btn>
        </Card>
    );
}

function TermsStep({ t, run, onDone }) {
    const review = run.terms_review;
    const terms = Object.keys(review.candidates);
    const decisive = review.decisive || [];        // the server says which terms must be answered
    const [answers, setAnswers] = useState(() => Object.fromEntries(terms.map(term => {
        const first = review.candidates[term][0];
        return [term, first ? { choice: "0" } : { choice: "none" }];
    })));
    const [busy, setBusy] = useState(false);
    const [issue, setIssue] = useState(null);
    const set = (term, patch) => setAnswers(a => ({ ...a, [term]: { ...a[term], ...patch } }));
    const valueOf = term => {
        const a = answers[term];
        if (a.choice === "none") return { value: null, sentence_ids: [] };
        if (a.choice === "own") {
            const raw = (a.own || "").trim();
            if (term === "rent_period") return { value: raw || null, sentence_ids: [] };
            if (BOOLEAN_TERMS.has(term)) return { value: raw === "yes" ? true : raw === "no" ? false : null, sentence_ids: [] };
            return { value: raw === "" ? null : Number(raw), sentence_ids: [] };
        }
        const c = review.candidates[term][Number(a.choice)];
        return { value: c.value, sentence_ids: c.evidence.map(e => e.sentence_id) };
    };
    const submit = async () => {
        setBusy(true); setIssue(null);
        const payload = Object.fromEntries(terms.filter(term => decisive.includes(term) || answers[term].choice !== "none")
            .map(term => [term, valueOf(term)]));
        const r = await confirmAnalysisTerms(run.id, run.state_version, payload);
        setBusy(false);
        if (r.error) setIssue(msgOf(r.error, "Could not save the terms."));
        else onDone();
    };
    return (
        <Card style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontSize: 13, color: t.textMuted }}>These decide which checks apply later. Pick what the document says, or "Not stated".</div>
            {terms.map(term => (
                <fieldset key={term} data-term={term} style={{ border: `1px solid ${t.border}`, borderRadius: 10, padding: 12 }}>
                    <legend style={{ fontSize: 13.5, fontWeight: 600 }}>{TERM_LABEL[term] || term}{decisive.includes(term) ? " *" : ""}</legend>
                    {review.candidates[term].map((c, i) => (
                        <label key={i} style={{ display: "block", fontSize: 13.5, margin: "4px 0" }}>
                            <input type="radio" name={term} checked={answers[term].choice === String(i)} onChange={() => set(term, { choice: String(i) })} />
                            {" "}{String(c.value)}
                            <Evidence t={t} items={c.evidence} />
                        </label>
                    ))}
                    <label style={{ display: "block", fontSize: 13.5 }}>
                        <input type="radio" name={term} checked={answers[term].choice === "none"} onChange={() => set(term, { choice: "none" })} /> Not stated
                    </label>
                    <label style={{ display: "block", fontSize: 13.5 }}>
                        <input type="radio" name={term} checked={answers[term].choice === "own"} onChange={() => set(term, { choice: "own" })} /> Other:{" "}
                        <input aria-label={`${TERM_LABEL[term] || term}: other value`} value={answers[term].own || ""}
                            onChange={e => set(term, { choice: "own", own: e.target.value })} style={{ width: 140 }} />
                    </label>
                </fieldset>
            ))}
            {issue && <div role="alert" style={{ color: t.danger || "#c0392b", fontSize: 13 }}>{issue}</div>}
            <Btn kind="primary" disabled={busy} onClick={submit}>Confirm the terms</Btn>
        </Card>
    );
}

function RunView({ t, runId, onBack }) {
    const [run, setRun] = useState(null);
    const [issue, setIssue] = useState(null);
    const [tick, setTick] = useState(0);
    const reload = useCallback(() => setTick(n => n + 1), []);

    useEffect(() => {
        let live = true;
        let timer = null;
        const poll = async () => {
            const r = await getAnalysisRun(runId);
            if (!live) return;
            if (r.error) { setIssue(msgOf(r.error, "This analysis could not be loaded.")); return; }
            setIssue(null);
            setRun(r.data);
            if (shouldPoll(r.data.status)) timer = setTimeout(poll, POLL_MS);
        };
        poll();
        return () => { live = false; if (timer) clearTimeout(timer); };
    }, [runId, tick]);

    const cancel = async () => {
        const r = await cancelAnalysisRun(runId);
        if (r.error) setIssue(msgOf(r.error, "Could not cancel."));
        reload();
    };

    if (issue && !run) return <div role="alert">{issue}</div>;
    if (!run) return <div style={{ color: t.textMuted }}>Loading…</div>;
    const status = run.status;
    return (
        <div data-run-view data-status={status} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <Btn onClick={onBack}>← All analyses</Btn>
                <div role="status" aria-live="polite" style={{ fontSize: 16, fontWeight: 700, flex: 1 }}>{STAGE_LABEL[status] || status}</div>
                {OPEN.has(status) && status !== "queued_analysis" && <Btn onClick={cancel}>Cancel</Btn>}
            </div>
            {issue && <div role="alert" style={{ color: t.danger || "#c0392b", fontSize: 13 }}>{issue}</div>}
            {shouldPoll(status) && <div style={{ fontSize: 13, color: t.textMuted }}>This page updates by itself.</div>}
            {status === "needs_ocr_confirmation" && <OcrStep t={t} run={run} onDone={reload} />}
            {status === "needs_document_confirmation" && <DocumentStep t={t} run={run} onDone={reload} />}
            {status === "needs_terms_confirmation" && <TermsStep t={t} run={run} onDone={reload} />}
            {status === "done" && run.engine === HYPOTHESIS_ENGINE && <DraftingReview t={t} runId={runId} onChanged={reload} />}
            {status === "done" && run.engine !== HYPOTHESIS_ENGINE && (
                <>
                    <ReportView t={t} runId={runId} onChanged={reload} />
                    <ProcessingReceipt t={t} runId={runId} />
                    <TextViewer t={t} runId={runId} />
                </>
            )}
            {status === "failed" && <Card role="alert" style={{ padding: 14 }}>{errorText(run.error_code)}</Card>}
        </div>
    );
}

/* ── home: warning, upload, history ──────────────────────────────────────── */

export default function AnalyzerLive({ attestation, onShowDemo, onBack }) {
    const t = useT();
    const fileRef = useRef(null);
    const [attested, setAttested] = useState(false);
    const [file, setFile] = useState(null);
    const [side, setSide] = useState("tenant");
    const [issue, setIssue] = useState(null);
    const [busy, setBusy] = useState(false);
    const [history, setHistory] = useState(null);
    const [openRun, setOpenRun] = useState(null);
    const keyRef = useRef(null);          // one key per chosen file: a retry reuses it

    const loadHistory = useCallback(async () => {
        const r = await listAnalyses();
        setHistory(r.error ? [] : (r.data?.items || []));
    }, []);
    useEffect(() => { loadHistory(); }, [loadHistory]);

    const choose = e => {
        const chosen = e.target.files?.[0] || null;
        const problem = checkFile(chosen);
        setIssue(problem);
        setFile(problem ? null : chosen);
        keyRef.current = problem ? null : idempotencyKey();
    };

    const upload = async () => {
        if (!attested || !file) return;
        setBusy(true); setIssue(null);
        const r = await createAnalysis(file, { side }, attestation.version, keyRef.current);
        setBusy(false);
        if (r.error) { setIssue(msgOf(r.error, "The upload failed.")); return; }
        setFile(null); keyRef.current = null;
        if (fileRef.current) fileRef.current.value = "";
        setOpenRun(r.data.run_id);
        loadHistory();
    };

    const remove = async item => {
        if (!window.confirm("Delete this analysis and its file? This cannot be undone.")) return;
        const r = await deleteAnalysis(item.id);
        if (r.error) { setIssue(msgOf(r.error, "Could not delete.")); return; }
        loadHistory();
    };

    if (openRun) {
        return (
            <div data-analyzer-run style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
                <div style={{ maxWidth: 1240, margin: "0 auto", padding: "22px clamp(16px,3.2vw,40px) 48px" }}>
                    <RunView t={t} runId={openRun} onBack={() => { setOpenRun(null); loadHistory(); }} />
                </div>
            </div>
        );
    }
    const step = (n, title, body) => (
        <div className="al-step">
            <span className="al-num" aria-hidden="true">{n}</span>
            <div><div className="al-step-t">{title}</div>{body}</div>
        </div>
    );
    return (
        <div data-analyzer-live>
            <style>{ANALYZER_HOME_CSS}</style>
            <div className="al-wrap">
                {onBack
                    ? <nav className="al-crumbs" aria-label="Breadcrumb"><button type="button" onClick={onBack}>Documents</button> / <b>Document analyzer</b></nav>
                    : <nav className="al-crumbs" aria-label="Breadcrumb">Documents / <b>Document analyzer</b></nav>}
                <header className="al-head">
                    <div>
                        <h1>Document <span className="al-acc">analyzer</span></h1>
                        <p>Read a synthetic test document: general drafting checks, plus a summary, risks and obligations when the AI notes are available.</p>
                    </div>
                    <button type="button" className="al-btn teal" onClick={onShowDemo}>View the fictional sample</button>
                </header>

                <div className="al-grid">
                    {/* Laid out after the approved analyzer design ("Upload a Legal Document"),
                        with the real limits; no drag & drop, which is not built. */}
                    <section data-upload-card className="al-card al-upload" aria-label="Read a document">
                        <div className="al-card-h"><h2>Read a document</h2><span className="al-tag">Demo</span></div>
                        {step(1, "Confirm it is a test document", (
                            <label className="al-attest">
                                <input type="checkbox" checked={attested} onChange={e => setAttested(e.target.checked)} data-attest />
                                <span>I confirm this document is synthetic (made up for testing) and contains no real client or confidential information.</span>
                            </label>
                        ))}
                        {step(2, "Choose the file", (
                            <div className="al-file">
                                <input ref={fileRef} type="file" accept={ACCEPT} disabled={!attested} onChange={choose}
                                    aria-label="Choose a synthetic document"
                                    style={{ position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden", pointerEvents: "none" }} />
                                <span className="al-ficon" aria-hidden="true">{Icon.upload}</span>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div data-chosen-file className={file ? "al-fname" : "al-fname none"}>{file ? file.name : "No file chosen"}</div>
                                    <div className="al-limits">PDF, DOCX, JPG or PNG · up to 10 MB · up to 40 pages · English only</div>
                                </div>
                                <button type="button" className="al-btn mint" disabled={!attested || busy}
                                    title={attested ? undefined : "Tick the confirmation first"}
                                    onClick={() => fileRef.current?.click()}>{file ? "Replace file" : "Select file"}</button>
                            </div>
                        ))}
                        {step(3, "Read it as", (
                            <div className="al-seg" role="radiogroup" aria-label="Your side">
                                {[["tenant", "Tenant"], ["landlord", "Landlord"], ["neutral", "Neutral"]].map(([value, label]) => (
                                    <button key={value} type="button" role="radio" data-side={value} aria-checked={side === value}
                                        onClick={() => setSide(value)}>{label}</button>
                                ))}
                            </div>
                        ))}
                        {issue && <div role="alert" className="al-issue">{issue}</div>}
                        <div className="al-foot">
                            <button type="button" className="al-btn mint big" disabled={!attested || !file || busy} onClick={upload}>
                                {busy ? "Uploading…" : "Read this document"}
                            </button>
                        </div>
                    </section>

                    <div className="al-side">
                        <div role="note" data-synthetic-warning className="al-note">
                            <span className="al-note-i" aria-hidden="true">!</span>
                            <div>
                                <b>Demo version</b>
                                <div style={{ marginTop: 4 }}>{attestation.text}</div>
                                <div className="al-note-sub">This version runs general drafting checks. Legal checklists run only after a qualified lawyer has approved them.</div>
                            </div>
                        </div>
                        <section className="al-card al-gets" aria-label="What the report holds">
                            <h2>What the report holds</h2>
                            <ul>
                                <li><b>Checks</b><span> · general drafting checks, none a legal requirement</span></li>
                                <li><b>Summary</b><span> · the main points</span></li>
                                <li><b>Risks</b><span> · each with why it matters</span></li>
                                <li><b>Obligations</b><span> · who must do what, and by when</span></li>
                            </ul>
                            <div className="al-faint">The summary, risks and obligations are AI drafting notes and appear only when they were produced. Analyses are kept for 7 days.</div>
                        </section>
                    </div>
                </div>

                <section aria-label="Your analyses" className="al-card al-hist">
                    <div className="al-hist-h">
                        <h2>Your analyses{history?.length ? <span className="al-count"> · {history.length}</span> : null}</h2>
                        <div className="al-faint">Kept for 7 days</div>
                    </div>
                    {history === null ? <div className="al-empty">Loading…</div>
                        : history.length === 0 ? (
                            <div className="al-empty" data-history-empty>
                                <b>No analyses yet</b>
                                Read a document above, or view the fictional sample to see a full report.
                            </div>
                        ) : (
                            <div className="al-rows">
                                <div className="al-row al-row-h" aria-hidden="true"><span>Document</span><span>Status</span><span /></div>
                                {history.map(item => (
                                    <div key={item.id} data-history-item className="al-row">
                                        <span className="al-doc">{item.file.display_name || "Document"}</span>
                                        <span className="al-status">{STAGE_LABEL[item.latest_run?.status] || "—"}</span>
                                        <span className="al-acts">
                                            {item.latest_run && <button type="button" className="al-btn teal sm" onClick={() => setOpenRun(item.latest_run.id)}>Open</button>}
                                            <button type="button" className="al-btn red sm" onClick={() => remove(item)}
                                                aria-label={`Delete ${item.file.display_name || "document"}`}>Delete</button>
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                </section>
            </div>
        </div>
    );
}

/* The home screen in the lawyer app's document palette (2026-12-03, option A
 * of the approved preview): breadcrumb, serif title, a three-step upload card
 * beside the demo notice, and the history as a table. Tokens (--bg, --surface,
 * --brand-solid ...) come from DRAFTING_TOKENS_CSS, which DocAnalyzerPage
 * scopes with [data-drafting-theme]; every button is filled. */
const ANALYZER_HOME_CSS = `[data-analyzer-live]{flex:1;min-height:0;overflow-y:auto;background:radial-gradient(900px 360px at 25% -80px,var(--glow),transparent 70%) no-repeat,var(--bg);color:var(--ink);font:15px/1.5 "Hanken Grotesk",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
[data-analyzer-live] *{box-sizing:border-box}
[data-analyzer-live] button,[data-analyzer-live] input{font:inherit}
[data-analyzer-live] :focus-visible{outline:2px solid var(--focus);outline-offset:2px}
[data-analyzer-live] .al-wrap{max-width:1240px;margin:0 auto;padding:22px clamp(16px,3.2vw,40px) 56px;display:grid;gap:20px}
[data-analyzer-live] .al-crumbs{font-size:13px;color:var(--muted)}
[data-analyzer-live] .al-crumbs button{border:0;background:none;padding:0;color:var(--muted);cursor:pointer}
[data-analyzer-live] .al-crumbs button:hover{color:var(--hover-ink)}
[data-analyzer-live] .al-crumbs b{color:var(--ink);font-weight:600}
[data-analyzer-live] .al-head{display:flex;align-items:flex-end;justify-content:space-between;gap:20px}
[data-analyzer-live] h1{margin:0;font:600 clamp(28px,3.4vw,38px)/1.1 "Literata",Georgia,serif;letter-spacing:-.01em}
[data-analyzer-live] .al-acc{background:linear-gradient(90deg,var(--brand-text),var(--teal-ink));-webkit-background-clip:text;background-clip:text;color:transparent}
[data-analyzer-live] .al-head p{margin:8px 0 0;color:var(--muted)}
[data-analyzer-live] h2{margin:0;font:600 19px/1.2 "Literata",Georgia,serif}
[data-analyzer-live] .al-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:40px;padding:0 16px;border-radius:11px;border:0;font-weight:700;font-size:14px;white-space:nowrap;cursor:pointer;transition:filter .15s,transform .15s}
[data-analyzer-live] .al-btn:hover:not(:disabled){filter:brightness(1.07);transform:translateY(-1px)}
[data-analyzer-live] .al-btn:disabled{opacity:.5;cursor:not-allowed}
[data-analyzer-live] .al-btn.mint{background:var(--brand-solid);color:var(--on-brand)}
[data-analyzer-live] .al-btn.big{height:44px;padding:0 22px;font-size:14.5px;box-shadow:0 10px 24px -12px rgba(46,196,214,.8)}
[data-analyzer-live] .al-btn.teal{background:var(--teal);color:var(--on-teal)}
[data-analyzer-live] .al-btn.red{background:var(--danger);color:#2A0A08}
[data-analyzer-live] .al-btn.sm{height:32px;padding:0 12px;font-size:13px;border-radius:9px}
[data-analyzer-live] .al-card{border-radius:18px;border:1px solid var(--line);background:var(--surface);box-shadow:var(--shadow-rest)}
[data-analyzer-live] .al-grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:20px;align-items:start}
[data-analyzer-live] .al-upload{padding:22px;display:grid;gap:20px}
[data-analyzer-live] .al-card-h{display:flex;justify-content:space-between;align-items:center}
[data-analyzer-live] .al-tag{font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#2A1F04;background:var(--gold);padding:3px 8px;border-radius:6px}
[data-analyzer-live] .al-step{display:grid;grid-template-columns:30px minmax(0,1fr);gap:14px;align-items:start}
[data-analyzer-live] .al-num{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:13px;background:var(--brand-soft);color:var(--brand-text);border:1px solid color-mix(in srgb,var(--brand-text) 35%,transparent)}
[data-analyzer-live] .al-step-t{font-weight:700;margin:4px 0 8px}
[data-analyzer-live] .al-attest{display:flex;gap:10px;align-items:flex-start;font-size:14px;padding:12px 14px;border-radius:12px;background:var(--input);border:1px solid var(--line-strong);cursor:pointer}
[data-analyzer-live] .al-attest input{width:18px;height:18px;margin:2px 0 0;flex:none;accent-color:var(--brand-text);cursor:pointer}
[data-analyzer-live] .al-file{position:relative;display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:14px;border:1.5px dashed var(--line-strong);background:var(--surface-2)}
[data-analyzer-live] .al-ficon{width:42px;height:42px;border-radius:12px;display:grid;place-items:center;background:var(--teal-soft);color:var(--teal-ink);flex:none}
[data-analyzer-live] .al-fname{font-weight:700;overflow-wrap:anywhere}
[data-analyzer-live] .al-fname.none{color:var(--muted)}
[data-analyzer-live] .al-limits{font-size:12.5px;color:var(--faint)}
[data-analyzer-live] .al-seg{display:inline-flex;padding:4px;border-radius:12px;background:var(--surface-2);border:1px solid var(--line);gap:4px}
[data-analyzer-live] .al-seg button{border:0;padding:7px 16px;border-radius:9px;font-weight:600;font-size:13.5px;color:var(--muted);background:var(--chip-n);cursor:pointer}
[data-analyzer-live] .al-seg button:hover{color:var(--ink);background:var(--hover-tint)}
[data-analyzer-live] .al-seg button[aria-checked="true"]{background:var(--brand-solid,linear-gradient(135deg,#3EE0A1,#2EC4D6));color:var(--on-brand,#04212A)}
[data-analyzer-live] .al-issue{color:var(--danger);font-size:13.5px;padding:10px 12px;border-radius:10px;background:var(--danger-soft)}
[data-analyzer-live] .al-foot{display:flex;justify-content:flex-end;border-top:1px solid var(--line);padding-top:16px}
[data-analyzer-live] .al-side{display:grid;gap:16px}
[data-analyzer-live] .al-note{display:flex;gap:12px;align-items:flex-start;padding:14px 16px;border-radius:14px;background:color-mix(in srgb,var(--gold) 9%,transparent);border:1px solid color-mix(in srgb,var(--gold) 38%,transparent);font-size:13.5px}
[data-analyzer-live] .al-note b{color:var(--gold)}
[data-analyzer-live] .al-note-i{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;background:color-mix(in srgb,var(--gold) 20%,transparent);color:var(--gold);flex:none;font-weight:800}
[data-analyzer-live] .al-note-sub{margin-top:6px;color:var(--muted);font-size:13px}
[data-analyzer-live] .al-gets{padding:18px 20px}
[data-analyzer-live] .al-gets h2{font-size:17px;margin-bottom:10px}
[data-analyzer-live] .al-gets ul{margin:0 0 12px;padding:0;list-style:none;display:grid;gap:8px;font-size:14px}
[data-analyzer-live] .al-gets li::before{content:"✓";color:var(--brand-text);font-weight:800;margin-right:8px}
[data-analyzer-live] .al-gets li span{color:var(--muted)}
[data-analyzer-live] .al-faint{font-size:12.5px;color:var(--faint)}
[data-analyzer-live] .al-hist{overflow:hidden}
[data-analyzer-live] .al-hist-h{padding:16px 18px;display:flex;justify-content:space-between;align-items:baseline;gap:12px}
[data-analyzer-live] .al-count{font:600 15px "Hanken Grotesk",system-ui,sans-serif;color:var(--faint)}
[data-analyzer-live] .al-empty{padding:26px 18px;text-align:center;color:var(--muted);border-top:1px solid var(--line)}
[data-analyzer-live] .al-empty b{display:block;font:600 17px "Literata",Georgia,serif;color:var(--ink);margin-bottom:4px}
[data-analyzer-live] .al-row{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr) auto;gap:16px;align-items:center;padding:12px 18px;border-top:1px solid var(--line);font-size:14px}
[data-analyzer-live] .al-row-h{background:var(--surface-2);font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--faint);padding:10px 18px}
[data-analyzer-live] .al-doc{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-analyzer-live] .al-status{color:var(--muted)}
[data-analyzer-live] .al-acts{display:flex;gap:8px;justify-content:flex-end}`;
