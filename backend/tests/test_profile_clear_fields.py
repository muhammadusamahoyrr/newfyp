"""Clearing a profile field (2026-12-08).

PATCH /users/me and /users/me/lawyer-profile dropped every null
(`exclude_none`), so a lawyer who emptied their bio, fee or address saw
"Profile updated" and got the old value back on reload. A null now clears;
what matching and verification depend on is refused with a reason instead.
"""
import secrets
from datetime import datetime, timezone

import pytest

from app.core.exceptions import AppValidationError

pytestmark = pytest.mark.integration


@pytest.fixture
async def lawyer(app_indexes):
    from app.db.collections import get_users_col
    _id = f"PC-L-{secrets.token_hex(4)}"
    await get_users_col().insert_one({
        "_id": _id, "role": "lawyer", "is_active": True, "email": f"{_id}@t.invalid",
        "full_name": "Adv Clear", "phone": "+923001234567", "province": "punjab",
        "created_at": datetime.now(timezone.utc),
        "lawyer_profile": {"kyc_verified": True, "kyc_status": "approved", "bar_number": "PBA-77",
                           "specializations": ["civil"], "bio": "Old bio " * 6, "hourly_rate": 5000,
                           "experience_years": 9, "address": "Lahore", "lat": 31.5, "lng": 74.3}})
    yield _id
    await get_users_col().delete_many({"_id": _id})


async def _me(_id):
    from app.db.collections import get_users_col
    return await get_users_col().find_one({"_id": _id})


async def test_cleared_optional_fields_are_really_cleared(lawyer):
    from app.api.v1.routes import users as r
    from app.schemas.user import LawyerProfileUpdate, UserUpdate
    await r.update_me(UserUpdate(phone=None), current_user=await _me(lawyer))
    await r.update_lawyer_profile(
        LawyerProfileUpdate(bio=None, hourly_rate=None, experience_years=None, address=None),
        current_user=await _me(lawyer))
    u = await _me(lawyer)
    lp = u["lawyer_profile"]
    assert u["phone"] is None
    assert lp["bio"] is None and lp["hourly_rate"] is None and lp["experience_years"] is None
    assert lp["address"] is None and lp["lat"] is None and lp["lng"] is None, "the map pin goes with the address"
    assert lp["kyc_status"] == "approved", "clearing optional fields must not re-open verification"


async def test_fields_not_sent_are_left_alone(lawyer):
    from app.api.v1.routes import users as r
    from app.schemas.user import LawyerProfileUpdate
    await r.update_lawyer_profile(LawyerProfileUpdate(hourly_rate=6000), current_user=await _me(lawyer))
    lp = (await _me(lawyer))["lawyer_profile"]
    assert lp["hourly_rate"] == 6000 and lp["bio"].startswith("Old bio") and lp["bar_number"] == "PBA-77"


@pytest.mark.parametrize("body, needle", [
    ({"province": None}, "province"),
])
async def test_a_lawyer_cannot_clear_their_province(lawyer, body, needle):
    from app.api.v1.routes import users as r
    from app.schemas.user import UserUpdate
    with pytest.raises(AppValidationError, match=needle):
        await r.update_me(UserUpdate(**body), current_user=await _me(lawyer))
    assert (await _me(lawyer))["province"] == "punjab"


@pytest.mark.parametrize("body, needle", [
    ({"bar_number": None}, "Bar enrolment number"),
    ({"specializations": None}, "practice area"),
    ({"specializations": []}, "practice area"),
])
async def test_matching_fields_are_refused_not_silently_kept(lawyer, body, needle):
    from app.api.v1.routes import users as r
    from app.schemas.user import LawyerProfileUpdate
    with pytest.raises(AppValidationError, match=needle):
        await r.update_lawyer_profile(LawyerProfileUpdate(**body), current_user=await _me(lawyer))
    lp = (await _me(lawyer))["lawyer_profile"]
    assert lp["bar_number"] == "PBA-77" and lp["specializations"] == ["civil"]


async def test_onboarding_nulls_on_an_empty_profile_are_a_no_op(lawyer):
    """Onboarding sends null for blanks; on a fresh profile that is not an error."""
    from app.api.v1.routes import users as r
    from app.db.collections import get_users_col
    from app.schemas.user import LawyerProfileUpdate, UserUpdate
    await get_users_col().update_one({"_id": lawyer}, {"$unset": {"province": "", "lawyer_profile.bar_number": "",
                                                                  "lawyer_profile.specializations": ""}})
    await r.update_me(UserUpdate(full_name=None, province=None), current_user=await _me(lawyer))
    await r.update_lawyer_profile(LawyerProfileUpdate(bar_number=None, specializations=None, availability=None,
                                                      bio="New bio"), current_user=await _me(lawyer))
    u = await _me(lawyer)
    assert u["full_name"] == "Adv Clear" and "province" not in u
    assert u["lawyer_profile"]["bio"] == "New bio" and "availability" not in u["lawyer_profile"]


async def test_a_client_may_still_clear_their_province(app_indexes):
    from app.api.v1.routes import users as r
    from app.db.collections import get_users_col
    from app.schemas.user import UserUpdate
    _id = f"PC-C-{secrets.token_hex(4)}"
    await get_users_col().insert_one({"_id": _id, "role": "client", "is_active": True,
                                      "email": f"{_id}@t.invalid", "full_name": "Client", "province": "sindh"})
    try:
        await r.update_me(UserUpdate(province=None), current_user=await _me(_id))
        assert (await _me(_id))["province"] is None
    finally:
        await get_users_col().delete_many({"_id": _id})


@pytest.mark.parametrize("name", ["", "A", "x" * 101, "   "])
def test_an_admin_cannot_save_an_empty_or_huge_name(name):
    """2026-12-08: AdminUserUpdate.full_name had no bounds."""
    from pydantic import ValidationError
    from app.schemas.admin import AdminUserUpdate
    with pytest.raises(ValidationError):
        AdminUserUpdate(full_name=name)
    assert AdminUserUpdate(full_name="  Zeeshan Akhtar ").full_name == "Zeeshan Akhtar"
    assert AdminUserUpdate(role="client").full_name is None
