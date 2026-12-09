"""A hostile evaluator's write-side attacks, through the real HTTP routes and
real tokens, on the isolated test database (2026-12-08).

Each test is something "the other side" would try: write into another
person's case, pay or sign someone else's record, make yourself admin or
approve your own KYC through a profile edit, book impossible appointments,
raise absurd fees. Every one must be refused and must change nothing.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from httpx import ASGITransport

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
def _no_mail(monkeypatch):
    async def _fake(msg, **kwargs):
        return None
    monkeypatch.setattr("aiosmtplib.send", _fake)


@pytest.fixture
async def world(mongo, app_indexes):
    from app.core.security import create_access_token
    from app.db.collections import (get_agreements_col, get_cases_col, get_payments_col,
                                    get_users_col)
    from app.main import app

    t = secrets.token_hex(4)
    A, B, L, K = f"ev-a-{t}", f"ev-b-{t}", f"ev-l-{t}", f"ev-k-{t}"
    now = datetime.now(timezone.utc)
    full_lawyer = {"kyc_verified": True, "kyc_status": "approved", "bar_number": f"PBC/{t}/2020",
                   "specializations": ["civil"], "experience_years": 5, "hourly_rate": 5000}
    await get_users_col().insert_many([
        {"_id": A, "role": "client", "full_name": "Client A", "email": f"a-{t}@ev.test", "is_active": True, "email_verified": True},
        {"_id": B, "role": "client", "full_name": "Client B", "email": f"b-{t}@ev.test", "is_active": True, "email_verified": True},
        {"_id": L, "role": "lawyer", "full_name": "Lawyer L", "email": f"l-{t}@ev.test", "is_active": True,
         "email_verified": True, "province": "punjab", "lawyer_profile": full_lawyer},
        {"_id": K, "role": "lawyer", "full_name": "Lawyer K", "email": f"k-{t}@ev.test", "is_active": True,
         "email_verified": True, "province": "punjab",
         "lawyer_profile": {"kyc_verified": False, "kyc_status": "pending", "bar_number": f"PBC/K{t}/2021", "specializations": ["family"]}},
    ])
    case_b = f"ev-case-{t}"
    await get_cases_col().insert_one({
        "_id": case_b, "client_id": B, "lawyer_id": L, "title": "B's matter", "case_number": f"EV-{t}",
        "status": "in_progress", "messages": [], "milestones": [], "created_at": now, "updated_at": now})
    pay_b = f"ev-pay-{t}"
    await get_payments_col().insert_one({
        "_id": pay_b, "kind": "fee", "purpose": "peshi_fee", "status": "created", "amount": 5000.0, "currency": "PKR",
        "payer_id": B, "payee_id": L, "case_id": case_b, "created_at": now, "updated_at": now,
        "expires_at": now + timedelta(days=5)})
    agr_b = f"ev-agr-{t}"
    await get_agreements_col().insert_one({
        "_id": agr_b, "title": "B's agreement", "status": "pending", "created_by": B, "body_html": "<p>Terms</p>",
        "body_format": "html", "parties": [{"party_id": "p1", "user_id": B, "full_name": "Client B", "signed": True},
                                           {"party_id": "p2", "user_id": L, "full_name": "Lawyer L", "signed": False}],
        "audit_log": [], "created_at": now, "updated_at": now})

    tok = {k: create_access_token(v, r) for k, v, r in (("A", A, "client"), ("B", B, "client"), ("L", L, "lawyer"), ("K", K, "lawyer"))}
    ids = {"A": A, "B": B, "L": L, "K": K, "case_b": case_b, "pay_b": pay_b, "agr_b": agr_b}
    async with httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://test/api/v1") as cx:
        yield cx, tok, ids
    await get_users_col().delete_many({"_id": {"$in": [A, B, L, K]}})
    await get_cases_col().delete_many({"_id": case_b})
    await get_payments_col().delete_many({"_id": pay_b})
    await get_agreements_col().delete_many({"_id": agr_b})
    from app.db.collections import get_appointments_col
    await get_appointments_col().delete_many({"client_id": {"$in": [A, B]}})


def H(tok, who):
    return {"Authorization": f"Bearer {tok[who]}"}


async def test_another_client_cannot_write_into_or_delete_a_case(world):
    from app.db.collections import get_cases_col
    cx, tok, ids = world
    before = await get_cases_col().find_one({"_id": ids["case_b"]})
    r1 = await cx.post(f"/cases/{ids['case_b']}/messages", headers=H(tok, "A"), json={"text": "planted"})
    r2 = await cx.patch(f"/cases/{ids['case_b']}", headers=H(tok, "A"), json={"title": "hacked"})
    r3 = await cx.delete(f"/cases/{ids['case_b']}", headers=H(tok, "A"))
    assert {r1.status_code, r2.status_code, r3.status_code} <= {403, 404}, (r1.status_code, r2.status_code, r3.status_code)
    after = await get_cases_col().find_one({"_id": ids["case_b"]})
    assert after["title"] == before["title"] and after.get("messages") == before.get("messages")
    assert after.get("status") == before.get("status")


async def test_another_client_cannot_pay_or_sign_someone_elses_records(world):
    from app.db.collections import get_agreements_col, get_payments_col
    cx, tok, ids = world
    r = await cx.post(f"/payments/{ids['pay_b']}/mock-pay", headers=H(tok, "A"), json={})
    assert r.status_code in (403, 404), r.status_code
    assert (await get_payments_col().find_one({"_id": ids["pay_b"]}))["status"] == "created"
    r = await cx.post(f"/agreements/{ids['agr_b']}/sign", headers=H(tok, "A"),
                      json={"method": "typed", "signature_data": "Client A", "consent": True})
    assert r.status_code in (403, 404), r.status_code
    parties = (await get_agreements_col().find_one({"_id": ids["agr_b"]}))["parties"]
    assert all(p.get("user_id") != ids["A"] for p in parties)


async def test_a_profile_edit_cannot_make_you_admin_or_approve_your_own_kyc(world):
    from app.db.collections import get_users_col
    cx, tok, ids = world
    await cx.patch("/users/me", headers=H(tok, "K"), json={"full_name": "Lawyer K", "role": "admin", "is_active": True})
    await cx.patch("/users/me/lawyer-profile", headers=H(tok, "K"), json={"kyc_verified": True, "kyc_status": "approved"})
    row = await get_users_col().find_one({"_id": ids["K"]})
    assert row["role"] == "lawyer"
    assert row["lawyer_profile"].get("kyc_verified") is False
    assert row["lawyer_profile"].get("kyc_status") != "approved"


async def test_profile_input_is_checked(world):
    from app.db.collections import get_users_col
    cx, tok, ids = world
    assert (await cx.patch("/users/me", headers=H(tok, "A"), json={"full_name": "x" * 3000})).status_code == 422
    assert (await cx.patch("/users/me", headers=H(tok, "A"), json={"date_of_birth": "2035-01-01"})).status_code == 422
    r = await cx.patch("/users/me", headers=H(tok, "A"), json={"full_name": "<script>alert(1)</script>"})
    stored = (await get_users_col().find_one({"_id": ids["A"]}))["full_name"]
    # Either refused, or kept as plain text (React escapes it on screen).
    assert r.status_code == 422 or stored == "<script>alert(1)</script>"


@pytest.mark.parametrize("when", ["past", "2099"])
async def test_impossible_bookings_are_refused(world, when):
    cx, tok, ids = world
    at = ((datetime.now(timezone.utc) - timedelta(days=2)) if when == "past"
          else datetime(2099, 1, 5, 10, 0, tzinfo=timezone.utc)).replace(minute=0, second=0, microsecond=0)
    r = await cx.post("/appointments", headers=H(tok, "A"),
                      json={"lawyer_id": ids["L"], "scheduled_at": at.isoformat(), "duration_minutes": 60, "mode": "video"})
    assert r.status_code in (400, 409, 422), (when, r.status_code, r.text[:200])


async def test_booking_a_client_or_an_unapproved_lawyer_is_refused(world):
    cx, tok, ids = world
    at = (datetime.now(timezone.utc) + timedelta(days=3)).replace(hour=10, minute=0, second=0, microsecond=0)
    for target in ("B", "K"):
        r = await cx.post("/appointments", headers=H(tok, "A"),
                          json={"lawyer_id": ids[target], "scheduled_at": at.isoformat(), "duration_minutes": 60, "mode": "video"})
        assert r.status_code in (400, 403, 404, 409, 422), (target, r.status_code, r.text[:200])


async def test_absurd_fees_are_refused(world):
    cx, tok, ids = world
    for amount in (-5000, 0, 10 ** 12):
        r = await cx.post("/payments/fee-request", headers=H(tok, "L"),
                          json={"case_id": ids["case_b"], "amount": amount, "purpose": "peshi_fee"})
        assert r.status_code in (400, 422), (amount, r.status_code)
    r = await cx.post("/payments/fee-request", headers=H(tok, "K"),
                      json={"case_id": ids["case_b"], "amount": 1000, "purpose": "peshi_fee"})
    assert r.status_code in (403, 404, 422), r.status_code
