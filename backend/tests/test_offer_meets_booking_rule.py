"""A time OFFERED for an existing appointment meets the booking rule
(2026-12-08).

Before: the lawyer's "suggest other times" and either side's "propose a new
time" checked only alignment and the future. A suggestion at 03:00 was
stored and then refused when the client picked it; a proposed move to 03:00,
into the lawyer's hearing or to a date 200 days out was saved on accept.
"""
import secrets
from datetime import datetime, time, timedelta, timezone

import pytest

from app.core.constants import AppointmentMode
from app.core.exceptions import AppValidationError

pytestmark = pytest.mark.integration

PKT = timedelta(hours=5)


def _pkt(days_ahead: int, hh: int) -> datetime:
    """`hh`:00 Pakistan time, `days_ahead` PKT days from today, as UTC."""
    day = (datetime.now(timezone.utc) + PKT).date() + timedelta(days=days_ahead)
    return datetime.combine(day, time(hh), tzinfo=timezone.utc) - PKT


@pytest.fixture
async def parties(app_indexes):
    from app.db.collections import (get_appointments_col, get_cases_col,
                                    get_notifications_col, get_users_col)
    tag = secrets.token_hex(4)
    ids = {"lawyer": f"OB-L-{tag}", "client": f"OB-C-{tag}"}
    now = datetime.now(timezone.utc)
    await get_users_col().insert_many([
        {"_id": ids["lawyer"], "role": "lawyer", "is_active": True, "email": f"{ids['lawyer']}@t.invalid",
         "full_name": "Adv One", "province": "punjab", "created_at": now,
         "lawyer_profile": {"specializations": ["civil"], "kyc_verified": True, "bar_number": "PBA-1",
                            "availability": True}},
        {"_id": ids["client"], "role": "client", "is_active": True, "email": f"{ids['client']}@t.invalid",
         "full_name": "Client One", "created_at": now},
    ])
    yield ids
    await get_users_col().delete_many({"_id": {"$in": list(ids.values())}})
    await get_appointments_col().delete_many({"lawyer_id": ids["lawyer"]})
    await get_cases_col().delete_many({"lawyer_id": ids["lawyer"]})
    await get_notifications_col().delete_many({"user_id": {"$in": list(ids.values())}})


async def _pending(parties, when=None):
    from app.services import appointment_service as svc
    return await svc.book_appointment(
        client_id=parties["client"], lawyer_id=parties["lawyer"], case_id=None,
        scheduled_at=when or _pkt(3, 11), duration_minutes=60, mode=AppointmentMode.VIDEO, notes=None)


async def _confirmed(parties):
    from app.services import appointment_service as svc
    a = await _pending(parties)
    await svc.confirm_appointment(a["id"], parties["lawyer"], expected_version=a["schedule_version"])
    return a


def U(parties, who):
    return {"_id": parties[who], "role": "lawyer" if who == "lawyer" else "client"}


async def _hearing_on(parties, days_ahead: int):
    """A hearing with no time: holds the lawyer's whole day."""
    from app.db.collections import get_cases_col
    day = (datetime.now(timezone.utc) + PKT).date() + timedelta(days=days_ahead)
    await get_cases_col().insert_one({
        "_id": f"OB-CASE-{secrets.token_hex(3)}", "lawyer_id": parties["lawyer"], "status": "open",
        "hearing_dates": [{"date": datetime.combine(day, time(0), tzinfo=timezone.utc)}]})


# ── suggest other times (pending request) ───────────────────────────────────

async def test_a_suggestion_outside_the_day_is_refused_when_suggested(parties, default_booking_window):
    from app.services import appointment_suggestions as sg
    appt = await _pending(parties)
    with pytest.raises(AppValidationError) as e:
        await sg.suggest_times(appt["id"], parties["lawyer"], [_pkt(4, 3)], None)
    assert "9:00 AM and 9:00 PM" in e.value.detail


async def test_the_bad_option_is_named_when_several_are_suggested(parties, default_booking_window):
    from app.services import appointment_suggestions as sg
    appt = await _pending(parties)
    with pytest.raises(AppValidationError) as e:
        await sg.suggest_times(appt["id"], parties["lawyer"], [_pkt(4, 11), _pkt(5, 3)], None)
    assert not e.value.detail.startswith("Appointments"), "the error names the option first"
    assert "9:00 AM and 9:00 PM" in e.value.detail


async def test_a_suggestion_in_a_hearing_or_past_the_horizon_is_refused(parties):
    from app.services import appointment_suggestions as sg
    appt = await _pending(parties)
    await _hearing_on(parties, 6)
    with pytest.raises(AppValidationError, match="not available"):
        await sg.suggest_times(appt["id"], parties["lawyer"], [_pkt(6, 11)], None)
    with pytest.raises(AppValidationError, match="180 days"):
        await sg.suggest_times(appt["id"], parties["lawyer"], [_pkt(200, 11)], None)


async def test_a_good_suggestion_still_works_and_can_be_picked(parties, default_booking_window):
    from app.services import appointment_suggestions as sg
    appt = await _pending(parties)
    await sg.suggest_times(appt["id"], parties["lawyer"], [_pkt(4, 15)], None)
    out = await sg.accept_suggestion(appt["id"], parties["client"], _pkt(4, 15), appt["schedule_version"])
    assert out["status"] == "confirmed"


# ── propose a new time (confirmed appointment) ──────────────────────────────

async def test_a_move_to_3am_is_refused_for_either_side(parties, default_booking_window):
    from app.services import appointment_reschedule_proposals as rp
    appt = await _confirmed(parties)
    for who in ("client", "lawyer"):
        with pytest.raises(AppValidationError, match="9:00 AM and 9:00 PM"):
            await rp.propose(appt["id"], U(parties, who), _pkt(4, 3), None)


async def test_a_move_into_a_hearing_or_past_the_horizon_is_refused(parties):
    from app.services import appointment_reschedule_proposals as rp
    appt = await _confirmed(parties)
    await _hearing_on(parties, 6)
    with pytest.raises(AppValidationError, match="not available"):
        await rp.propose(appt["id"], U(parties, "client"), _pkt(6, 11), None)
    with pytest.raises(AppValidationError, match="180 days"):
        await rp.propose(appt["id"], U(parties, "lawyer"), _pkt(200, 11), None)


async def test_accept_rechecks_a_hearing_added_after_the_proposal(parties):
    from app.services import appointment_reschedule_proposals as rp
    appt = await _confirmed(parties)
    out = await rp.propose(appt["id"], U(parties, "client"), _pkt(7, 11), None)
    await _hearing_on(parties, 7)
    with pytest.raises(AppValidationError, match="not available"):
        await rp.accept(appt["id"], U(parties, "lawyer"), out["reschedule_proposal"]["id"])
