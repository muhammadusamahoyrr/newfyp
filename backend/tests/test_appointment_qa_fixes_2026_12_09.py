"""Appointment QA fixes (2026-12-09).

#1 a lawyer can't cancel a confirmed appointment once it has started (the
   outcome is recorded instead); #2 accepting refuses a hearing/diary clash
   unless the lawyer accepts anyway; #4 a lawyer-suggested time can be taken
   after the asked-for time passed; #5 suggestions answer one version of the
   request — a move clears them and an older one is refused; #14 no phone
   bookings, and the lawyer's number is never handed out.
"""
import secrets
from datetime import datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

from app.core.constants import AppointmentMode
from app.core.exceptions import AppValidationError, ConflictError

pytestmark = pytest.mark.integration


@pytest.fixture
async def parties(app_indexes):
    from app.db.collections import (get_appointments_col, get_lawyer_events_col,
                                    get_notifications_col, get_users_col)

    tag = secrets.token_hex(4)
    lawyer_id, client_id = f"QA9-L-{tag}", f"QA9-C-{tag}"
    now = datetime.now(timezone.utc)
    await get_users_col().insert_many([
        {"_id": lawyer_id, "role": "lawyer", "is_active": True, "email": f"{lawyer_id}@test.invalid",
         "full_name": "Adv QA", "province": "punjab", "created_at": now, "phone": "+923001234567",
         "lawyer_profile": {"specializations": ["civil"], "kyc_verified": True, "rating": 4.0,
                            "total_reviews": 0, "availability": True, "experience_years": 5}},
        {"_id": client_id, "role": "client", "is_active": True, "email": f"{client_id}@test.invalid",
         "full_name": "Client QA", "created_at": now},
    ])
    ids = {"lawyer_id": lawyer_id, "client_id": client_id}
    yield ids
    await get_users_col().delete_many({"_id": {"$in": list(ids.values())}})
    await get_appointments_col().delete_many({"client_id": client_id})
    await get_lawyer_events_col().delete_many({"lawyer_id": lawyer_id})
    await get_notifications_col().delete_many({"user_id": {"$in": list(ids.values())}})


def _slot(hours_ahead: int) -> datetime:
    base = datetime.now(timezone.utc) + timedelta(hours=hours_ahead)
    return base.replace(minute=0, second=0, microsecond=0)


async def _book(parties, when=None, mode=AppointmentMode.VIDEO):
    from app.services import appointment_service
    return await appointment_service.book_appointment(
        client_id=parties["client_id"], lawyer_id=parties["lawyer_id"], case_id=None,
        scheduled_at=when or _slot(48), duration_minutes=60, mode=mode, notes=None)


async def _move_into_past(appt_id: str, minutes_ago: int = 30):
    """Make a stored appointment have started already (booking refuses the past)."""
    from app.db.collections import get_appointments_col
    start = (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).replace(second=0, microsecond=0)
    await get_appointments_col().update_one(
        {"_id": appt_id}, {"$set": {"scheduled_at": start, "end_at": start + timedelta(minutes=60)}})


# ---- #1 -------------------------------------------------------------------

async def test_lawyer_cannot_cancel_a_confirmed_appointment_once_started(parties):
    from app.services import appointment_service as svc

    appt = await _book(parties)
    await svc.confirm_appointment(appt["id"], parties["lawyer_id"], expected_version=appt["schedule_version"])
    await _move_into_past(appt["id"])
    with pytest.raises(AppValidationError, match="already started"):
        await svc.cancel_appointment(appt["id"], parties["lawyer_id"], "lawyer", None)
    # The outcome is what records it instead.
    out = await svc.cancel_appointment(appt["id"], parties["lawyer_id"], "lawyer", None, outcome_code="lawyer_no_show")
    assert out["status"] == "cancelled"


async def test_lawyer_can_still_cancel_before_the_start(parties):
    from app.services import appointment_service as svc

    appt = await _book(parties)
    await svc.confirm_appointment(appt["id"], parties["lawyer_id"], expected_version=appt["schedule_version"])
    out = await svc.cancel_appointment(appt["id"], parties["lawyer_id"], "lawyer", "Court called me in")
    assert out["status"] == "cancelled"


# ---- #2 -------------------------------------------------------------------

