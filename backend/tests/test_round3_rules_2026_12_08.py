"""Server rules added on 2026-12-08 (round 3).

* Phone numbers are checked and stored as +92... (any text used to pass).
* "Not taking new clients" refuses a booking from a NEW client; one who
  already has an appointment or a case with the lawyer can still book.
* A meeting proposal holds a hearing exactly as client booking does (three
  hours; the whole day when untimed) -- it used to count one hour.
"""
import secrets
from datetime import date, datetime, time, timedelta, timezone

import pytest
from pydantic import ValidationError

from app.core.constants import AppointmentMode
from app.core.exceptions import ConflictError
from app.services import lawyer_availability as policy

# ── phone ───────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("raw, stored", [
    ("+92 300 1234567", "+923001234567"),
    ("03001234567", "+923001234567"),
    ("0092-300-1234567", "+923001234567"),
    ("(042) 3576-1234", "+924235761234"),
    ("", None),
    (None, None),
])
def test_phone_is_normalised(raw, stored):
    from app.schemas.auth import RegisterRequest
    from app.schemas.user import UserUpdate
    assert UserUpdate(phone=raw).phone == stored
    r = RegisterRequest(full_name="Test User", email="t@example.com", password="Str0ngPass1", phone=raw)
    assert r.phone == stored


@pytest.mark.parametrize("raw", ["call me", "12345", "+1 415 555 0101123", "0300-12345678901"])
def test_junk_phone_is_refused(raw):
    from app.schemas.user import UserUpdate
    with pytest.raises(ValidationError, match="Pakistani phone number"):
        UserUpdate(phone=raw)


# ── integration ─────────────────────────────────────────────────────────────

@pytest.fixture
async def world(app_indexes):
    from app.db.collections import get_appointments_col, get_cases_col, get_users_col
    tag = secrets.token_hex(4)
    ids = {"lawyer": f"R3-L-{tag}", "new": f"R3-N-{tag}", "old": f"R3-O-{tag}", "tag": tag}
    now = datetime.now(timezone.utc)
    await get_users_col().insert_many([
        {"_id": ids["lawyer"], "role": "lawyer", "is_active": True, "email": f"{ids['lawyer']}@t.invalid",
         "full_name": "Adv Closed", "province": "punjab", "created_at": now,
         "lawyer_profile": {"specializations": ["civil"], "kyc_verified": True, "bar_number": "PBA-R3",
                            "availability": False}},
        {"_id": ids["new"], "role": "client", "is_active": True, "email": f"{ids['new']}@t.invalid",
         "full_name": "New Client", "created_at": now},
        {"_id": ids["old"], "role": "client", "is_active": True, "email": f"{ids['old']}@t.invalid",
         "full_name": "Old Client", "created_at": now},
    ])
    yield ids
    await get_users_col().delete_many({"_id": {"$in": [ids["lawyer"], ids["new"], ids["old"]]}})
    await get_appointments_col().delete_many({"lawyer_id": ids["lawyer"]})
    await get_cases_col().delete_many({"_id": {"$regex": f"^R3-{tag}"}})


def _pkt(days: int, hh: int) -> datetime:
    day = (datetime.now(policy.SCHEDULE_TZ) + timedelta(days=days)).date()
    return datetime(day.year, day.month, day.day, hh, tzinfo=policy.SCHEDULE_TZ).astimezone(timezone.utc)


async def _book(world, who, when):
    from app.services import appointment_service
    return await appointment_service.book_appointment(
        client_id=world[who], lawyer_id=world["lawyer"], case_id=None,
        scheduled_at=when, duration_minutes=60, mode=AppointmentMode.VIDEO, notes=None)


@pytest.mark.integration
async def test_a_new_client_cannot_book_a_lawyer_not_taking_clients(world):
    with pytest.raises(ConflictError, match="not taking new clients"):
        await _book(world, "new", _pkt(5, 11))


@pytest.mark.integration
async def test_an_existing_client_can_still_book_a_follow_up(world):
    from app.db.collections import get_cases_col
    await get_cases_col().insert_one({"_id": f"R3-{world['tag']}-case", "client_id": world["old"],
                                      "lawyer_id": world["lawyer"], "status": "open"})
    out = await _book(world, "old", _pkt(5, 11))
    assert out["status"] == "pending"


@pytest.mark.integration
async def test_proposal_clash_holds_three_hours_and_the_whole_untimed_day(world):
    from app.db.collections import get_cases_col
    from app.services import meeting_proposal_service as mp
    d10 = (datetime.now(policy.SCHEDULE_TZ) + timedelta(days=6)).date()
    d11 = d10 + timedelta(days=1)
    await get_cases_col().insert_one({
        "_id": f"R3-{world['tag']}-h", "lawyer_id": world["lawyer"], "status": "open",
        "hearing_dates": [{"date": datetime.combine(d10, time(0), tzinfo=timezone.utc), "time": "10:00"},
                          {"date": datetime.combine(d11, time(0), tzinfo=timezone.utc)}]})
    at = lambda d, hh: datetime(d.year, d.month, d.day, hh, tzinfo=policy.SCHEDULE_TZ).astimezone(timezone.utc)
    assert await mp._diary_clash(world["lawyer"], at(d10, 11), 60), "11:00 is inside the 10:00 hearing's hold"
    assert await mp._diary_clash(world["lawyer"], at(d10, 12), 60)
    assert not await mp._diary_clash(world["lawyer"], at(d10, 13), 60), "the hold ends at 13:00"
    assert await mp._diary_clash(world["lawyer"], at(d11, 16), 60), "an untimed hearing holds the day"
