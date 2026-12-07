"""Support decisions and the appointments they leave behind (2026-12-05
cross-actor review, items 3, 4 and 5).

3. Deactivating, deleting or KYC-rejecting a lawyer (and deactivating or
   deleting a client) cancels their appointments that have not started, tells
   the other person, and commits together with the decision.
4. Ending a case cancels its appointments that have not started, tells both
   parties, and is one transaction with the case and its waiting requests.
5. A lawyer an admin made cannot be found, booked or hired until they sign in.
"""
import secrets
from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import AppValidationError, ConflictError

pytestmark = pytest.mark.integration
ADMIN = {"_id": "sc-admin", "role": "admin"}


@pytest.fixture
async def world(mongo):
    from app.db.collections import (get_admin_audit_col, get_appointments_col, get_cases_col,
                                    get_engagements_col, get_notifications_col, get_users_col)
    t = secrets.token_hex(4)
    now = datetime.now(timezone.utc)
    L, C, L2 = f"SC-L-{t}", f"SC-C-{t}", f"SC-L2-{t}"
    lawyer = lambda uid: {"_id": uid, "role": "lawyer", "full_name": "SC Lawyer", "email": f"{uid.lower()}@example.com",
                          "is_active": True, "province": "punjab", "created_at": now,
                          "lawyer_profile": {"bar_number": f"PBC/{uid}/2020", "specializations": ["civil"], "kyc_verified": True,
                                             "kyc_status": "approved"}}
    await get_users_col().insert_many([lawyer(L), lawyer(L2),
        {"_id": C, "role": "client", "full_name": "SC Client", "email": f"sc-c-{t}@example.com", "is_active": True, "created_at": now}])
    w = {"t": t, "now": now, "L": L, "L2": L2, "C": C, "appts": [], "cases": [], "engs": [], "users": [L, L2, C]}

    async def appt(lawyer_id, status, days, case_id=None, client_id=None):
        aid = f"SC-A{len(w['appts'])}-{t}"
        when = now + timedelta(days=days)
        w["appts"].append(aid)
        # occupied_slots: each probe its own slot (uniq_appointment_*_slot).
        await get_appointments_col().insert_one({"_id": aid, "client_id": client_id or C, "lawyer_id": lawyer_id,
            "case_id": case_id, "status": status, "scheduled_at": when, "end_at": when + timedelta(minutes=30), "mode": "video",
            "occupied_slots": [aid]})
        return aid
    w["appt"] = appt
    yield w
    await get_users_col().delete_many({"_id": {"$in": w["users"]}})
    await get_appointments_col().delete_many({"_id": {"$in": w["appts"]}})
    await get_cases_col().delete_many({"_id": {"$in": w["cases"]}})
    await get_engagements_col().delete_many({"_id": {"$in": w["engs"]}})
    await get_notifications_col().delete_many({"user_id": {"$in": w["users"]}})
    await get_admin_audit_col().delete_many({"target_id": {"$in": w["users"] + w["cases"]}})


async def _status(aid):
    from app.db.collections import get_appointments_col
    return (await get_appointments_col().find_one({"_id": aid}))["status"]


async def _notices(uid):
    from app.db.collections import get_notifications_col
    return await get_notifications_col().find({"user_id": uid, "type": "appointment_cancelled"}).to_list(length=None)


# ── 3. taking someone off the platform ──────────────────────────────────────

async def test_deactivating_a_lawyer_cancels_only_their_future_appointments_and_tells_the_client(world):
    from app.db.collections import get_appointments_col
    from app.services import admin_service
    a_pend = await world["appt"](world["L"], "pending", 2)
    a_conf = await world["appt"](world["L"], "confirmed", 4)
    a_past = await world["appt"](world["L"], "confirmed", -2)
    a_other = await world["appt"](world["L2"], "confirmed", 3)

    out = await admin_service.update_user(world["L"], {"is_active": False}, actor=ADMIN)
    assert out["cancelled_appointments"] == 2
    assert [await _status(a) for a in (a_pend, a_conf, a_past, a_other)] == ["cancelled", "cancelled", "confirmed", "confirmed"]
    row = await get_appointments_col().find_one({"_id": a_conf})
    assert row["cancelled_from"] == "confirmed" and row["cancelled_by"] == "support" and row["cancel_code"] == "lawyer_deactivated"
    notes = await _notices(world["C"])
    assert len(notes) == 2 and all("no longer available" in n["body"] for n in notes)
    assert not await _notices(world["L"]), "the deactivated lawyer is not the one told"

    # Switching them back on brings nothing back.
    await admin_service.update_user(world["L"], {"is_active": True}, actor=ADMIN)
    assert await _status(a_conf) == "cancelled"


