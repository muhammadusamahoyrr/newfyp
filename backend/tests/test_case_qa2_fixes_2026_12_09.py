"""Case QA, second pass (2026-12-09), the server's side.

B1 deactivating a lawyer declines their open requests and ends their
   accepted engagements (case released, client told); B2 completing an
   engagement ends its upcoming meetings and closes their chats, but the
   lawyer keeps the meeting files; B3 no consultation for an ended case or
   one another lawyer holds.
"""
from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from test_case_qa_fixes_2026_12_09 import TERMS, _no_embed, _request, parties  # noqa: E402,F401

from app.core.constants import AppointmentMode, CaseStatus  # noqa: E402
from app.core.exceptions import ConflictError  # noqa: E402
from app.services import engagement_service  # noqa: E402

pytestmark = pytest.mark.integration


def _slot(hours: int) -> datetime:
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).replace(minute=0, second=0, microsecond=0)


async def _hire(p) -> str:
    eid = await _request(p)
    await engagement_service.propose_terms(eid, p["lawyer_id"], dict(TERMS))
    await engagement_service.accept_terms(eid, p["client_id"])
    return eid


async def test_deactivated_lawyer_open_request_is_declined(parties):
    from app.db.collections import get_cases_col, get_engagements_col
    from app.services import admin_service

    eid = await _request(parties)
    await admin_service.update_user(parties["lawyer_id"], {"is_active": False},
                                    actor={"_id": "ADMIN-T", "role": "admin"})
    eng = await get_engagements_col().find_one({"_id": eid})
    assert eng["status"] == "declined"
    case = await get_cases_col().find_one({"_id": parties["case_id"]})
    assert case["status"] == CaseStatus.OPEN.value


async def test_deactivated_lawyer_accepted_engagement_is_ended(parties):
    from app.db.collections import get_cases_col, get_engagements_col
    from app.services import admin_service

    eid = await _hire(parties)
    await admin_service.update_user(parties["lawyer_id"], {"is_active": False},
                                    actor={"_id": "ADMIN-T", "role": "admin"})
    eng = await get_engagements_col().find_one({"_id": eid})
    assert eng["status"] == "terminated"
    case = await get_cases_col().find_one({"_id": parties["case_id"]})
    assert case["lawyer_id"] is None


async def test_completion_ends_meetings_but_lawyer_keeps_files(parties):
    from app.db.collections import get_appointments_col
    from app.services import appointment_files, appointment_service

    eid = await _hire(parties)
    appt = await appointment_service.book_appointment(
        client_id=parties["client_id"], lawyer_id=parties["lawyer_id"], case_id=parties["case_id"],
        scheduled_at=_slot(72), duration_minutes=60, mode=AppointmentMode.VIDEO, notes=None)
    await engagement_service.complete_engagement(eid, parties["lawyer_id"], note="Done", one_sided=True)
    row = await get_appointments_col().find_one({"_id": appt["id"]})
    assert row["status"] == "cancelled"
    assert row["thread_closed"] is True and row.get("thread_closed_reason") == "completed"
    assert appointment_files._lawyer_removed(row) is False
    assert appointment_files._lawyer_removed({"thread_closed": True}) is True


async def test_no_consultation_for_an_ended_or_taken_case(parties):
    from app.db.collections import get_cases_col
    from app.services import appointment_service

    async def book(lawyer):
        return await appointment_service.book_appointment(
            client_id=parties["client_id"], lawyer_id=parties[lawyer], case_id=parties["case_id"],
            scheduled_at=_slot(96), duration_minutes=60, mode=AppointmentMode.VIDEO, notes=None)

    await get_cases_col().update_one({"_id": parties["case_id"]},
                                     {"$set": {"lawyer_id": parties["lawyer_id"], "status": "in_progress"}})
    with pytest.raises(ConflictError, match="Another lawyer"):
        await book("other_id")
    await get_cases_col().update_one({"_id": parties["case_id"]}, {"$set": {"status": "dismissed"}})
    with pytest.raises(ConflictError, match="has ended"):
        await book("lawyer_id")
