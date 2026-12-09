"""Case summary PDF (Module 2, 2026-12-05)."""
import io
from datetime import datetime, timezone

import pytest

from app.core.exceptions import AppValidationError, ForbiddenError
from app.services import case_summary_pdf as m

CASE = {"_id": "c1", "client_id": "u1", "lawyer_id": "L1", "intake_id": "i1", "title": "Recovery of loan",
        "case_number": "CIV-2026-001", "case_type": "civil", "province": "punjab", "status": "in_progress",
        "created_at": datetime(2026, 10, 5, tzinfo=timezone.utc), "client_name": "Test Client",
        "ai_summary": "The client lent Rs. 850,000 and it was not repaid."}
ANALYSIS = {"summary": "x", "recommended_actions": ["Send a legal notice", "  ", "File a recovery suit"],
            "law_citations": [{"statute": "CPC", "section": "Order XXXVII"}, {"statute": "CPC", "section": "Order XXXVII"},
                              {"statute": "Contract Act 1872", "section": "73"}]}


def test_content_lays_out_what_the_case_holds():
    c = m.summary_content(CASE, ANALYSIS, "Test Lawyer")
    d = dict(c["details"])
    assert d["Case number"] == "CIV-2026-001" and d["Province"] == "Punjab" and d["Status"] == "In Progress"
    assert d["Filed on"] == "05 October 2026" and d["Lawyer"] == "Test Lawyer"
    assert c["summary"].startswith("The client lent")
    assert c["laws"] == ["CPC s. Order XXXVII", "Contract Act 1872 s. 73"]          # de-duplicated
    assert c["actions"] == ["Send a legal notice", "File a recovery suit"]          # blanks dropped


def test_no_lawyer_yet_and_the_intake_summary_as_fallback():
    c = m.summary_content({**CASE, "ai_summary": None}, {"summary": "From the intake."}, None)
    assert c["summary"] == "From the intake." and dict(c["details"])["Lawyer"] == "Not hired yet"


def test_a_case_without_an_ai_review_uses_its_own_details_and_says_so():
    """2026-12-08: a case opened without the AI intake had no PDF at all."""
    c = m.summary_content({**CASE, "ai_summary": None, "intake_id": None,
                           "description": "Tenant has not paid eight months' rent."}, {}, None)
    assert c["summary"].startswith("From the case details (no AI review was done for this case):")
    assert "eight months' rent" in c["summary"]


def test_a_case_without_any_summary_is_refused_not_an_empty_pdf():
    with pytest.raises(AppValidationError):
        m.summary_content({**CASE, "ai_summary": "  "}, {}, None)


def test_the_pdf_renders_markup_as_text():
    content = m.summary_content({**CASE, "ai_summary": 'Paid <50% & <img src="/etc/passwd"> later'}, ANALYSIS, None)
    pdf = m.render(content)
    assert pdf.startswith(b"%PDF") and len(pdf) > 1000


@pytest.mark.asyncio
async def test_access_is_the_cases_own_check(monkeypatch):
    async def denied(case_id, uid, role):
        raise ForbiddenError("Access denied to this case")
    monkeypatch.setattr(m.case_service, "get_case", denied)
    with pytest.raises(ForbiddenError):
        await m.case_summary_pdf("c1", "stranger", "client")


@pytest.mark.asyncio
async def test_an_intake_of_another_client_is_never_used(monkeypatch):
    class Repo:
        async def find_one(self, q):
            return {"_id": "i1", "client_id": "someone-else", "ai_structured_case": {"summary": "secret"}}
    monkeypatch.setattr(m, "intake_repo", Repo())
    assert await m._analysis_for(CASE) == {}


@pytest.mark.asyncio
async def test_download_returns_the_pdf_and_a_safe_filename(monkeypatch):
    async def ok(case_id, uid, role):
        return {**CASE, "case_number": 'CIV/2026 "001"'}

    class Users:
        async def find_one(self, q):
            return {"_id": "L1", "full_name": "Test Lawyer"}

    class Intakes:
        async def find_one(self, q):
            return {"_id": "i1", "client_id": "u1", "ai_structured_case": {"summary": "pending"}}
    monkeypatch.setattr(m.case_service, "get_case", ok)
    monkeypatch.setattr(m, "user_repo", Users())
    monkeypatch.setattr(m, "intake_repo", Intakes())
    pdf, name = await m.case_summary_pdf("c1", "u1", "client")
    assert pdf.startswith(b"%PDF")
    assert name == "case-summary-CIV-2026--001-.pdf"


def test_the_route_requires_a_signed_in_user():
    from app.api.v1.routes.cases import router
    from app.dependencies import get_current_user
    route = next(r for r in router.routes if getattr(r, "path", "").endswith("/{case_id}/summary.pdf"))
    assert any(d.call is get_current_user for d in route.dependant.dependencies)