async def test_deactivating_a_client_tells_their_lawyer(world):
    from app.services import admin_service
    a = await world["appt"](world["L"], "confirmed", 5)
    out = await admin_service.update_user(world["C"], {"is_active": False}, actor=ADMIN)
    assert out["cancelled_appointments"] == 1 and await _status(a) == "cancelled"
    notes = await _notices(world["L"])
    assert len(notes) == 1 and "client's account is no longer active" in notes[0]["body"]


async def test_a_kyc_rejection_cancels_and_an_approval_does_not(world):
    from app.services import admin_service
    a = await world["appt"](world["L"], "confirmed", 3)
    b = await world["appt"](world["L2"], "pending", 3)
    assert await admin_service.process_kyc(world["L2"], True, None, actor=ADMIN) == 0
    assert await _status(b) == "pending"
    assert await admin_service.process_kyc(world["L"], False, "Bar card unreadable", actor=ADMIN) == 1
    assert await _status(a) == "cancelled"
    assert "Bar card" not in (await _notices(world["C"]))[0]["body"], "the client is never told the rejection reason"


async def test_deleting_a_lawyer_cancels_and_a_repeat_finds_nothing(world):
    from app.services import admin_service, support_cancellations
    a = await world["appt"](world["L"], "pending", 6)
    assert await admin_service.delete_user(world["L"], actor=ADMIN) == 1
    assert await _status(a) == "cancelled"
    assert await support_cancellations.cancel_upcoming({"lawyer_id": world["L"]}, code="lawyer_account_closed", reason="x") == []


async def test_deactivation_and_cancellation_commit_together(world, monkeypatch):
    from app.db.collections import get_users_col
    from app.services import admin_service, support_cancellations
    a = await world["appt"](world["L"], "confirmed", 3)

    async def boom(*args, **kwargs):
        raise RuntimeError("database went away mid-way")
    monkeypatch.setattr(support_cancellations, "cancel_upcoming", boom)
    with pytest.raises(RuntimeError):
        await admin_service.update_user(world["L"], {"is_active": False}, actor=ADMIN)
    assert (await get_users_col().find_one({"_id": world["L"]}))["is_active"] is True, "the switch-off rolled back with the failure"
    assert await _status(a) == "confirmed"


# ── 4. ending a case ──────────────────────────────────────────────────────────

async def _case(world, status="pending_lawyer"):
    from app.db.collections import get_cases_col
    K = f"SC-K{len(world['cases'])}-{world['t']}"
    world["cases"].append(K)
    await get_cases_col().insert_one({"_id": K, "case_number": K, "client_id": world["C"], "lawyer_id": None, "status": status, "title": "SC case"})
    return K


async def test_ending_a_case_cancels_its_future_appointments_and_tells_both(world):
    from app.db.collections import get_cases_col
    from app.services import admin_service
    K = await _case(world)
    on_case = await world["appt"](world["L"], "pending", 2, case_id=K)
    past = await world["appt"](world["L"], "confirmed", -1, case_id=K)
    elsewhere = await world["appt"](world["L"], "confirmed", 2)
    out = await admin_service.end_case(K, "dismissed", "Duplicate of another case", actor=ADMIN)
    assert out["cancelled_appointments"] == 1
    assert [await _status(a) for a in (on_case, past, elsewhere)] == ["cancelled", "confirmed", "confirmed"]
    assert (await get_cases_col().find_one({"_id": K}))["status"] == "dismissed"
    for who in (world["C"], world["L"]):
        n = await _notices(who)
        assert len(n) == 1 and "dismissed by support" in n[0]["body"]