async def test_accepting_over_a_diary_entry_needs_accept_anyway(parties):
    from app.db.collections import get_lawyer_events_col
    from app.services import appointment_service as svc

    when = _slot(48)
    appt = await _book(parties, when)
    await get_lawyer_events_col().insert_one({
        "_id": f"ev-{secrets.token_hex(4)}", "lawyer_id": parties["lawyer_id"], "kind": "meeting",
        "title": "Private meeting", "starts_at": when, "duration_minutes": 60})
    with pytest.raises(ConflictError, match="clashes with a court hearing or a diary entry"):
        await svc.confirm_appointment(appt["id"], parties["lawyer_id"], expected_version=appt["schedule_version"])
    out = await svc.confirm_appointment(appt["id"], parties["lawyer_id"],
                                        expected_version=appt["schedule_version"], allow_clash=True)
    assert out["status"] == "confirmed"


async def test_accepting_without_a_clash_needs_nothing_extra(parties):
    from app.services import appointment_service as svc

    appt = await _book(parties)
    out = await svc.confirm_appointment(appt["id"], parties["lawyer_id"], expected_version=appt["schedule_version"])
    assert out["status"] == "confirmed"


def test_confirm_body_carries_allow_clash():
    from app.schemas.appointment import ConfirmAppointmentRequest
    assert ConfirmAppointmentRequest(schedule_version=0).allow_clash is False
    assert ConfirmAppointmentRequest(schedule_version=0, allow_clash=True).allow_clash is True


# ---- #5 -------------------------------------------------------------------

async def test_moving_the_request_clears_the_lawyers_suggestions(parties):
    from app.services import appointment_service as svc
    from app.services import appointment_suggestions as sg

    appt = await _book(parties)
    await sg.suggest_times(appt["id"], parties["lawyer_id"], [_slot(72)], None)
    moved = await svc.reschedule_appointment(appt["id"], parties["client_id"], _slot(96), appt["schedule_version"])
    stored = await svc.get_appointment(appt["id"], parties["client_id"], "client")
    assert "time_suggestion" not in stored, "a move must clear times offered for the old request"
    with pytest.raises(AppValidationError):
        await sg.accept_suggestion(appt["id"], parties["client_id"], _slot(72), moved["schedule_version"])


async def test_a_suggestion_for_an_older_version_is_refused(parties):
    from app.db.collections import get_appointments_col
    from app.services import appointment_suggestions as sg

    appt = await _book(parties)
    await sg.suggest_times(appt["id"], parties["lawyer_id"], [_slot(72)], None)
    # A row whose offer was made against an earlier version (legacy / raced).
    await get_appointments_col().update_one({"_id": appt["id"]}, {"$set": {"time_suggestion.for_version": 7}})
    with pytest.raises(ConflictError, match="earlier version"):
        await sg.accept_suggestion(appt["id"], parties["client_id"], _slot(72), appt["schedule_version"])


# ---- #4 -------------------------------------------------------------------

async def test_a_suggested_time_can_be_taken_after_the_asked_time_passed(parties):
    from app.services import appointment_suggestions as sg

    appt = await _book(parties)
    await sg.suggest_times(appt["id"], parties["lawyer_id"], [_slot(72)], None)
    await _move_into_past(appt["id"])
    out = await sg.accept_suggestion(appt["id"], parties["client_id"], _slot(72), appt["schedule_version"])
    assert out["status"] == "confirmed"
    assert out["suggestion_confirmed"] is True


async def test_the_client_still_cannot_move_a_passed_request_themselves(parties):
    from app.services import appointment_service as svc

    appt = await _book(parties)
    await _move_into_past(appt["id"])
    with pytest.raises(AppValidationError, match="already passed"):
        await svc.reschedule_appointment(appt["id"], parties["client_id"], _slot(96), appt["schedule_version"])


# ---- #14 ------------------------------------------------------------------

def test_booking_refuses_phone_mode():
    from app.schemas.appointment import BookAppointmentRequest
    with pytest.raises(ValidationError):
        BookAppointmentRequest(lawyer_id="x", scheduled_at=_slot(48), mode="phone")
    assert BookAppointmentRequest(lawyer_id="x", scheduled_at=_slot(48), mode="in_person").mode == AppointmentMode.IN_PERSON


async def test_the_lawyers_number_is_never_on_the_card(parties):
    from app.db.collections import get_appointments_col
    from app.services import appointment_service as svc

    appt = await _book(parties)
    await svc.confirm_appointment(appt["id"], parties["lawyer_id"], expected_version=appt["schedule_version"])
    # An old confirmed phone consultation (booked before phone was removed).
    await get_appointments_col().update_one({"_id": appt["id"]}, {"$set": {"mode": "phone"}})
    raw = await get_appointments_col().find_one({"_id": appt["id"]})
    cards = await svc._lawyer_cards_for([raw])
    card = svc._lawyer_card(raw, cards)
    assert card and "phone" not in card and "_phone" not in card


