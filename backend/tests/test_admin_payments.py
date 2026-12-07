"""Admin Payments page (2026-12-05): a read-only view of every payment.

- the list carries names, case and money split, never settlement plumbing;
- a request still payable past its expiry shows as expired; created/pending
  show as waiting;
- the period filter keeps what was asked OR paid inside it;
- both routes are admin-only, and the admin's receipt is the payer's receipt.
"""
import secrets
from datetime import datetime, timedelta, timezone

import pytest

from app.services import payment_service

NOW = datetime(2026, 12, 5, 9, 40, tzinfo=timezone.utc)


def test_the_admin_sees_waiting_expired_and_final_states():
    s = payment_service.admin_status
    assert s({"status": "created", "expires_at": NOW + timedelta(days=1)}, NOW) == "waiting"
    assert s({"status": "pending", "expires_at": NOW + timedelta(days=1)}, NOW) == "waiting"
    assert s({"status": "created", "expires_at": NOW - timedelta(days=1)}, NOW) == "expired"
    # mongo hands back naive UTC datetimes
    assert s({"status": "created", "expires_at": (NOW - timedelta(days=1)).replace(tzinfo=None)}, NOW) == "expired"
    assert s({"status": "failed", "expires_at": NOW - timedelta(days=1)}, NOW) == "expired"
    assert s({"status": "failed", "expires_at": NOW + timedelta(days=1)}, NOW) == "failed"
    assert s({"status": "paid", "expires_at": NOW - timedelta(days=9)}, NOW) == "paid"
    assert s({"status": "refunded"}, NOW) == "refunded"


def test_both_payment_routes_are_admin_only():
    from app.api.v1.routes.admin import router
    from app.dependencies import require_admin
    wanted = {"/admin/payments", "/admin/payments/{payment_id}/receipt"}
    found = {}
    for r in router.routes:
        path = getattr(r, "path", "")
        if path in wanted or path.replace("/admin", "", 1) in {w.replace("/admin", "", 1) for w in wanted}:
            found[path] = any(d.call is require_admin for d in r.dependant.dependencies)
    assert len(found) == 2 and all(found.values()), found


@pytest.mark.integration
async def test_the_list_is_read_only_shaped_and_follows_the_period(mongo):
    from app.db.collections import get_payments_col
    t = secrets.token_hex(4)
    now = datetime.now(timezone.utc)
    base = {"currency": "PKR", "kind": "fee", "purpose": "professional_fee", "take_rate": 0.05,
            "provider": "safepay", "provider_ref": "SECRET-REF", "checkout_url": "https://pay/secret",
            "event_id": "evt-secret", "created_by": "L1",
            "payer_snapshot": {"id": "C1", "name": "Client Person"},
            "payee_snapshot": {"id": "L1", "name": "Adv. Person"},
            "case_snapshot": {"id": "K1", "title": "Rent dispute", "case_number": "AAI-1"}, "case_id": "K1"}
    rows = [
        {**base, "_id": f"AP-paid-{t}", "status": "paid", "amount": 10000.0, "platform_fee": 500.0, "net_to_payee": 9500.0,
         "created_at": now - timedelta(days=3), "paid_at": now - timedelta(days=2), "expires_at": now + timedelta(days=11)},
        {**base, "_id": f"AP-late-{t}", "status": "created", "amount": 5000.0, "platform_fee": 250.0, "net_to_payee": 4750.0,
         "created_at": now - timedelta(days=20), "paid_at": None, "expires_at": now - timedelta(days=6)},
        {**base, "_id": f"AP-old-{t}", "status": "paid", "amount": 7000.0, "platform_fee": 350.0, "net_to_payee": 6650.0,
         "created_at": now - timedelta(days=500), "paid_at": now - timedelta(days=499), "expires_at": None},
    ]
    await get_payments_col().insert_many(rows)
    try:
        out = await payment_service.admin_list_payments(365)
        mine = {r["id"]: r for r in out["items"] if r["id"].endswith(t)}
        assert set(mine) == {f"AP-paid-{t}", f"AP-late-{t}"}, "the 500-day-old payment is outside 12 months"
        paid, late = mine[f"AP-paid-{t}"], mine[f"AP-late-{t}"]
        assert paid["status"] == "paid" and late["status"] == "expired"
        assert paid["payer_name"] == "Client Person" and paid["payee_name"] == "Adv. Person"
        assert paid["case_title"] == "Rent dispute" and paid["case_number"] == "AAI-1"
        assert paid["platform_fee"] == 500.0 and paid["net_to_payee"] == 9500.0
        for r in mine.values():
            for secret in ("provider_ref", "checkout_url", "event_id", "created_by", "provider", "payer_snapshot"):
                assert secret not in r, secret
        assert out["truncated"] is False

        everything = await payment_service.admin_list_payments(None)
        assert f"AP-old-{t}" in {r["id"] for r in everything["items"]}

        one = await payment_service.admin_get_payment(f"AP-paid-{t}")
        assert one["id"] == f"AP-paid-{t}" and "provider_ref" not in one and "checkout_url" not in one
        # Viewing never changes the stored row.
        stored = await get_payments_col().find_one({"_id": f"AP-late-{t}"})
        assert stored["status"] == "created"
    finally:
        await get_payments_col().delete_many({"_id": {"$in": [r["_id"] for r in rows]}})
