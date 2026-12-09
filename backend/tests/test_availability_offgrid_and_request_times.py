"""Two availability gaps closed on 2026-12-08.

1. A hearing at 14:15 (the hearing form and schema accept any minute) was
   refused by the strict half-hour parser and fell through to the legacy
   hold: the start of the working day, or nothing at all for a lawyer with no
   published hours. It now holds 14:00 onwards.
2. A lawyer with no published hours: the client screen offered every time
   09:00-20:00 even when the lawyer had an appointment, a hearing or a diary
   entry then. `bookable_slots` now sends each day's `request_times` -- the
   09:00-21:00 day minus what the lawyer already has.
"""
import secrets
from datetime import date, datetime, time, timedelta, timezone

import pytest

from app.core.constants import AppointmentMode
from app.services import lawyer_availability as policy
from app.services import lawyer_availability_service as svc

pytestmark = pytest.mark.integration


@pytest.fixture
async def world(app_indexes):
    from app.db.collections import (get_appointments_col, get_cases_col,
                                    get_lawyer_availability_col, get_lawyer_events_col,
                                    get_users_col)
    tag = secrets.token_hex(4)
    lawyer, client = f"OG-L-{tag}", f"OG-C-{tag}"
    now = datetime.now(timezone.utc)
    await get_users_col().insert_many([
        {"_id": lawyer, "role": "lawyer", "is_active": True, "email": f"{lawyer}@t.invalid",
         "full_name": "Adv Free", "created_at": now,
         "lawyer_profile": {"specializations": ["civil"], "kyc_verified": True, "availability": True}},
        {"_id": client, "role": "client", "is_active": True, "email": f"{client}@t.invalid",
         "full_name": "Client", "created_at": now},
    ])
    yield {"lawyer": lawyer, "client": client, "tag": tag}
    await get_users_col().delete_many({"_id": {"$in": [lawyer, client]}})
    await get_lawyer_availability_col().delete_many({"_id": lawyer})
    await get_appointments_col().delete_many({"lawyer_id": lawyer})
    await get_cases_col().delete_many({"_id": {"$regex": f"^OG-{tag}"}})
    await get_lawyer_events_col().delete_many({"lawyer_id": lawyer})


def _day(ahead: int = 10) -> date:
    return (datetime.now(policy.SCHEDULE_TZ) + timedelta(days=ahead)).date()


def _pkt(day: date, hh: int, mm: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, hh, mm, tzinfo=policy.SCHEDULE_TZ).astimezone(timezone.utc)


async def _hearing(world, day: date, hhmm: str | None):
    from app.db.collections import get_cases_col
    h = {"date": datetime.combine(day, time(0), tzinfo=timezone.utc)}
    if hhmm:
        h["time"] = hhmm
    await get_cases_col().insert_one({"_id": f"OG-{world['tag']}-{secrets.token_hex(3)}",
                                      "lawyer_id": world["lawyer"], "status": "open", "hearing_dates": [h]})


# ── 1. off-grid hearing times ────────────────────────────────────────────────

async def test_a_hearing_at_14_15_holds_from_14_00(world):
    day = _day()
    await _hearing(world, day, "14:15")
    held = await svc._hearing_slots(world["lawyer"], _pkt(day, 0), _pkt(day, 23, 30))
    assert _pkt(day, 14, 0) in held and _pkt(day, 14, 30) in held and _pkt(day, 17, 0) in held
    assert _pkt(day, 13, 30) not in held and _pkt(day, 17, 30) not in held
    assert _pkt(day, 9, 0) not in held, "not the legacy start-of-day hold"


async def test_a_hearing_at_14_15_refuses_a_booking_then(world):
    from app.core.exceptions import AppValidationError
    day = _day()
    await _hearing(world, day, "14:15")
    with pytest.raises(AppValidationError, match="not available"):
        await svc.assert_bookable(world["lawyer"], _pkt(day, 14, 30), 60)
    await svc.assert_bookable(world["lawyer"], _pkt(day, 11, 0), 60)   # a free hour still books


async def test_a_legacy_value_still_uses_the_old_hold(world):
    day = _day()
    await _hearing(world, day, "10am")
    held = await svc._hearing_slots(world["lawyer"], _pkt(day, 0), _pkt(day, 23, 30))
    assert held == set(), "no published hours: the legacy value holds nothing, as before"


# ── 2. request times for a lawyer without published hours ───────────────────

async def test_request_times_leave_out_what_the_lawyer_already_has(world, default_booking_window):
    from app.services import appointment_service
    from app.db.collections import get_lawyer_events_col
    day = _day()
    await appointment_service.book_appointment(
        client_id=world["client"], lawyer_id=world["lawyer"], case_id=None,
        scheduled_at=_pkt(day, 11, 0), duration_minutes=60, mode=AppointmentMode.VIDEO, notes=None)
    await _hearing(world, day, "15:00")
    await get_lawyer_events_col().insert_one({"_id": f"OG-EV-{world['tag']}", "lawyer_id": world["lawyer"],
                                              "starts_at": _pkt(day, 19, 0), "duration_minutes": 30})
    out = await svc.bookable_slots(lawyer_id=world["lawyer"], from_date=day, duration_minutes=60)
    assert out["configured"] is False
    times = out["days"][0]["request_times"]
    assert times[0] == "09:00" and times[-1] == "20:00"
    for busy in ("10:30", "11:00", "11:30",            # the appointment (60 min from 11:00)
                 "14:30", "15:00", "17:30",            # the hearing holds 15:00-18:00
                 "18:30", "19:00"):                    # the diary entry 19:00-19:30
        assert busy not in times, busy
    for free in ("10:00", "12:00", "14:00", "18:00", "19:30"):
        assert free in times, free
    assert out["days"][0]["slots"] == [], "no published hours: still no 'slots'"


async def test_a_longer_request_gets_fewer_starts(world, default_booking_window):
    day = _day()
    out = await svc.bookable_slots(lawyer_id=world["lawyer"], from_date=day, duration_minutes=120)
    assert out["days"][0]["request_times"][-1] == "19:00", "a 2-hour meeting must end by 21:00"


async def test_a_lawyer_with_hours_gets_no_request_times(world, default_booking_window):
    day = _day()
    await svc.replace_own(actor_id=world["lawyer"], actor_role="lawyer", lawyer_id=world["lawyer"],
                          working_hours=[{"weekday": day.weekday(), "start": "09:00", "end": "17:00"}],
                          exceptions=[])
    out = await svc.bookable_slots(lawyer_id=world["lawyer"], from_date=day, duration_minutes=60)
    assert out["configured"] is True and "request_times" not in out["days"][0]
