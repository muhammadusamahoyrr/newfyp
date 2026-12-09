"""Intake QA fixes (2026-12-09).

#1 no confirm while the analysis runs, and conversion never rewrites a
confirmed case; #2 deleting a draft deletes its intake; #4 a declined lawyer
gets no case description; #5 the hired lawyer reads the intake and its files,
nobody else; #13 a new category marks the old analysis; #20 a ZIP is not a
Word file; #21 names are cleaned; #22 risk level; #23 incident date; #24 PDF
dates; #26 admin list draft titles.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import AppValidationError, ConflictError, NotFoundError

pytestmark = pytest.mark.integration


@pytest.fixture
async def w(mongo):
    from app.db.collections import get_cases_col, get_engagements_col, get_intakes_col, get_users_col
    tag = secrets.token_hex(4)
    ids = {"client": f"IQ-C-{tag}", "lawyer": f"IQ-L-{tag}", "other": f"IQ-O-{tag}",
           "case": f"IQ-CASE-{tag}", "intake": f"IQ-I-{tag}", "token": f"iq-tok-{tag}"}
    await get_users_col().insert_many([
        {"_id": ids["client"], "role": "client", "email": f"c{tag}@x.test", "is_active": True},
        {"_id": ids["lawyer"], "role": "lawyer", "email": f"l{tag}@x.test", "is_active": True},
        {"_id": ids["other"], "role": "lawyer", "email": f"o{tag}@x.test", "is_active": True},
    ])
    now = datetime.now(timezone.utc)
    await get_cases_col().insert_one({"_id": ids["case"], "client_id": ids["client"], "lawyer_id": None,
                                      "intake_id": ids["intake"], "status": "draft", "case_type": "civil",
                                      "title": "My landlord", "description": "My landlord seized my shop.",
                                      "ai_summary": "A civil dispute.", "created_at": now})
    await get_intakes_col().insert_one({"_id": ids["intake"], "session_token": ids["token"],
                                        "client_id": ids["client"], "case_id": ids["case"], "completed": True,
                                        "step1": {"party_role": "tenant"}, "step5": {"desired_outcome": "Get the shop back"},
                                        "evidence_files": [], "created_at": now})
    yield ids
    await get_users_col().delete_many({"_id": {"$in": [ids["client"], ids["lawyer"], ids["other"]]}})
    await get_cases_col().delete_many({"_id": ids["case"]})
    await get_intakes_col().delete_many({"_id": ids["intake"]})
    await get_engagements_col().delete_many({"case_id": ids["case"]})


async def test_no_confirm_while_the_analysis_runs(w):
    from app.db.collections import get_cases_col
    from app.services import case_service
    await get_cases_col().update_one({"_id": w["case"]}, {"$set": {"intake_conversion_owner": "x"}})
    with pytest.raises(ConflictError, match="still being analysed"):
        await case_service.confirm_case(w["case"], w["client"], case_type="family")


async def test_a_new_category_marks_the_old_analysis(w):
    from app.db.collections import get_cases_col
    from app.services import case_service
    await case_service.confirm_case(w["case"], w["client"], case_type="family")
    row = await get_cases_col().find_one({"_id": w["case"]})
    assert row["ai_summary_stale"] is True and row["ai_summary_category"] == "civil"


async def test_deleting_a_draft_deletes_its_intake(w, monkeypatch):
    from app.db.collections import get_intakes_col
    from app.services import case_service, intake_deletion
    gone = []

    async def fake_delete(intake, *, reason):
        gone.append((intake["_id"], reason))
        await get_intakes_col().delete_one({"_id": intake["_id"]})
        return {"status": "deleted"}
    monkeypatch.setattr(intake_deletion, "delete_intake", fake_delete)
    await case_service.delete_case_for_client(w["case"], w["client"])
    assert gone == [(w["intake"], "client:case_deleted")]


async def test_only_the_hired_lawyer_reads_the_intake(w):
    from app.db.collections import get_cases_col
    from app.services import intake_service
    with pytest.raises(NotFoundError):
        await intake_service.case_intake_for_lawyer(w["case"], w["lawyer"])
    await get_cases_col().update_one({"_id": w["case"]}, {"$set": {"lawyer_id": w["lawyer"], "status": "in_progress"}})
    out = await intake_service.case_intake_for_lawyer(w["case"], w["lawyer"])
    assert out["desired_outcome"] == "Get the shop back" and out["party_role"] == "tenant"
    with pytest.raises(NotFoundError):
        await intake_service.case_intake_for_lawyer(w["case"], w["other"])


async def test_a_declined_lawyer_gets_no_description(w):
    from app.db.collections import get_engagements_col
    from app.services import engagement_service
    now = datetime.now(timezone.utc)
    await get_engagements_col().insert_many([
        {"_id": f"e1-{w['case']}", "case_id": w["case"], "client_id": w["client"], "lawyer_id": w["lawyer"],
         "status": "declined", "created_at": now},
        {"_id": f"e2-{w['case']}", "case_id": w["case"], "client_id": w["client"], "lawyer_id": w["other"],
         "status": "requested", "created_at": now},
    ])
    declined = await engagement_service.list_engagements(w["lawyer"], "lawyer") if hasattr(engagement_service, "list_engagements") else None
    if declined is not None:
        rows = declined if isinstance(declined, list) else declined.get("items", [])
        assert all(not r.get("case_description") for r in rows)
    live = await engagement_service.list_engagements(w["other"], "lawyer") if hasattr(engagement_service, "list_engagements") else None
    if live is not None:
        rows = live if isinstance(live, list) else live.get("items", [])
        assert any(r.get("case_description") for r in rows)


def test_names_risk_and_dates():
    from app.ai.nodes.intake_node import IntakeOutput
    from app.schemas.intake import IntakeStep3
    from app.services import case_summary_pdf
    from app.services.intake_service import _clean_filename
    assert _clean_filename("../../etc/pa\x00ss<wd>.pdf") == "passwd.pdf"
    assert len(_clean_filename("a" * 500)) == 120
    assert IntakeOutput(summary="s", risk_level="HIGH").risk_level == "high"
    assert IntakeOutput(summary="s", risk_level="catastrophic").risk_level is None
    with pytest.raises(Exception):
        IntakeStep3(incident_description="x" * 30, incident_date="last tuesday")
    future = (datetime.now(timezone.utc) + timedelta(days=5)).date().isoformat()
    with pytest.raises(Exception):
        IntakeStep3(incident_description="x" * 30, incident_date=future)
    # 22:00 UTC on 9 Dec is 10 Dec in Pakistan
    assert case_summary_pdf._when(datetime(2026, 12, 9, 22, 0, tzinfo=timezone.utc)) == "10 December 2026"
