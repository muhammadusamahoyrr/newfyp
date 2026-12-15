"""Lawyer monitoring says where each lawyer's KYC stands (2026-12-04).

The table showed "2 pending" (every lawyer not yet verified) while the KYC
queue was empty: one was a closed account, one had never given a bar number.
Each row now carries `kyc_state`, and "waiting" is read from the same filter
as the KYC queue, so the two can no longer disagree.
"""
import pytest

pytestmark = pytest.mark.integration

IDS = ["MON-VER", "MON-WAIT", "MON-REJ", "MON-NOBAR", "MON-CLOSED"]


def _lawyer(_id, *, active=True, verified=False, status="pending", bar="default"):
    # Bar numbers are unique (uniq_bar_number), so each probe gets its own.
    if bar == "default":
        bar = f"BAR-{_id}"
    return {"_id": _id, "role": "lawyer", "email": f"{_id.lower()}@x.example",
            "full_name": _id, "is_active": active, "password_hash": "x",
            "lawyer_profile": {"bar_number": bar, "kyc_verified": verified, "kyc_status": status,
                               "specializations": [], "rating": 0.0, "total_reviews": 0}}


@pytest.fixture
async def lawyers(mongo):
    from app.db.collections import get_users_col
    await get_users_col().insert_many([
        _lawyer("MON-VER", verified=True, status="approved"),
        _lawyer("MON-WAIT"),
        _lawyer("MON-REJ", status="rejected"),
        _lawyer("MON-NOBAR", bar=None),
        _lawyer("MON-CLOSED", active=False),
    ])
    yield
    await get_users_col().delete_many({"_id": {"$in": IDS}})


async def test_each_lawyer_row_says_where_its_kyc_stands(lawyers):
    from app.services import admin_service
    rows = {r["_id"]: r for r in await admin_service.list_lawyers_monitoring() if r["_id"] in IDS}
    assert {k: r["kyc_state"] for k, r in rows.items()} == {
        "MON-VER": "verified",
        "MON-WAIT": "waiting",
        "MON-REJ": "rejected",
        "MON-NOBAR": "not_submitted",
        "MON-CLOSED": "closed",
    }


async def test_waiting_is_exactly_the_kyc_queue(lawyers):
    from app.services import admin_service
    queue = {u["_id"] for u in await admin_service.list_pending_kyc()}
    waiting = {r["_id"] for r in await admin_service.list_lawyers_monitoring() if r["kyc_state"] == "waiting"}
    assert waiting == queue
    assert "MON-WAIT" in waiting and not waiting & {"MON-NOBAR", "MON-CLOSED", "MON-REJ"}


async def test_the_route_keeps_kyc_state(lawyers):
    from app.schemas.admin import LawyerMonitoringItem
    from app.services import admin_service
    row = next(r for r in await admin_service.list_lawyers_monitoring() if r["_id"] == "MON-REJ")
    assert LawyerMonitoringItem.model_validate(row).kyc_state == "rejected"


async def test_stored_nulls_do_not_fail_the_whole_list(mongo):
    """2026-12-13: one lawyer stored `experience_years: null` (a closed account)
    and the route's response model rejected it, so the WHOLE list 500'd and
    the admin Users page showed 'Verified 0' and 'Blocked or closed 0'."""
    from app.db.collections import get_users_col
    from app.schemas.admin import LawyerMonitoringItem
    from app.services import admin_service
    doc = _lawyer("MON-NULLS", active=False)
    doc["lawyer_profile"].update({"experience_years": None, "rating": None,
                                  "total_reviews": None, "specializations": None})
    await get_users_col().insert_one(doc)
    try:
        row = next(r for r in await admin_service.list_lawyers_monitoring() if r["_id"] == "MON-NULLS")
        item = LawyerMonitoringItem.model_validate(row)
        assert (item.experience_years, item.rating, item.total_reviews, item.specializations) == (0, 0.0, 0, [])
    finally:
        await get_users_col().delete_one({"_id": "MON-NULLS"})
