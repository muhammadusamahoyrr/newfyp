"""Payment QA fixes (2026-12-09), the server's side.

#2 a recent checkout is reused; #3 review flags reach the admins once; #4 no
fee on an ended case; #6 lawyer cancel, admin refund record, admin review
done; #13 money taken after expiry is flagged (only on the write that paid it); #14 whole rupees
and half-up platform fee; #15 summary pending = still payable; #17 request_id
retries; #19 hearing_id on the case, a replay of the paying event is no
"second capture".
"""
import secrets
from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import AppValidationError, ConflictError, ForbiddenError

pytestmark = pytest.mark.integration


@pytest.fixture
async def world(app_indexes, monkeypatch):
    from app.db.collections import (get_agreements_col, get_cases_col, get_engagements_col,
                                    get_notifications_col, get_payment_events_col, get_payments_col,
                                    get_users_col)
    monkeypatch.setattr("app.core.config.settings.payments_dry_run", True)
    tag = secrets.token_hex(4)
    now = datetime.now(timezone.utc)
    lawyer, other, client, admin = f"PQ-L-{tag}", f"PQ-L2-{tag}", f"PQ-C-{tag}", f"PQ-A-{tag}"
    await get_users_col().insert_many([
        {"_id": u, "role": r, "is_active": True, "email": f"{u.lower()}@test.invalid",
         "full_name": n, "created_at": now}
        for u, r, n in ((lawyer, "lawyer", "Adv Pay"), (other, "lawyer", "Adv Other"),
                        (client, "client", "Client Pay"), (admin, "admin", "Admin Pay"))])
    case_id, eng_id, agr_id = f"PQ-K-{tag}", f"PQ-E-{tag}", f"PQ-A-{tag}"
    await get_cases_col().insert_one({
        "_id": case_id, "lawyer_id": lawyer, "client_id": client, "title": "Pay case",
        "case_number": f"PQ/{tag}", "status": "in_progress", "created_at": now,
        "hearing_dates": [{"_id": "H1", "date": now + timedelta(days=5)}]})
    await get_agreements_col().insert_one({
        "_id": agr_id, "case_id": case_id, "engagement_id": eng_id, "status": "executed",
        "parties": [{"user_id": lawyer, "signed": True}, {"user_id": client, "signed": True}],
        "created_at": now})
    await get_engagements_col().insert_one({
        "_id": eng_id, "case_id": case_id, "lawyer_id": lawyer, "client_id": client,
        "status": "accepted", "fee_amount": 50_000, "fee_type": "fixed", "agreement_id": agr_id,
        "created_at": now})
    ids = {"lawyer": lawyer, "other": other, "client": client, "admin": admin,
           "case": case_id, "eng": eng_id}
    yield ids
    pids = [p["_id"] async for p in get_payments_col().find({"case_id": case_id}, {"_id": 1})]
    await get_payments_col().delete_many({"case_id": case_id})
    await get_payment_events_col().delete_many({"payment_id": {"$in": pids}})
    await get_cases_col().delete_one({"_id": case_id})
    await get_engagements_col().delete_one({"_id": eng_id})
    await get_agreements_col().delete_one({"_id": agr_id})
    await get_notifications_col().delete_many({"user_id": {"$in": [lawyer, other, client, admin]}})
    await get_users_col().delete_many({"_id": {"$in": [lawyer, other, client, admin]}})


async def _fee(w, amount=50_000, **extra):
    from app.services import payment_service as ps
    return await ps.create_fee_request(w["lawyer"], {"case_id": w["case"], "amount": amount,
                                                     "purpose": "professional_fee", "engagement_id": w["eng"], **extra})


# ---- #4 #14 #17 #19 raising a fee --------------------------------------------

async def test_no_fee_on_an_ended_case(world):
    from app.db.collections import get_cases_col
    await get_cases_col().update_one({"_id": world["case"]}, {"$set": {"status": "closed"}})
    with pytest.raises(AppValidationError, match="has ended"):
        await _fee(world)


async def test_whole_rupees_and_half_up_platform_fee(world):
    for bad in (10.5, 0.5):
        with pytest.raises(AppValidationError, match="whole rupees"):
            await _fee(world, amount=bad)
    fee = await _fee(world, amount=50)
    assert fee["platform_fee"] == 3 and fee["net_to_payee"] == 47   # 2.5 rounds up


async def test_a_retried_request_returns_the_first_fee(world):
    from app.db.collections import get_payments_col
    a = await _fee(world, request_id="req-1")
    b = await _fee(world, request_id="req-1")
    assert a["id"] == b["id"]
    assert await get_payments_col().count_documents({"case_id": world["case"]}) == 1


async def test_a_hearing_must_be_on_the_case(world):
    with pytest.raises(AppValidationError, match="not on this case"):
        await _fee(world, hearing_id="NOPE")
    fee = await _fee(world, hearing_id="H1")
    assert fee["hearing_id"] == "H1"


# ---- #2 checkout reuse ---------------------------------------------------------

async def test_a_recent_checkout_is_reused(world):
    from app.db.collections import get_payments_col
    from app.services import payment_service as ps
    fee = await _fee(world)
    first = await ps.create_checkout(fee["id"], world["client"])
    second = await ps.create_checkout(fee["id"], world["client"])
    assert second.get("reused") is True and second["checkout_url"] == first["checkout_url"]
    row = await get_payments_col().find_one({"_id": fee["id"]})
    assert len(row.get("provider_refs") or []) == 1


