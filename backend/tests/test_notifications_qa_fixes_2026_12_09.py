"""Notifications QA fixes (2026-12-09).

#1 notices that must reach the user are never muted, and a muted one is kept
hidden rather than dropped; #2 only READ notices expire; #3 hearing changes
are hearing notices; #4 a reminder whose delivery fails goes back to pending;
#7 documents back with the client tell the client; #8 support notices in PKT;
#20 a client review tells the lawyer; #22 no live push to an inactive account;
#24 mark-all-read stops at what the reader saw; a publish nobody hears is
delivered locally.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

import pytest

from app.core.constants import NotificationType
from app.services import notification_prefs as prefs


def test_what_cannot_be_muted_and_hearing_changes():
    for t in ("appointment_dispute_resolved", "appointment_record_corrected",
              "appointment_no_show", "engagement_terminated", "payment_needs_review",
              "reminder_due"):
        assert prefs.category_of(t) not in prefs.MUTABLE, t
    assert prefs.category_of("hearing_rescheduled") == "hearing"
    assert prefs.category_of("hearing_cancelled") == "hearing"
    assert "reminder" not in {c for c, _ in prefs.CATEGORIES}


def test_support_notices_give_pakistan_time():
    from app.services import support_cancellations as sc
    out = sc._slot(datetime(2026, 12, 10, 10, 0, tzinfo=timezone.utc))
    assert out == "10 Dec 2026, 03:00 PM PKT"


@pytest.fixture
async def user(mongo):
    from app.db.collections import get_notifications_col, get_users_col
    uid = "NQ-" + secrets.token_hex(4)
    await get_users_col().insert_one({"_id": uid, "role": "client", "email": f"{uid}@x.test", "is_active": True})
    yield uid
    await get_users_col().delete_one({"_id": uid})
    await get_notifications_col().delete_many({"user_id": uid})


@pytest.mark.integration
async def test_muted_is_hidden_not_lost_and_safety_always_arrives(user):
    from app.services import notification_service as ns
    await prefs.set_muted(user, ["appointment", "case"])
    muted = await ns.create_notification(user, NotificationType.APPOINTMENT_CONFIRMED, "Confirmed", "",
                                         logical_event_id=f"nq:{user}:1")
    assert muted["muted"] is True and muted["read"] is True
    # the same event again is a duplicate, not a second row
    await ns.create_notification(user, NotificationType.APPOINTMENT_CONFIRMED, "Confirmed", "",
                                 logical_event_id=f"nq:{user}:1")
    resolved = await ns.create_notification(user, NotificationType.APPOINTMENT_DISPUTE_RESOLVED, "Report reviewed", "")
    assert not resolved.get("muted")
    forced = await ns.create_notification(user, NotificationType.CASE_UPDATE, "Case closed by support", "", always=True)
    assert not forced.get("muted")
    listed = {n["type"] for n in await ns.get_notifications(user)}
    assert listed == {"appointment_dispute_resolved", "case_update"}


@pytest.mark.integration
async def test_no_live_push_to_an_inactive_account(user, monkeypatch):
    from app.db.collections import get_users_col
    from app.services import notification_service as ns
    pushed = []

    class Fake:
        async def send_to_user(self, uid, msg):
            pushed.append((uid, msg.get("type")))
    monkeypatch.setattr(ns, "_ws_manager", Fake())
    await ns.create_notification(user, NotificationType.CASE_MESSAGE, "Hi", "")
    await get_users_col().update_one({"_id": user}, {"$set": {"is_active": False}})
    await ns.create_notification(user, NotificationType.CASE_MESSAGE, "Hi again", "")
    assert pushed == [(user, "notification")]


@pytest.mark.integration
async def test_mark_all_read_stops_at_what_was_seen_and_tells_other_tabs(user, monkeypatch):
    from app.db.collections import get_notifications_col
    from app.services import notification_service as ns
    said = []

    class Fake:
        async def send_to_user(self, uid, msg):
            said.append(msg)
    monkeypatch.setattr(ns, "_ws_manager", Fake())
    seen = await ns.create_notification(user, NotificationType.CASE_MESSAGE, "Seen", "")
    late = await ns.create_notification(user, NotificationType.CASE_MESSAGE, "Late", "")
    await get_notifications_col().update_one({"_id": late["_id"]},
        {"$set": {"created_at": seen["created_at"] + timedelta(seconds=5)}})
    await ns.mark_all_read(user, before=seen["created_at"])
    rows = {n["title"]: n["read"] for n in await get_notifications_col().find({"user_id": user}).to_list(10)}
    assert rows == {"Seen": True, "Late": False}
    assert any(m.get("type") == "notifications_read" and m.get("all") for m in said)


@pytest.mark.integration
async def test_only_read_notifications_expire(mongo):
    from app.db.collections import get_notifications_col
    from app.db.indexes import _notifications_indexes
    await _notifications_indexes()
    info = await get_notifications_col().index_information()
    ttl = info["created_at_1"]
    assert ttl.get("expireAfterSeconds") == 30 * 24 * 3600
    assert ttl.get("partialFilterExpression") == {"read": True}


@pytest.mark.integration
async def test_a_reminder_that_fails_to_deliver_goes_back_to_pending(user, monkeypatch):
    from app.services import notification_service as ns
    from app.services import reminders
    rid = "RM-" + secrets.token_hex(4)
    await reminders._col().insert_one({"_id": rid, "user_id": user, "title": "Call the court",
                                       "status": "pending",
                                       "remind_at": datetime.now(timezone.utc) - timedelta(minutes=1)})

    async def boom(*a, **k):
        raise RuntimeError("insert failed")
    monkeypatch.setattr(ns, "create_notification", boom)
    try:
        await reminders.send_due(limit=5)
        row = await reminders._col().find_one({"_id": rid})
        assert row["status"] == "pending" and row.get("attempts") == 1
    finally:
        await reminders._col().delete_one({"_id": rid})


@pytest.mark.asyncio
async def test_a_publish_nobody_hears_is_delivered_here(monkeypatch):
    from app.websockets import manager as m
    mgr = m.ConnectionManager()
    got = []

    class WS:
        async def send_json(self, msg):
            got.append(msg)

    class Redis:
        async def publish(self, ch, data):
            return 0     # no subscriber
    monkeypatch.setattr(m, "get_redis", lambda: Redis())
    mgr._connections.setdefault("u1", []).append(WS())
    await mgr.send_to_user("u1", {"type": "notification"})
    assert got == [{"type": "notification"}]
