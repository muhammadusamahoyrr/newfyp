"""Role changes by an admin (2026-12-05 cross-actor review, items 1 and 2).

1. A role cannot change while the account has open work in its current role:
   engagements, cases that have not ended, unsettled payments, upcoming
   appointments. The refusal names what is open. Past or finished records do
   not block.
2. Promoting someone to admin needs a written reason and an explicit
   acknowledgement, enforced on the server; the reason reaches the audit log.
   Editing an existing admin (a rename) needs neither.
"""
import secrets
from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import AppValidationError, ConflictError

pytestmark = pytest.mark.integration
ADMIN = {"_id": "rcg-admin", "role": "admin"}


@pytest.fixture
async def pair(mongo):
    from app.db.collections import (get_admin_audit_col, get_appointments_col, get_cases_col,
                                    get_engagements_col, get_payments_col, get_users_col)
    t = secrets.token_hex(4)
    L, C = f"RCG-L-{t}", f"RCG-C-{t}"
    now = datetime.now(timezone.utc)
    await get_users_col().insert_many([
        {"_id": L, "role": "lawyer", "full_name": "RCG Lawyer", "email": f"rl-{t}@example.com", "is_active": True,
         "lawyer_profile": {"bar_number": f"PBC/{t}/2020", "specializations": ["civil"], "kyc_verified": True}, "created_at": now},
        {"_id": C, "role": "client", "full_name": "RCG Client", "email": f"rc-{t}@example.com", "is_active": True,
         "lawyer_profile": None, "created_at": now},
    ])
    made = {"cases": [], "engs": [], "pays": [], "appts": []}
    yield {"L": L, "C": C, "t": t, "now": now, "made": made}
    await get_users_col().delete_many({"_id": {"$in": [L, C]}})
    await get_cases_col().delete_many({"_id": {"$in": made["cases"]}})
    await get_engagements_col().delete_many({"_id": {"$in": made["engs"]}})
    await get_payments_col().delete_many({"_id": {"$in": made["pays"]}})
    await get_appointments_col().delete_many({"_id": {"$in": made["appts"]}})
    await get_admin_audit_col().delete_many({"target_id": {"$in": [L, C]}})


async def _role(uid):
    from app.db.collections import get_users_col
    return (await get_users_col().find_one({"_id": uid}))["role"]


async def test_open_work_blocks_a_role_change_and_is_named(pair):
    from app.db.collections import get_cases_col, get_engagements_col
    from app.services import admin_service
    L, C, t = pair["L"], pair["C"], pair["t"]
    K, E = f"RCG-K-{t}", f"RCG-E-{t}"
    await get_cases_col().insert_one({"_id": K, "case_number": K, "client_id": C, "lawyer_id": L, "status": "in_progress"})
    await get_engagements_col().insert_one({"_id": E, "case_id": K, "client_id": C, "lawyer_id": L, "status": "accepted"})
    pair["made"]["cases"].append(K); pair["made"]["engs"].append(E)

    with pytest.raises(ConflictError) as e:
        await admin_service.update_user(L, {"role": "client"}, actor=ADMIN)
    msg = str(e.value)
    assert "1 open or active engagement" in msg and "1 case that has not ended" in msg
    assert "endeds" not in msg and "engagements" not in msg, "singular wording for one"
    assert await _role(L) == "lawyer"
    # The client on the other side is guarded the same way.
    with pytest.raises(ConflictError):
        await admin_service.update_user(C, {"role": "lawyer"}, actor=ADMIN)
    assert await _role(C) == "client"


async def test_unsettled_payments_and_upcoming_appointments_block_but_past_ones_do_not(pair):
    from app.db.collections import get_appointments_col, get_payments_col
    from app.services import admin_service
    L, C, t, now = pair["L"], pair["C"], pair["t"], pair["now"]
    past, future, P = f"RCG-A0-{t}", f"RCG-A1-{t}", f"RCG-P-{t}"
    await get_appointments_col().insert_many([
        {"_id": past, "client_id": C, "lawyer_id": L, "status": "confirmed", "scheduled_at": now - timedelta(days=5), "occupied_slots": [past]},
        {"_id": future, "client_id": C, "lawyer_id": L, "status": "pending", "scheduled_at": now + timedelta(days=5), "occupied_slots": [future]},
    ])
    await get_payments_col().insert_one({"_id": P, "payer_id": C, "payee_id": L, "status": "created", "amount": 100.0})
    pair["made"]["appts"] += [past, future]; pair["made"]["pays"].append(P)

    with pytest.raises(ConflictError) as e:
        await admin_service.update_user(L, {"role": "client"}, actor=ADMIN)
    assert "1 unsettled payment" in str(e.value) and "1 upcoming appointment" in str(e.value)

    # Settle the money and cancel the future appointment: the past one alone does not block.
    await get_payments_col().update_one({"_id": P}, {"$set": {"status": "paid"}})
    await get_appointments_col().update_one({"_id": future}, {"$set": {"status": "cancelled"}})
    await admin_service.update_user(L, {"role": "client"}, actor=ADMIN)
    assert await _role(L) == "client"


async def test_promotion_to_admin_needs_a_reason_and_an_acknowledgement(pair):
    from app.db.collections import get_admin_audit_col, get_users_col
    from app.services import admin_service
    C = pair["C"]
    with pytest.raises(AppValidationError, match="admin access"):
        await admin_service.update_user(C, {"role": "admin"}, actor=ADMIN)
    with pytest.raises(AppValidationError, match="admin access"):
        await admin_service.update_user(C, {"role": "admin", "reason": "short", "confirm_access": True}, actor=ADMIN)
    with pytest.raises(AppValidationError, match="Confirm"):
        await admin_service.update_user(C, {"role": "admin", "reason": "Runs the KYC desk now"}, actor=ADMIN)
    assert await _role(C) == "client"

    await admin_service.update_user(C, {"role": "admin", "reason": "Runs the KYC desk now", "confirm_access": True}, actor=ADMIN)
    u = await get_users_col().find_one({"_id": C})
    assert u["role"] == "admin"
    assert "reason" not in u and "confirm_access" not in u, "the acknowledgement must not be stored on the user"
    entry = await get_admin_audit_col().find_one({"action": "user.updated", "target_id": C, "detail.role": "admin"})
    assert entry and entry["detail"]["reason"] == "Runs the KYC desk now"

    # Renaming an existing admin is not a promotion: no reason needed.
    await admin_service.update_user(C, {"full_name": "Renamed Admin", "role": "admin"}, actor=ADMIN)
    assert (await get_users_col().find_one({"_id": C}))["full_name"] == "Renamed Admin"


def test_the_route_forwards_the_acknowledgement():
    from app.schemas.admin import AdminUserUpdate
    body = AdminUserUpdate(role="admin", reason="Runs the KYC desk now", confirm_access=True)
    dumped = body.model_dump(exclude_none=True)
    assert dumped["reason"] == "Runs the KYC desk now" and dumped["confirm_access"] is True


async def test_counts_above_one_read_naturally(pair):
    from app.db.collections import get_cases_col
    from app.services import admin_service
    L, C, t = pair["L"], pair["C"], pair["t"]
    ks = [f"RCG-KK{i}-{t}" for i in range(3)]
    pair["made"]["cases"] += ks
    await get_cases_col().insert_many([{"_id": k, "case_number": k, "client_id": C, "lawyer_id": L, "status": "open"} for k in ks])
    with pytest.raises(ConflictError) as e:
        await admin_service.update_user(L, {"role": "client"}, actor=ADMIN)
    assert "3 cases that have not ended" in str(e.value)
