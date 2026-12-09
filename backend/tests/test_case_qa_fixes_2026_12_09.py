"""Case QA fixes (2026-12-09), the server's side.

#1 GET /cases is clients' and lawyers' only; #2 messages written before a
lawyer was engaged reach the lawyer who takes the case; #4 no outcome on a
hearing still to come; #6 a lawyer closes their own walk-in case; #7 no case
edits while a lawyer is pricing it, and a category change clears the old
sub-type; #11 a finite, capped fee; #12 hearing dates from today on; #17 an
ended engagement cancels its open meeting proposals; #21 a late reopen never
overrides a newer request, and lawyer writes are pinned to the case's lawyer.
"""
from __future__ import annotations

import secrets
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parent))

from support.hire_fixtures import (  # noqa: E402
    delete_appointments_for, seed_completed_appointment,
)

from app.core.constants import CaseStatus  # noqa: E402
from app.core.exceptions import AppValidationError, ConflictError, ForbiddenError  # noqa: E402
from app.services import case_service, engagement_service  # noqa: E402

pytestmark = pytest.mark.integration

TERMS = {"fee_amount": 50000, "fee_type": "fixed", "scope_note": "Trial court."}


@pytest.fixture
async def parties(app_indexes):
    from app.db.collections import (get_agreements_col, get_cases_col, get_engagements_col,
                                    get_meeting_proposals_col, get_notifications_col, get_users_col)
    tag = secrets.token_hex(4)
    client_id, lawyer_id, other_id = f"CQ-C-{tag}", f"CQ-L-{tag}", f"CQ-L2-{tag}"
    case_id, walk_id = f"CQ-CASE-{tag}", f"CQ-WALK-{tag}"
    now = datetime.now(timezone.utc)
    profile = {"specializations": ["civil"], "kyc_verified": True, "rating": 4.0,
               "total_reviews": 3, "availability": True, "experience_years": 6}
    await get_users_col().insert_many([
        {"_id": client_id, "role": "client", "is_active": True, "email": f"cq-c-{tag}@test.invalid",
         "full_name": "Client CQ", "province": "punjab", "created_at": now},
        {"_id": lawyer_id, "role": "lawyer", "is_active": True, "email": f"cq-l-{tag}@test.invalid",
         "full_name": "Adv CQ", "province": "punjab", "created_at": now, "lawyer_profile": dict(profile)},
        {"_id": other_id, "role": "lawyer", "is_active": True, "email": f"cq-l2-{tag}@test.invalid",
         "full_name": "Adv Other", "province": "punjab", "created_at": now, "lawyer_profile": dict(profile)},
    ])
    await get_cases_col().insert_many([
        {"_id": case_id, "client_id": client_id, "lawyer_id": None, "case_number": f"ATT-2026-{tag.upper()}",
         "case_type": "family", "subtype": "khula", "intake_form": {"x": 1}, "province": "punjab",
         "status": CaseStatus.OPEN.value, "title": "A khula matter", "description": "Details.",
         "milestones": [], "hearing_dates": [], "created_at": now, "updated_at": now},
        {"_id": walk_id, "client_id": None, "lawyer_id": lawyer_id, "walk_in": True, "client_name": "Walk In",
         "case_type": "civil", "province": "punjab", "status": CaseStatus.IN_PROGRESS.value,
         "title": "Walk-in matter", "description": "", "milestones": [], "hearing_dates": [],
         "created_at": now, "updated_at": now},
    ])
    ids = {"client_id": client_id, "lawyer_id": lawyer_id, "other_id": other_id,
           "case_id": case_id, "walk_id": walk_id}
    yield ids
    await get_users_col().delete_many({"_id": {"$in": [client_id, lawyer_id, other_id]}})
    await get_cases_col().delete_many({"_id": {"$in": [case_id, walk_id]}})
    await get_engagements_col().delete_many({"case_id": case_id})
    await get_agreements_col().delete_many({"case_id": case_id})
    await get_meeting_proposals_col().delete_many({"case_id": case_id})
    await get_notifications_col().delete_many({"user_id": {"$in": [client_id, lawyer_id, other_id]}})
    await delete_appointments_for(client_id)


