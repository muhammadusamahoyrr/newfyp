"""The structured case summary as a PDF (Module 2, 2026-12-05).

Who may download it is exactly who may open the case (case_service.get_case
checks it): the case's client and its lawyer. The content is what the client
already sees on the case: its details, the AI summary, the law it cites and
the recommended next steps. Nothing is generated here; the PDF only lays out
stored text, through pdf_generator.P, which escapes markup and shapes Urdu.
"""
from __future__ import annotations

import io
from datetime import datetime, timezone

from app.core.exceptions import AppValidationError
from app.repositories.intake_repo import IntakeRepository
from app.repositories.user_repo import UserRepository
from app.services import case_service

intake_repo = IntakeRepository()
user_repo = UserRepository()

_PROVINCES = {"punjab": "Punjab", "sindh": "Sindh", "kpk": "Khyber Pakhtunkhwa",
              "balochistan": "Balochistan", "federal": "Islamabad (Federal)"}
DISCLAIMER = ("Informational only. This summary was prepared by Attorney.AI from what the client "
              "described; it is not legal advice. Confirm every point with a qualified lawyer.")


def _when(value) -> str:
    if isinstance(value, datetime):
        # Pakistan's date (2026-12-09), not UTC's.
        from app.core.pkt import PKT
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(PKT).strftime("%d %B %Y")
    return str(value or "")[:10]


# What the intake stores when its AI step failed (2026-12-09): never a summary.
_FAILED_PLACEHOLDERS = ("AI structuring unavailable",)


async def _analysis_for(case: dict) -> dict:
    """The intake's structured case behind this case, if it belongs to the same client."""
    intake_id = case.get("intake_id")
    if not intake_id:
        return {}
    intake = await intake_repo.find_one({"_id": intake_id})
    if not intake or intake.get("client_id") != case.get("client_id"):
        return {}
    analysis = intake.get("ai_structured_case") or {}
    if analysis.get("summary") in (None, "", "pending") or str(analysis.get("summary")).startswith(_FAILED_PLACEHOLDERS):
        return {}
    from app.services.intake_service import _jurisdiction_view
    return _jurisdiction_view(analysis, case.get("province")) or {}


def summary_content(case: dict, analysis: dict, lawyer_name: str | None) -> dict:
    """What goes in the PDF, as plain data (tested without rendering)."""
    summary = (case.get("ai_summary") or analysis.get("summary") or "").strip()
    if not summary:
        # A case opened without the AI intake (by a lawyer, or before the
        # intake existed) still has its own facts. Said plainly, so it is not
        # mistaken for an AI review (2026-12-08).
        facts = str(case.get("description") or "").strip()
        if facts:
            summary = f"From the case details (no AI review was done for this case): {facts}"
    if not summary:
        raise AppValidationError("This case has no summary or details yet to put in a PDF.")
    laws = []
    for c in analysis.get("law_citations") or []:
        line = " ".join(str(x) for x in (c.get("statute"), c.get("section") and f"s. {c.get('section')}") if x).strip()
        if line and line not in laws:
            laws.append(line)
    return {
        "title": case.get("title") or "Untitled case",
        "details": [
            ("Case number", case.get("case_number") or "—"),
            ("Type", str(case.get("case_type") or "—").replace("_", " ").title()),
            ("Province", _PROVINCES.get(case.get("province"), case.get("province") or "—")),
            ("Status", str(case.get("status") or "—").replace("_", " ").title()),
            ("Filed on", _when(case.get("created_at")) or "—"),
            ("Client", case.get("client_name") or "—"),
            ("Lawyer", lawyer_name or "Not hired yet"),
        ],
        "summary": summary,
        "laws": laws,
        "actions": [str(a) for a in (analysis.get("recommended_actions") or []) if str(a).strip()],
    }


def render(content: dict) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import cm
    from reportlab.platypus import SimpleDocTemplate, Spacer, Table, TableStyle
    from reportlab.lib import colors
    from app.services.pdf_generator import P, _styles

    s = _styles()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, rightMargin=2.2 * cm, leftMargin=2.2 * cm,
                            topMargin=2 * cm, bottomMargin=2 * cm,
                            title=f"Case summary — {content['title']}", author="Attorney.AI")
    story = [P("CASE SUMMARY", s["title"]), P(content["title"], s["heading"]), Spacer(1, 6)]
    rows = [[P(k, s["label"]), P(v, s["body"])] for k, v in content["details"]]
    t = Table(rows, colWidths=[4 * cm, None])
    t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"),
                           ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.lightgrey)]))
    story += [t, Spacer(1, 10), P("Summary", s["heading"]), P(content["summary"], s["body"])]
    if content["laws"]:
        story.append(P("Law cited", s["heading"]))
        story += [P(f"• {law}", s["body"]) for law in content["laws"]]
    if content["actions"]:
        story.append(P("Recommended next steps", s["heading"]))
        story += [P(f"{i}. {a}", s["body"]) for i, a in enumerate(content["actions"], 1)]
    stamp = _when(datetime.now(timezone.utc))
    story += [Spacer(1, 14), P(DISCLAIMER, s["small"]), P(f"Downloaded on {stamp}.", s["small"])]
    doc.build(story)
    return buf.getvalue()


async def case_summary_pdf(case_id: str, requester_id: str, requester_role: str) -> tuple[bytes, str]:
    case = await case_service.get_case(case_id, requester_id, requester_role)   # the access check
    lawyer = await user_repo.find_one({"_id": case["lawyer_id"]}) if case.get("lawyer_id") else None
    content = summary_content(case, await _analysis_for(case), (lawyer or {}).get("full_name"))
    name = "".join(ch if ch.isalnum() or ch in "-_" else "-" for ch in (case.get("case_number") or case_id))
    return render(content), f"case-summary-{name}.pdf"
