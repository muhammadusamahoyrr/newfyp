"""Admin module switches are respected by the OTHER side (2026-12-08).

A module turned off for one user used to be locked only on that user's own
screen. The other side could still book them, ask them for a review, send a
hire request, an agreement or a meeting proposal they could never see.
"""
import secrets
from datetime import datetime, timedelta, timezone

import pytest

from app.core.constants import AppointmentMode
from app.core.exceptions import ConflictError
from app.services import lawyer_availability as policy

pytestmark = pytest.mark.integration


@pytest.fixture
async def world(app_indexes):
    from app.db.collections import get_appointments_col, get_cases_col, get_users_col
    tag = secrets.token_hex(4)
    ids = {"lawyer": f"MO-L-{tag}", "client": f"MO-C-{tag}", "tag": tag}
    now = datetime.now(timezone.utc)
    await get_users_col().insert_many([
        {"_id": ids["lawyer"], "role": "lawyer", "is_active": True, "email": f"{ids['lawyer']}@t.invalid",
         "full_name": "Adv Modules", "province": "punjab", "created_at": now,
         "lawyer_profile": {"specializations": ["civil"], "kyc_verified": True, "bar_number": "PBA-MO",
                            "availability": True}},
        {"_id": ids["client"], "role": "client", "is_active": True, "email": f"{ids['client']}@t.invalid",
         "full_name": "Client Modules", "created_at": now},
    ])
    yield ids
    await get_users_col().delete_many({"_id": {"$in": [ids["lawyer"], ids["client"]]}})
    await get_appointments_col().delete_many({"lawyer_id": ids["lawyer"]})
    await get_cases_col().delete_many({"_id": {"$regex": f"^MO-{tag}"}})


async def _off(user_id, key):
    from app.db.collections import get_users_col
    await get_users_col().update_one({"_id": user_id}, {"$set": {f"module_overrides.{key}": False}})


def _pkt(days: int, hh: int) -> datetime:
    day = (datetime.now(policy.SCHEDULE_TZ) + timedelta(days=days)).date()
    return datetime(day.year, day.month, day.day, hh, tzinfo=policy.SCHEDULE_TZ).astimezone(timezone.utc)


async def _book(world):
    from app.services import appointment_service
    return await appointment_service.book_appointment(
        client_id=world["client"], lawyer_id=world["lawyer"], case_id=None,
        scheduled_at=_pkt(5, 11), duration_minutes=60, mode=AppointmentMode.VIDEO, notes=None)


async def test_booking_a_lawyer_whose_appointments_are_off_is_refused(world):
    await _off(world["lawyer"], "appointments")
    with pytest.raises(ConflictError, match="isn't taking appointments"):
        await _book(world)


async def test_booking_still_works_when_only_another_module_is_off(world):
    await _off(world["lawyer"], "caselaw")
    assert (await _book(world))["status"] == "pending"


async def test_the_directory_says_which_flows_are_off(world):
    from app.services import lawyer_service
    await _off(world["lawyer"], "appointments")
    await _off(world["lawyer"], "documents")
    page = await lawyer_service.search_lawyers(
        province=None, case_type=None, specialization=None, min_rating=0.0, availability=None,
        page=1, page_size=50, q="Adv Modules", bar_number=None, sort=None)
    row = next(r for r in page.items if r["_id"] == world["lawyer"])
    assert sorted(row["modules_off"]) == ["appointments", "documents"]


async def test_an_agreement_to_a_signer_with_agreements_off_is_refused(world):
    from app.services import agreement_service
    await _off(world["client"], "agreements")
    with pytest.raises(ConflictError, match="can't receive agreements"):
        await agreement_service._resolve_parties([world["lawyer"], world["client"]], world["lawyer"])
    # Turned off for the CREATOR only: not this check's business (the router's
    # module_guard refuses the creator before this runs).
    from app.db.collections import get_users_col
    await get_users_col().update_one({"_id": world["client"]}, {"$unset": {"module_overrides": ""}})
    await _off(world["lawyer"], "agreements")
    ids, *_ = await agreement_service._resolve_parties([world["lawyer"], world["client"]], world["lawyer"])
    assert world["client"] in ids


async def test_a_meeting_proposal_to_a_client_without_my_cases_is_refused(world):
    from app.db.collections import get_cases_col
    from app.services import meeting_proposal_service as mp
    case_id = f"MO-{world['tag']}-case"
    await get_cases_col().insert_one({"_id": case_id, "client_id": world["client"],
                                      "lawyer_id": world["lawyer"], "status": "open"})
    await _off(world["client"], "tracking")
    with pytest.raises(ConflictError, match="can't see meeting proposals"):
        await mp.propose(world["lawyer"], {"case_id": case_id, "options": [_pkt(5, 11)], "duration_minutes": 60})


async def test_an_unreadable_setting_never_blocks(world, monkeypatch):
    from app.services import modules
    await _off(world["lawyer"], "appointments")

    async def boom():
        raise RuntimeError("settings store down")
    monkeypatch.setattr(modules, "role_defaults", boom)
    assert (await _book(world))["status"] == "pending", "fails open, like is_on"


async def test_the_hire_request_checks_the_lawyers_cases_module():
    """Source check: the hire path needs a completed consultation to reach,
    so the order is asserted here and the helper is exercised above."""
    import inspect
    from app.services import engagement_service
    src = inspect.getsource(engagement_service.request_engagement)
    assert 'assert_counterpart_on(lawyer, "cases")' in src
    assert src.index('_get_verified_lawyer(data["lawyer_id"])') < src.index('assert_counterpart_on(lawyer, "cases")')
