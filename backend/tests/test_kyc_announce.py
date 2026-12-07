"""A lawyer who finishes onboarding is announced to every admin (2026-12-07).

Before this the admin learned of a waiting lawyer only from the sidebar count.
Now each active admin gets ONE kyc_submitted notification per submission; the
decision is sent to the lawyer as before.
"""
import secrets

import pytest

from app.services.kyc_announce import ready_for_review


def _lawyer(**over):
    base = {"role": "lawyer", "is_active": True, "province": "punjab",
            "lawyer_profile": {"bar_number": "PBC/1/2020", "specializations": ["civil"],
                               "kyc_verified": False, "kyc_status": "pending"}}
    lp = over.pop("lp", {})
    base.update(over)
    base["lawyer_profile"] = {**base["lawyer_profile"], **lp}
    return base


# ── who counts as ready ──────────────────────────────────────────────────────

def test_a_complete_waiting_profile_is_ready():
    assert ready_for_review(_lawyer())


@pytest.mark.parametrize("user", [
    _lawyer(province=None),                                   # approval would be refused
    _lawyer(lp={"specializations": []}),
    _lawyer(lp={"bar_number": "  "}),
    _lawyer(lp={"kyc_verified": True, "kyc_status": "approved"}),   # auto-approved / decided
    _lawyer(lp={"kyc_status": "rejected"}),                   # only Resubmit re-opens
    _lawyer(is_active=False),
    _lawyer(role="client"),
    None,
])
def test_anything_less_is_not_announced(user):
    assert not ready_for_review(user)


def test_a_profile_from_before_kyc_status_existed_counts_as_waiting():
    u = _lawyer()
    del u["lawyer_profile"]["kyc_status"]
    assert ready_for_review(u)


# ── end to end ───────────────────────────────────────────────────────────────

@pytest.fixture
async def world(mongo):
    from app.db.collections import get_notifications_col, get_users_col
    t = secrets.token_hex(4)
    A1, A2, AOFF, L = f"KA-A1-{t}", f"KA-A2-{t}", f"KA-AOFF-{t}", f"KA-L-{t}"
    admin = lambda uid, active=True: {"_id": uid, "role": "admin", "email": f"{uid.lower()}@example.com",
                                      "full_name": "Admin", "is_active": active}
    await get_users_col().insert_many([
        admin(A1), admin(A2), admin(AOFF, active=False),
        # Just signed up with approval by an admin: pending, nothing filled in.
        {"_id": L, "role": "lawyer", "email": f"{L.lower()}@example.com", "full_name": "Sana Advocate",
         "is_active": True, "lawyer_profile": {"kyc_verified": False, "kyc_status": "pending"}},
    ])
    ids = [A1, A2, AOFF, L]
    yield {"A1": A1, "A2": A2, "AOFF": AOFF, "L": L, "t": t}
    await get_users_col().delete_many({"_id": {"$in": ids}})
    await get_notifications_col().delete_many({"user_id": {"$in": ids}})


async def _notices(user_id, type_):
    from app.db.collections import get_notifications_col
    return [n async for n in get_notifications_col().find({"user_id": user_id, "type": type_})]


async def _onboard(w):
    """What the wizard does: the two saves, in either order."""
    from app.services import user_service
    await user_service.update_lawyer_profile(w["L"], {"bar_number": f"PBC/{w['t']}/2020", "specializations": ["family"]})
    await user_service.update_profile(w["L"], {"province": "sindh"})


@pytest.mark.integration
async def test_finishing_onboarding_tells_every_active_admin_once(world):
    from app.services import user_service
    await user_service.update_lawyer_profile(world["L"], {"bar_number": f"PBC/{world['t']}/2020", "specializations": ["family"]})
    # Not yet: without a province the admin could not approve it.
    assert await _notices(world["A1"], "kyc_submitted") == []

    await user_service.update_profile(world["L"], {"province": "sindh"})
    for admin in (world["A1"], world["A2"]):
        (n,) = await _notices(admin, "kyc_submitted")
        assert n["payload"] == {"lawyer_id": world["L"]}
        assert "Sana Advocate" in n["body"] and f"PBC/{world['t']}/2020" in n["body"]
    assert await _notices(world["AOFF"], "kyc_submitted") == [], "an inactive admin is not told"

    # Editing the profile again is the same submission: no second notice.
    await user_service.update_lawyer_profile(world["L"], {"bio": "Family law, Karachi."})
    await user_service.update_profile(world["L"], {"province": "punjab"})
    assert len(await _notices(world["A1"], "kyc_submitted")) == 1


@pytest.mark.integration
async def test_the_saves_in_the_other_order_announce_too(world):
    from app.services import user_service
    await user_service.update_profile(world["L"], {"province": "sindh"})
    assert await _notices(world["A1"], "kyc_submitted") == []
    await user_service.update_lawyer_profile(world["L"], {"bar_number": f"PBC/{world['t']}/2020", "specializations": ["family"]})
    assert len(await _notices(world["A1"], "kyc_submitted")) == 1


@pytest.mark.integration
async def test_parallel_saves_announce_once(world):
    import asyncio

    from app.services import kyc_announce
    from app.db.collections import get_users_col
    await get_users_col().update_one({"_id": world["L"]}, {"$set": {
        "province": "sindh", "lawyer_profile.bar_number": f"PBC/{world['t']}/2020",
        "lawyer_profile.specializations": ["family"]}})
    results = await asyncio.gather(*[kyc_announce.announce_if_ready(world["L"]) for _ in range(5)])
    assert results.count(True) == 1
    assert len(await _notices(world["A1"], "kyc_submitted")) == 1


@pytest.mark.integration
async def test_approval_tells_the_lawyer_and_a_rejection_then_resubmission_tells_the_admins_again(world):
    from app.services import admin_service, user_service
    await _onboard(world)
    actor = {"_id": world["A1"], "email": "a1@example.com"}

    await admin_service.process_kyc(world["L"], False, "Upload a clear bar certificate", actor=actor)
    (rej,) = await _notices(world["L"], "kyc_rejected")
    assert "Upload a clear bar certificate" in rej["body"]

    await user_service.resubmit_kyc(world["L"])
    assert len(await _notices(world["A1"], "kyc_submitted")) == 2, "a resubmission is a new submission"

    await admin_service.process_kyc(world["L"], True, None, actor=actor)
    assert len(await _notices(world["L"], "kyc_approved")) == 1
    # Approved: further edits announce nothing.
    await user_service.update_lawyer_profile(world["L"], {"bio": "Updated"})
    assert len(await _notices(world["A1"], "kyc_submitted")) == 2


@pytest.mark.integration
async def test_an_auto_approved_lawyer_is_never_announced(world):
    from app.db.collections import get_users_col
    from app.services import user_service
    await get_users_col().update_one({"_id": world["L"]}, {"$set": {
        "lawyer_profile.kyc_verified": True, "lawyer_profile.kyc_status": "approved",
        "lawyer_profile.kyc_auto_approved": True}})
    await _onboard(world)
    assert await _notices(world["A1"], "kyc_submitted") == []


@pytest.mark.integration
async def test_a_failing_notice_never_fails_the_lawyers_save(world, monkeypatch):
    from app.services import notification_service, user_service

    async def boom(*a, **k):
        raise RuntimeError("notification store down")
    monkeypatch.setattr(notification_service, "create_notification", boom)
    await _onboard(world)   # must not raise
    me = await user_service.get_profile(world["L"])
    assert me["province"] == "sindh" and me["lawyer_profile"]["specializations"] == ["family"]