async def test_case_end_is_one_transaction(world, monkeypatch):
    from app.db.collections import get_cases_col, get_engagements_col
    from app.services import admin_service, support_cancellations
    K = await _case(world)
    E = f"SC-E-{world['t']}"
    await get_engagements_col().insert_one({"_id": E, "case_id": K, "client_id": world["C"], "lawyer_id": world["L"], "status": "requested"})
    world["engs"].append(E)
    a = await world["appt"](world["L"], "pending", 2, case_id=K)

    async def boom(*args, **kwargs):
        raise RuntimeError("database went away mid-way")
    monkeypatch.setattr(support_cancellations, "cancel_upcoming", boom)
    with pytest.raises(RuntimeError):
        await admin_service.end_case(K, "closed", "Client asked us to close it", actor=ADMIN)
    assert (await get_cases_col().find_one({"_id": K}))["status"] == "pending_lawyer", "the case end rolled back"
    assert (await get_engagements_col().find_one({"_id": E}))["status"] == "requested", "the waiting request rolled back"
    assert await _status(a) == "pending"


async def test_an_engaged_case_is_still_refused_and_nothing_changes(world):
    from app.db.collections import get_cases_col, get_engagements_col
    from app.services import admin_service
    K = await _case(world, status="in_progress")
    E = f"SC-E2-{world['t']}"
    await get_engagements_col().insert_one({"_id": E, "case_id": K, "client_id": world["C"], "lawyer_id": world["L"], "status": "accepted"})
    world["engs"].append(E)
    a = await world["appt"](world["L"], "confirmed", 2, case_id=K)
    with pytest.raises(ConflictError, match="engaged"):
        await admin_service.end_case(K, "closed", "Trying to close an engaged case", actor=ADMIN)
    assert (await get_cases_col().find_one({"_id": K}))["status"] == "in_progress"
    assert await _status(a) == "confirmed"


# ── 5. an admin-made lawyer waits for their first sign-in ─────────────────────

async def test_an_admin_made_lawyer_is_hidden_and_unbookable_until_they_sign_in(world, monkeypatch):
    from app.core.security import hash_password_async
    from app.db.collections import get_auth_sessions_col, get_users_col
    from app.repositories.user_repo import UserRepository
    from app.services import admin_service, appointment_service, auth_service, engagement_service, lawyer_service

    async def no_mail(email):
        return True
    monkeypatch.setattr(auth_service, "issue_reset_link", no_mail)
    email = f"sc-new-{world['t']}@example.com"
    out = await admin_service.create_user("Adv. New Person", email, "lawyer", actor=ADMIN,
                                          details={"bar_number": "PBC/77/2021", "specializations": ["civil"], "province": "punjab"})
    uid = out["_id"]; world["users"].append(uid)
    assert out["activation_pending"] is True

    listed = await get_users_col().count_documents({**UserRepository.lawyer_filter(), "_id": uid})
    assert listed == 0, "not in the directory"
    for gate in (appointment_service._get_verified_lawyer, engagement_service._get_verified_lawyer):
        with pytest.raises(AppValidationError, match="not activated"):
            await gate(uid)
    assert lawyer_service._is_matchable(await get_users_col().find_one({"_id": uid})) is False

    # The owner sets a password (the emailed link) and signs in.
    await get_users_col().update_one({"_id": uid}, {"$set": {"password_hash": await hash_password_async("Strong-pass-123")}})
    await auth_service.login(email, "Strong-pass-123")
    u = await get_users_col().find_one({"_id": uid})
    assert "activation_pending" not in u and u.get("activated_at")
    assert await get_users_col().count_documents({**UserRepository.lawyer_filter(), "_id": uid}) == 1
    assert (await appointment_service._get_verified_lawyer(uid))["_id"] == uid
    await get_auth_sessions_col().delete_many({"user_id": uid})


async def test_people_who_signed_up_themselves_are_not_held_back(world):
    from app.db.collections import get_users_col
    from app.repositories.user_repo import UserRepository
    # The fixture's lawyers have no activation flag at all, like every self sign-up.
    assert await get_users_col().count_documents({**UserRepository.lawyer_filter(), "_id": world["L"]}) == 1


# ── recovery: an interrupted deletion is finished, not left behind ──────────