@pytest.fixture(autouse=True)
def _no_embed(monkeypatch):
    try:
        from app.ai import lawyer_embeddings
        monkeypatch.setattr(lawyer_embeddings, "schedule_embed", lambda _id: False)
    except Exception:
        pass


async def _request(p, lawyer="lawyer_id") -> str:
    appt_id = await seed_completed_appointment(p["client_id"], p[lawyer])
    eng = await engagement_service.request_engagement(
        p["client_id"], {"case_id": p["case_id"], "lawyer_id": p[lawyer],
                         "appointment_id": appt_id, "message": "Please take this."})
    return eng["id"]


async def _engaged(p) -> str:
    eid = await _request(p)
    await engagement_service.propose_terms(eid, p["lawyer_id"], TERMS)
    await engagement_service.accept_terms(eid, p["client_id"])
    return eid


async def _case(case_id) -> dict:
    from app.db.collections import get_cases_col
    return await get_cases_col().find_one({"_id": case_id})


def _day(offset: int) -> datetime:
    """Midnight UTC of a Pakistan day `offset` days from today."""
    from app.core.pkt import pkt_day_start_utc, pkt_today
    return pkt_day_start_utc(pkt_today(datetime.now(timezone.utc)) + timedelta(days=offset))


# ---- #1 ----------------------------------------------------------------------

async def test_an_admin_has_no_case_list(parties):
    with pytest.raises(ForbiddenError):
        await case_service.list_cases("admin-x", "admin", 1, 10)
    src = (Path(__file__).resolve().parents[1] / "app/api/v1/routes/cases.py").read_text(encoding="utf-8")
    assert "current_user: dict = Depends(require_client_or_lawyer),\n):\n    return await case_service.list_cases(" in src


# ---- #2 ----------------------------------------------------------------------

async def test_a_message_sent_before_the_hire_reaches_the_lawyer_who_takes_the_case(parties):
    await case_service.send_message(parties["case_id"], parties["client_id"], "client", "Client CQ",
                                    "My hearing is on Monday.")
    await _engaged(parties)
    seen = await case_service.list_messages(parties["case_id"], parties["lawyer_id"], "lawyer")
    assert any(m.get("text") == "My hearing is on Monday." for m in seen)


# ---- #7 ----------------------------------------------------------------------

async def test_no_edits_while_a_lawyer_is_pricing_the_case(parties):
    await _request(parties)
    with pytest.raises(ConflictError, match="Withdraw the request"):
        await case_service.update_case(parties["case_id"], {"title": "Something else"},
                                       parties["client_id"], "client")


async def test_a_category_change_clears_the_old_sub_type(parties):
    await case_service.update_case(parties["case_id"], {"case_type": "criminal"},
                                   parties["client_id"], "client")
    case = await _case(parties["case_id"])
    assert case["case_type"] == "criminal"
    assert case.get("subtype") is None and case.get("intake_form") is None


# ---- #4 / #12 ----------------------------------------------------------------

async def test_hearing_dates_from_today_and_no_outcome_before_the_day(parties):
    await _engaged(parties)
    with pytest.raises(AppValidationError, match="from today onwards"):
        await case_service.add_hearing(parties["case_id"], {"date": _day(-3), "court": "Civil Court",
                                                            "purpose": "Arguments"}, parties["lawyer_id"])
    await case_service.add_hearing(parties["case_id"], {"date": _day(10), "court": "Civil Court",
                                                        "purpose": "Arguments"}, parties["lawyer_id"])
    hearing = (await _case(parties["case_id"]))["hearing_dates"][-1]
    with pytest.raises(AppValidationError, match="hasn't happened yet"):
        await case_service.record_hearing_outcome(parties["case_id"], hearing["_id"],
                                                  {"outcome": "adjourned"}, parties["lawyer_id"])


