"""Appointment QA, second pass (2026-12-09).

B1 a declined request is not a "relationship": a lawyer not taking new
   clients refuses that client; B2 a lawyer removed from the case loses the
   meeting's files and shared summary; B3 a suggestion the client chose is
   cleared only for that version; B4 a move proposal needs the other side's
   Appointments module on.
"""
from datetime import datetime, timezone

import pytest

from app.core.exceptions import ConflictError
from tests.test_appointment_qa_fixes_2026_12_09 import _book, _slot, parties  # noqa: F401

pytestmark = pytest.mark.integration


async def test_declined_request_does_not_bypass_not_taking_new_clients(parties):
    from app.db.collections import get_users_col
    from app.services import appointment_service as svc

    appt = await _book(parties)
    await svc.cancel_appointment(appt["id"], parties["lawyer_id"], "lawyer", "Not my area")
    await get_users_col().update_one({"_id": parties["lawyer_id"]},
                                     {"$set": {"lawyer_profile.availability": False}})
    with pytest.raises(ConflictError, match="not taking new clients"):
        await _book(parties, when=_slot(72))


async def test_confirmed_appointment_still_counts_as_relationship(parties):
    from app.db.collections import get_users_col
    from app.services import appointment_service as svc

    appt = await _book(parties)
    await svc.confirm_appointment(appt["id"], parties["lawyer_id"], expected_version=appt["schedule_version"])
    await get_users_col().update_one({"_id": parties["lawyer_id"]},
                                     {"$set": {"lawyer_profile.availability": False}})
    again = await _book(parties, when=_slot(96))
    assert again["status"] == "pending"


async def test_removed_lawyer_loses_meeting_files_and_summary(parties):
    from app.db.collections import get_appointments_col
    from app.services import appointment_files, appointment_summary_share as share

    appt = await _book(parties)
    lawyer = {"_id": parties["lawyer_id"], "role": "lawyer"}
    await get_appointments_col().update_one({"_id": appt["id"]}, {"$set": {"status": "completed"}})
    await share._summaries().update_one(
        {"_id": appt["id"]}, {"$set": {"text": "My summary", "shared_at": datetime.now(timezone.utc)}}, upsert=True)
    try:
        assert (await share.read(appt["id"], lawyer))["shared"] is True
        assert appointment_files._lawyer_can_open({"status": "completed"}, {}) is True
        # Engagement ended: termination sets thread_closed on the case's meetings.
        await get_appointments_col().update_one({"_id": appt["id"]}, {"$set": {"thread_closed": True}})
        assert (await share.read(appt["id"], lawyer))["shared"] is False
        assert (await appointment_files.list_for(appt["id"], lawyer))["items"] == []
        assert appointment_files._lawyer_can_open({"status": "completed", "thread_closed": True}, {}) is False
    finally:
        await share._summaries().delete_one({"_id": appt["id"]})


async def test_accept_suggestion_keeps_a_newer_offer(parties):
    """The final clear is pinned to the version the choice produced."""
    import inspect
    from app.services import appointment_suggestions
    src = inspect.getsource(appointment_suggestions.accept_suggestion)
    assert '{"_id": appt_id, "schedule_version": v}' in src
    assert '"status": "pending", "schedule_version": v' in src


async def test_move_proposal_needs_counterpart_appointments_on(parties):
    from app.db.collections import get_users_col
    from app.services import appointment_reschedule_proposals as props
    from app.services import appointment_service as svc

    appt = await _book(parties)
    await svc.confirm_appointment(appt["id"], parties["lawyer_id"], expected_version=appt["schedule_version"])
    await get_users_col().update_one({"_id": parties["lawyer_id"]},
                                     {"$set": {"module_overrides.appointments": False}})
    client = {"_id": parties["client_id"], "role": "client"}
    with pytest.raises(ConflictError):
        await props.propose(appt["id"], client, _slot(120), None)
