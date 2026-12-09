"""Custom reminders and notification preferences (Module 7, 2026-12-05)."""
import secrets
from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import AppValidationError, ForbiddenError, NotFoundError
from app.services import notification_prefs as prefs
from app.services import reminders


def test_categories_follow_the_bell_and_safety_notices_cannot_be_muted():
    assert prefs.category_of("case_message") == "message"
    assert prefs.category_of("appointment_confirmed") == "appointment"
    assert prefs.category_of("agreement_signed") == "document"
    assert prefs.category_of("payment_requested") == "payment"
    assert prefs.category_of("reminder_due") == "reminder"
    for unmutable in ("kyc_rejected", "dispute_assigned", "something_new"):
        assert prefs.category_of(unmutable) not in prefs.MUTABLE


@pytest.mark.integration
async def test_a_muted_category_is_not_stored_and_others_are(mongo):
    from app.core.constants import NotificationType
    from app.db.collections import get_notifications_col, get_users_col
    from app.services.notification_service import create_notification
    uid = "PREF-" + secrets.token_hex(4)
    await get_users_col().insert_one({"_id": uid, "role": "client", "email": f"{uid}@x.test"})
    try:
        out = await prefs.set_muted(uid, ["payment", "not-a-category", "payment"])
        assert [c["id"] for c in out["categories"] if not c["on"]] == ["payment"]
        muted = await create_notification(uid, NotificationType.PAYMENT_REQUESTED, "Fee", "Pay")
        assert muted.get("muted") is True
        await create_notification(uid, NotificationType.APPOINTMENT_CONFIRMED, "Confirmed", "")
        await create_notification(uid, NotificationType.KYC_REJECTED, "KYC", "")
        # 2026-12-09: a muted notice is kept HIDDEN (read, never listed), so
        # sweeps can see it was sent; what the user sees is unchanged.
        types = sorted(n["type"] for n in await get_notifications_col().find(
            {"user_id": uid, "muted": {"$ne": True}}).to_list(10))
        assert types == ["appointment_confirmed", "kyc_rejected"]
        hidden = await get_notifications_col().find_one({"user_id": uid, "type": "payment_requested"})
        assert hidden["muted"] is True and hidden["read"] is True
    finally:
        await get_users_col().delete_one({"_id": uid})
        await get_notifications_col().delete_many({"user_id": uid})


@pytest.mark.asyncio
async def test_an_unreadable_preference_delivers(monkeypatch):
    async def boom(user_id):
        raise RuntimeError("db down")
    monkeypatch.setattr(prefs, "muted_categories", boom)
    assert await prefs.is_muted("u1", "payment_requested") is False


@pytest.mark.integration
async def test_a_reminder_is_validated_listed_cancelled_and_sent_once(mongo, monkeypatch):
    from app.db.collections import get_notifications_col
    from app.db.mongodb import get_database
    uid = "REM-" + secrets.token_hex(4)
    soon = datetime.now(timezone.utc) + timedelta(minutes=5)
    with pytest.raises(AppValidationError):
        await reminders.create(uid, "client", "Past", datetime.now(timezone.utc) - timedelta(minutes=1))
    with pytest.raises(AppValidationError):
        await reminders.create(uid, "client", "   ", soon)
    with pytest.raises(AppValidationError):
        await reminders.create(uid, "client", "Too far", datetime.now(timezone.utc) + timedelta(days=400))

    async def not_yours(case_id, user_id, role):
        raise ForbiddenError("Access denied to this case")
    from app.services import case_service
    monkeypatch.setattr(case_service, "get_case", not_yours)
    with pytest.raises(ForbiddenError):
        await reminders.create(uid, "client", "Someone else's case", soon, case_id="C-other")

    a = await reminders.create(uid, "client", "Call the lawyer", soon, note="About the notice")
    b = await reminders.create(uid, "client", "Bring documents", soon + timedelta(minutes=1))
    try:
        assert [r["title"] for r in await reminders.list_mine(uid)] == ["Call the lawyer", "Bring documents"]
        await reminders.cancel(uid, b["id"])
        with pytest.raises(NotFoundError):
            await reminders.cancel(uid, b["id"])                # already cancelled
        with pytest.raises(NotFoundError):
            await reminders.cancel("someone-else", a["id"])      # not theirs
        assert [r["title"] for r in await reminders.list_mine(uid)] == ["Call the lawyer"]

        # Not due yet: nothing is sent.
        await reminders.send_due()
        assert await get_notifications_col().count_documents({"user_id": uid}) == 0
        # Due now: sent exactly once, even when the sweep runs twice.
        await get_database()["reminders"].update_one({"_id": a["id"]}, {"$set": {"remind_at": datetime.now(timezone.utc) - timedelta(seconds=1)}})
        await reminders.send_due()
        await reminders.send_due()
        notes = await get_notifications_col().find({"user_id": uid}).to_list(10)
        assert len(notes) == 1 and notes[0]["type"] == "reminder_due" and notes[0]["title"] == "Reminder: Call the lawyer"
        assert notes[0]["body"] == "About the notice"
        assert (await get_database()["reminders"].find_one({"_id": a["id"]}))["status"] == "sent"
    finally:
        await get_database()["reminders"].delete_many({"user_id": uid})
        await get_notifications_col().delete_many({"user_id": uid})