async def _interrupted_delete(world, monkeypatch):
    """Delete the lawyer, but the process 'dies' between the closure and the
    cancellation: the account is closed, the appointment is still open."""
    from app.db.collections import get_users_col
    from app.services import admin_service, support_cancellations
    a = await world["appt"](world["L"], "confirmed", 3)
    real = support_cancellations.cancel_upcoming

    async def boom(*args, **kwargs):
        raise RuntimeError("worker died here")
    monkeypatch.setattr(support_cancellations, "cancel_upcoming", boom)
    with pytest.raises(RuntimeError):
        await admin_service.delete_user(world["L"], actor=ADMIN)
    monkeypatch.setattr(support_cancellations, "cancel_upcoming", real)
    assert (await get_users_col().find_one({"_id": world["L"]}))["is_closed"] is True
    assert await _status(a) == "confirmed", "the gap the reconciler exists for"
    return a


async def test_the_reconciler_finishes_an_interrupted_deletion_once(world, monkeypatch):
    from app.services import support_cancellations
    a = await _interrupted_delete(world, monkeypatch)
    first = await support_cancellations.reconcile()
    assert first["cancelled"] >= 1 and await _status(a) == "cancelled"
    from app.db.collections import get_appointments_col
    assert (await get_appointments_col().find_one({"_id": a}))["cancel_code"] == "lawyer_account_closed", "named for the deletion, like the delete path"
    notes = await _notices(world["C"])
    assert len(notes) == 1 and "no longer available" in notes[0]["body"]
    # A second cycle finds nothing of ours and sends nothing.
    await support_cancellations.reconcile()
    assert len(await _notices(world["C"])) == 1


async def test_deleting_again_finishes_the_job_too(world, monkeypatch):
    from app.services import admin_service
    a = await _interrupted_delete(world, monkeypatch)
    assert await admin_service.delete_user(world["L"], actor=ADMIN) == 1
    assert await _status(a) == "cancelled"
    from app.db.collections import get_admin_audit_col
    deleted = await get_admin_audit_col().count_documents({"action": "user.deleted", "target_id": world["L"]})
    assert deleted == 1, "the repeat finishes the job; it does not close the account a second time"


async def test_the_reconciler_covers_each_decision_and_leaves_everyone_else(world):
    from app.db.collections import get_appointments_col, get_cases_col, get_users_col
    from app.services import support_cancellations
    # Written outside the decision paths, as a crash or an old row would leave them.
    inactive_client = f"SC-C2-{world['t']}"
    await get_users_col().insert_one({"_id": inactive_client, "role": "client", "full_name": "Off", "email": f"off-{world['t']}@example.com", "is_active": False})
    world["users"].append(inactive_client)
    await get_users_col().update_one({"_id": world["L"]}, {"$set": {"lawyer_profile.kyc_status": "rejected"}})
    rejected = await world["appt"](world["L"], "confirmed", 2)
    off_client = await world["appt"](world["L2"], "pending", 2, client_id=inactive_client)
    ended = await _case(world, status="dismissed")
    await get_cases_col().update_one({"_id": ended}, {"$set": {"ended_by_admin": {"status": "dismissed"}, "title": "Old case"}})
    on_ended = await world["appt"](world["L2"], "pending", 5, case_id=ended)
    closed_normally = await _case(world, status="closed")          # not by support: left alone
    on_normal = await world["appt"](world["L2"], "confirmed", 6, case_id=closed_normally)
    fine = await world["appt"](world["L2"], "confirmed", 7)        # active lawyer, active client
    past = await world["appt"](world["L"], "confirmed", -3)        # already happened

    out = await support_cancellations.reconcile()
    assert out["cancelled"] >= 3
    rows = {r["_id"]: r for r in await get_appointments_col().find({"_id": {"$in": [rejected, off_client, on_ended, on_normal, fine, past]}}).to_list(None)}
    assert rows[rejected]["cancel_code"] == "lawyer_kyc_rejected"
    assert rows[off_client]["cancel_code"] == "client_deactivated"
    assert rows[on_ended]["cancel_code"] == "case_ended_by_support"
    assert [rows[x]["status"] for x in (on_normal, fine, past)] == ["confirmed", "confirmed", "confirmed"]


def test_the_reconciler_is_started_with_the_other_schedulers():
    import inspect
    import app.main as main
    src = inspect.getsource(main)
    block = src[src.index("scheduler_tasks = ["):src.index("scheduler_tasks = [") + 1500]
    assert "_support_cancellation_reconciler()" in block
