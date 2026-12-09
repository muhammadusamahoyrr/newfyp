"""Payment QA, second pass (2026-12-09).

#1 #2 a withdrawn or refunded payment never settles to PAID (mock or event);
money for it is flagged instead; #6 a deactivated lawyer's fees are not paid
and are withdrawn; #7 a duplicate refund keeps the fee paid; #8 an abandoned
checkout no longer blocks withdrawing.
"""
from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import ConflictError

from tests.test_payment_qa_fixes_2026_12_09 import _fee, world  # noqa: F401  (fixture)

pytestmark = pytest.mark.integration


async def _row(pid):
    from app.db.collections import get_payments_col
    return await get_payments_col().find_one({"_id": pid})


async def test_a_withdrawn_fee_cannot_be_paid_or_settled(world):
    from app.services import payment_service as ps
    fee = await _fee(world)
    await ps.cancel_fee_request(fee["id"], world["lawyer"])
    with pytest.raises(ConflictError, match="withdrawn"):
        await ps.mock_pay(fee["id"], world["client"])
    out = await ps._settle(await _row(fee["id"]), f"evt-late-{fee['id']}", "paid")
    assert out.get("refused") is True
    row = await _row(fee["id"])
    assert row["status"] == "cancelled" and row["needs_payment_review"] is True


async def test_a_refunded_fee_does_not_become_paid_again(world):
    from app.services import payment_service as ps
    fee = await _fee(world)
    await ps.mock_pay(fee["id"], world["client"])
    await ps.admin_record_refund(fee["id"], world["admin"], "Refunded at the gateway")
    out = await ps._settle(await _row(fee["id"]), f"evt-new-{fee['id']}", "paid")
    assert out.get("refused") is True and (await _row(fee["id"]))["status"] == "refunded"


async def test_a_duplicate_refund_keeps_the_fee_paid(world):
    from app.services import payment_service as ps
    fee = await _fee(world)
    await ps.mock_pay(fee["id"], world["client"])
    await ps.admin_record_refund(fee["id"], world["admin"], "Second charge returned", scope="duplicate")
    row = await _row(fee["id"])
    assert row["status"] == "paid" and len(row["duplicate_refunds"]) == 1


async def test_a_deactivated_lawyers_fees_are_withdrawn_and_unpayable(world):
    from app.db.collections import get_users_col
    from app.services import payment_service as ps
    fee = await _fee(world)
    await get_users_col().update_one({"_id": world["lawyer"]}, {"$set": {"is_active": False}})
    with pytest.raises(ConflictError, match="no longer on the platform"):
        await ps.mock_pay(fee["id"], world["client"])
    assert await ps.cancel_open_fees_for_lawyer(world["lawyer"], "lawyer_deactivated") == 1
    assert (await _row(fee["id"]))["status"] == "cancelled"


async def test_an_abandoned_checkout_can_be_withdrawn(world):
    from app.db.collections import get_payments_col
    from app.services import payment_service as ps
    fee = await _fee(world)
    await get_payments_col().update_one({"_id": fee["id"]}, {"$set": {
        "status": "pending", "checkout_started_at": datetime.now(timezone.utc) - timedelta(minutes=5)}})
    with pytest.raises(ConflictError, match="started paying"):
        await ps.cancel_fee_request(fee["id"], world["lawyer"])
    await get_payments_col().update_one({"_id": fee["id"]}, {"$set": {
        "checkout_started_at": datetime.now(timezone.utc) - timedelta(hours=2)}})
    out = await ps.cancel_fee_request(fee["id"], world["lawyer"])
    assert out["status"] == "cancelled"