# ---- #3 #19 review flags ------------------------------------------------------

async def test_a_second_capture_is_flagged_and_admins_told_once(world):
    from app.db.collections import get_notifications_col, get_payments_col
    from app.services import payment_service as ps
    fee = await _fee(world)
    await ps.create_checkout(fee["id"], world["client"])
    await ps.mock_pay(fee["id"], world["client"])
    payment = await get_payments_col().find_one({"_id": fee["id"]})
    await ps._settle(payment, "evt-second-1", "paid")
    await ps._settle(payment, "evt-second-2", "paid")
    row = await get_payments_col().find_one({"_id": fee["id"]})
    assert row["needs_payment_review"] is True
    notes = await get_notifications_col().count_documents({"user_id": world["admin"], "type": "payment_needs_review"})
    assert notes == 1
    listed = await ps.admin_list_payments(None)
    mine = next(r for r in listed["items"] if r["id"] == fee["id"])
    assert mine["needs_review"] is True and mine["review_reasons"]
    cleared = await ps.admin_clear_review(fee["id"], world["admin"])
    assert cleared.get("needs_payment_review") is False


async def test_a_replay_of_the_paying_event_is_not_a_second_capture(world):
    from app.db.collections import get_payment_events_col, get_payments_col
    from app.services import payment_service as ps
    fee = await _fee(world)
    await ps.create_checkout(fee["id"], world["client"])
    await ps.mock_pay(fee["id"], world["client"])
    row = await get_payments_col().find_one({"_id": fee["id"]})
    await get_payment_events_col().delete_many({"event_id": row["event_id"]})   # its dedup record aged out
    await ps._settle(row, row["event_id"], "paid")
    again = await get_payments_col().find_one({"_id": fee["id"]})
    assert not again.get("needs_payment_review")


# ---- #6 cancel and refund -----------------------------------------------------

async def test_the_lawyer_cancels_an_unpaid_fee(world):
    from app.db.collections import get_notifications_col
    from app.services import payment_service as ps
    fee = await _fee(world)
    with pytest.raises(ForbiddenError):
        await ps.cancel_fee_request(fee["id"], world["other"])
    out = await ps.cancel_fee_request(fee["id"], world["lawyer"], "Raised twice")
    assert out["status"] == "cancelled"
    assert await get_notifications_col().count_documents({"user_id": world["client"], "type": "payment_cancelled"}) == 1
    with pytest.raises(ConflictError):
        await ps.create_checkout(fee["id"], world["client"])


async def test_a_fee_being_paid_cannot_be_cancelled(world):
    from app.services import payment_service as ps
    fee = await _fee(world)
    await ps.create_checkout(fee["id"], world["client"])
    with pytest.raises(ConflictError, match="started paying"):
        await ps.cancel_fee_request(fee["id"], world["lawyer"])


async def test_a_refund_is_recorded_and_leaves_the_earnings(world):
    from app.services import payment_service as ps
    fee = await _fee(world, amount=1000)
    await ps.create_checkout(fee["id"], world["client"])
    await ps.mock_pay(fee["id"], world["client"])
    before = await ps.payment_summary(world["lawyer"], "lawyer")
    with pytest.raises(AppValidationError):
        await ps.admin_record_refund(fee["id"], world["admin"], "no")
    out = await ps.admin_record_refund(fee["id"], world["admin"], "Refunded in the Safepay dashboard")
    assert out["status"] == "refunded"
    after = await ps.payment_summary(world["lawyer"], "lawyer")
    assert after["earned"] == before["earned"] - 1000


# ---- #13 #15 ------------------------------------------------------------------

async def test_pending_counts_what_is_still_payable(world):
    from app.db.collections import get_payments_col
    from app.services import payment_service as ps
    live = await _fee(world, amount=100)
    failed = await _fee(world, amount=200)
    lapsed = await _fee(world, amount=400)
    await get_payments_col().update_one({"_id": failed["id"]}, {"$set": {"status": "failed"}})
    await get_payments_col().update_one({"_id": lapsed["id"]},
                                        {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(days=1)}})
    s = await ps.payment_summary(world["client"], "client")
    assert s["pending"] == 300


async def test_paid_after_expiry_settles_but_is_flagged(world):
    from app.db.collections import get_payments_col
    from app.services import payment_service as ps
    fee = await _fee(world)
    await ps.create_checkout(fee["id"], world["client"])
    await get_payments_col().update_one({"_id": fee["id"]},
                                        {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(hours=1)}})
    row = await get_payments_col().find_one({"_id": fee["id"]})
    class _P:
        name = "mock"
        async def verify_and_parse_webhook(self, headers, body):
            return {"provider_ref": row["provider_ref"], "status": "paid", "event_id": "evt-late-1"}
    import app.services.payment_service as mod
    orig = mod.get_provider
    mod.get_provider = lambda: _P()
    try:
        await ps.handle_webhook({}, b"{}")
    finally:
        mod.get_provider = orig
    after = await get_payments_col().find_one({"_id": fee["id"]})
    assert after["status"] == "paid"
    reasons = [r["reason"] for r in after.get("review_reasons") or []]
    assert reasons == ["it was paid after the request had expired"]