async def test_an_outcome_next_date_cannot_be_in_the_past(parties):
    from app.db.collections import get_cases_col
    await _engaged(parties)
    await case_service.add_hearing(parties["case_id"], {"date": _day(0), "court": "Civil Court",
                                                        "purpose": "Arguments"}, parties["lawyer_id"])
    hearing = (await _case(parties["case_id"]))["hearing_dates"][-1]
    # Make it yesterday's hearing (adding one in the past is refused).
    await get_cases_col().update_one({"_id": parties["case_id"], "hearing_dates._id": hearing["_id"]},
                                     {"$set": {"hearing_dates.$.date": _day(-1)}})
    with pytest.raises(AppValidationError, match="from today onwards"):
        await case_service.record_hearing_outcome(parties["case_id"], hearing["_id"],
                                                  {"outcome": "adjourned", "next_date": _day(-2)},
                                                  parties["lawyer_id"])
    await case_service.record_hearing_outcome(parties["case_id"], hearing["_id"],
                                              {"outcome": "adjourned", "next_date": _day(14)},
                                              parties["lawyer_id"])


# ---- #6 ----------------------------------------------------------------------

async def test_a_lawyer_closes_their_own_walk_in_case(parties):
    with pytest.raises(ForbiddenError):
        await case_service.close_walk_in_case(parties["walk_id"], parties["other_id"])
    out = await case_service.close_walk_in_case(parties["walk_id"], parties["lawyer_id"], "Decided")
    assert out["status"] == CaseStatus.CLOSED.value
    # A client's case, even one this lawyer holds, ends with its engagement.
    await _engaged(parties)
    with pytest.raises(ConflictError, match="ends with its engagement"):
        await case_service.close_walk_in_case(parties["case_id"], parties["lawyer_id"])


# ---- #11 ---------------------------------------------------------------------

def test_a_fee_is_finite_and_capped():
    from app.schemas.engagement import EngagementTerms
    for bad in (float("inf"), float("nan"), 1e300):
        with pytest.raises(ValidationError):
            EngagementTerms(fee_amount=bad, fee_type="fixed")
    assert EngagementTerms(fee_amount=75000, fee_type="fixed").fee_amount == 75000


# ---- #17 ---------------------------------------------------------------------

async def test_ending_an_engagement_cancels_its_open_meeting_proposals(parties):
    from app.db.collections import get_meeting_proposals_col
    eid = await _engaged(parties)
    now = datetime.now(timezone.utc)
    await get_meeting_proposals_col().insert_one({
        "_id": f"mp-{secrets.token_hex(4)}", "case_id": parties["case_id"], "lawyer_id": parties["lawyer_id"],
        "client_id": parties["client_id"], "status": "open", "options": [now + timedelta(days=3)],
        "mode": "video", "duration_minutes": 60, "agenda": "Prep", "created_at": now, "updated_at": now})
    await engagement_service.terminate_engagement(eid, parties["client_id"], "Changing lawyer")
    rows = [r async for r in get_meeting_proposals_col().find({"case_id": parties["case_id"]})]
    assert rows and all(r["status"] == "cancelled" for r in rows)


# ---- #21 ---------------------------------------------------------------------

async def test_a_late_reopen_does_not_override_a_newer_request(parties):
    await _request(parties)
    assert (await _case(parties["case_id"]))["status"] == CaseStatus.PENDING_LAWYER.value
    await engagement_service._reopen_case(parties["case_id"])   # an older request's late reopen
    assert (await _case(parties["case_id"]))["status"] == CaseStatus.PENDING_LAWYER.value


async def test_lawyer_writes_are_pinned_to_the_lawyer_on_the_case(parties):
    from app.repositories.case_repo import CaseRepository
    await _engaged(parties)
    repo = CaseRepository()
    assert await repo.add_task(parties["case_id"], {"_id": "t-x", "title": "x"}, holder=parties["other_id"]) is False
    assert await repo.add_task(parties["case_id"], {"_id": "t-y", "title": "y"}, holder=parties["lawyer_id"]) is True