# ---- #16 A-D (security/consistency review) ---------------------------------

async def _confirmed_and_started(parties, *, met: bool):
    from app.db.collections import get_appointments_col
    from app.services import appointment_service as svc

    appt = await _book(parties)
    await svc.confirm_appointment(appt["id"], parties["lawyer_id"], expected_version=appt["schedule_version"])
    await _move_into_past(appt["id"], minutes_ago=40)
    if met:
        now = datetime.now(timezone.utc)
        await get_appointments_col().update_one({"_id": appt["id"]}, {"$set": {
            "video_attended": {"lawyer": now, "client": now, "verified_at": now}}})
    return appt


async def test_no_show_is_refused_when_the_video_shows_both_met(parties):
    from app.services import appointment_service as svc

    appt = await _confirmed_and_started(parties, met=True)
    with pytest.raises(AppValidationError, match="video shows"):
        await svc.mark_no_show(appt["id"], parties["lawyer_id"])
    for code in ("lawyer_no_show", "did_not_take_place"):
        with pytest.raises(AppValidationError, match="video shows"):
            await svc.cancel_appointment(appt["id"], parties["lawyer_id"], "lawyer", None, outcome_code=code)


async def test_no_show_still_works_without_video_proof(parties):
    from app.db.collections import get_notifications_col
    from app.services import appointment_service as svc

    appt = await _confirmed_and_started(parties, met=False)
    out = await svc.mark_no_show(appt["id"], parties["lawyer_id"])
    assert out["status"] == "no_show"
    note = await get_notifications_col().find_one({"user_id": parties["client_id"], "title": "Appointment Marked as Missed"})
    assert note and "Report a problem" in note["body"] and "contact them directly" not in note["body"]


async def test_a_lawyers_outcome_can_be_reported_and_corrected(parties):
    from app.db.collections import get_appointment_disputes_col
    from app.services import appointment_disputes as d
    from app.services import appointment_service as svc

    appt = await _confirmed_and_started(parties, met=False)
    await svc.cancel_appointment(appt["id"], parties["lawyer_id"], "lawyer", None, outcome_code="did_not_take_place")
    try:
        filed = await d.open_dispute(appt_id=appt["id"], client_id=parties["client_id"],
                                     category="incorrect_outcome", statement="We met for the full hour.")
        assert filed["category"] == "incorrect_outcome"
        support = await d.get_for_support(filed["id"])
        assert support["evidence"]["outcome_code"] == "did_not_take_place"
        assert support["evidence"]["mode"] == "video" and support["evidence"]["video_met"] is False
        await d.resolve_dispute(dispute_id=filed["id"], actor_id="admin-x", actor_role="admin",
                                expected_version=support["version"], decision="correct_to_completed",
                                explanation="The record was corrected.")
        stored = await svc.get_appointment(appt["id"], parties["client_id"], "client")
        assert stored["status"] == "completed"
    finally:
        await get_appointment_disputes_col().delete_many({"appointment_id": appt["id"]})


async def test_support_sees_the_video_evidence(parties):
    from app.db.collections import get_appointment_disputes_col, get_appointments_col
    from app.services import appointment_disputes as d
    from app.services import appointment_service as svc

    appt = await _confirmed_and_started(parties, met=False)
    await svc.mark_no_show(appt["id"], parties["lawyer_id"])
    # Daily's record arriving afterwards (verify_attendance on a later check).
    now = datetime.now(timezone.utc)
    await get_appointments_col().update_one({"_id": appt["id"]}, {"$set": {
        "video_attended": {"lawyer": now, "client": now, "verified_at": now}}})
    try:
        filed = await d.open_dispute(appt_id=appt["id"], client_id=parties["client_id"],
                                     category="incorrect_no_show", statement="I was in the call.")
        queue = await d.list_open(page=1, page_size=100)
        row = next(r for r in queue["items"] if r["id"] == filed["id"])
        assert row["evidence"]["video_met"] is True
        from app.schemas.appointment_dispute import DisputeSupportView
        assert DisputeSupportView(**row).evidence.video_met is True, "the response model must carry it"
    finally:
        await get_appointment_disputes_col().delete_many({"appointment_id": appt["id"]})
