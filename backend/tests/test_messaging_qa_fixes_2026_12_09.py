"""Messaging QA fixes (2026-12-09).

#2 a lawyer whose engagement ended reads their own thread, never writes;
#3 a legacy unstamped message from another lawyer's ended engagement is
hidden from the current lawyer; #4 no message text in the notice; #6 a retry
with the same key returns the stored message; #8 the thread is bounded;
#14 no message to an inactive account; #16 an appointment thread closes a
week after the meeting, or when its engagement ended; #17 both message kinds
are "message" and cannot be muted; #18 a read mark covers what was seen.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import ConflictError, ForbiddenError

pytestmark = pytest.mark.integration


@pytest.fixture
async def w(mongo):
    from app.db.collections import (get_cases_col, get_engagements_col, get_notifications_col,
                                    get_users_col)
    tag = secrets.token_hex(4)
    ids = {"case": f"MQ-C-{tag}", "old": f"MQ-L1-{tag}", "new": f"MQ-L2-{tag}", "client": f"MQ-CL-{tag}",
           "eng": f"MQ-E-{tag}"}
    await get_users_col().insert_many([
        {"_id": ids["client"], "role": "client", "full_name": "Sana", "email": f"c{tag}@x.test", "is_active": True},
        {"_id": ids["old"], "role": "lawyer", "full_name": "Adv Old", "email": f"o{tag}@x.test", "is_active": True},
        {"_id": ids["new"], "role": "lawyer", "full_name": "Adv New", "email": f"n{tag}@x.test", "is_active": True},
    ])
    now = datetime.now(timezone.utc)
    await get_cases_col().insert_one({
        "_id": ids["case"], "title": "Plot", "client_id": ids["client"], "lawyer_id": ids["new"],
        "status": "in_progress",
        "messages": [
            # a legacy row (no lawyer_id key) written during the OLD lawyer's engagement
            {"_id": "legacy1", "sender_id": ids["client"], "sender_role": "client", "text": "to old",
             "created_at": now - timedelta(days=20)},
            {"_id": "old1", "lawyer_id": ids["old"], "sender_id": ids["old"], "sender_role": "lawyer",
             "text": "old lawyer wrote", "created_at": now - timedelta(days=19)},
            {"_id": "new1", "lawyer_id": ids["new"], "sender_id": ids["new"], "sender_role": "lawyer",
             "text": "new lawyer wrote", "created_at": now - timedelta(days=1)},
        ]})
    await get_engagements_col().insert_one({
        "_id": ids["eng"], "case_id": ids["case"], "client_id": ids["client"], "lawyer_id": ids["old"],
        "status": "terminated", "accepted_at": now - timedelta(days=30), "terminated_at": now - timedelta(days=10)})
    yield ids
    await get_users_col().delete_many({"_id": {"$in": [ids["client"], ids["old"], ids["new"]]}})
    await get_cases_col().delete_one({"_id": ids["case"]})
    await get_engagements_col().delete_one({"_id": ids["eng"]})
    await get_notifications_col().delete_many({"user_id": {"$in": [ids["client"], ids["old"], ids["new"]]}})


async def test_the_former_lawyer_reads_only_their_own_and_cannot_write(w):
    from app.services import case_service as cs
    mine = await cs.list_messages(w["case"], w["old"], "lawyer")
    assert [m["_id"] for m in mine] == ["old1"]
    with pytest.raises(ForbiddenError):
        await cs.send_message(w["case"], w["old"], "lawyer", "Adv Old", "still here?")


async def test_a_legacy_row_from_an_ended_engagement_is_hidden_from_the_new_lawyer(w):
    from app.services import case_service as cs
    seen = [m["_id"] for m in await cs.list_messages(w["case"], w["new"], "lawyer")]
    assert seen == ["new1"]
    # the client still sees the whole history
    assert len(await cs.list_messages(w["case"], w["client"], "client")) == 3


async def test_a_retry_returns_the_stored_message_and_the_notice_has_no_text(w):
    from app.db.collections import get_cases_col, get_notifications_col
    from app.services import case_service as cs
    a = await cs.send_message(w["case"], w["client"], "client", "Sana", "My CNIC is 12345", client_key="k-1")
    b = await cs.send_message(w["case"], w["client"], "client", "Sana", "My CNIC is 12345", client_key="k-1")
    assert a["_id"] == b["_id"]
    case = await get_cases_col().find_one({"_id": w["case"]})
    assert sum(1 for m in case["messages"] if m.get("client_key") == "k-1") == 1
    notes = await get_notifications_col().find({"user_id": w["new"], "type": "case_message"}).to_list(5)
    assert len(notes) == 1 and "12345" not in notes[0]["body"]


async def test_no_message_to_an_inactive_account_and_the_thread_is_bounded(w, monkeypatch):
    from app.db.collections import get_users_col
    from app.services import case_service as cs
    await get_users_col().update_one({"_id": w["new"]}, {"$set": {"is_active": False}})
    with pytest.raises(ConflictError, match="no longer active"):
        await cs.send_message(w["case"], w["client"], "client", "Sana", "hello")
    await get_users_col().update_one({"_id": w["new"]}, {"$set": {"is_active": True}})
    monkeypatch.setattr(cs, "MAX_CASE_MESSAGES", 3)
    with pytest.raises(ConflictError, match="size limit"):
        await cs.send_message(w["case"], w["client"], "client", "Sana", "one more")


def test_appointment_threads_close_after_a_week_or_when_the_engagement_ended():
    from app.services.appointment_message_service import thread_state
    now = datetime.now(timezone.utc)
    assert thread_state({"status": "confirmed", "scheduled_at": now - timedelta(days=1)})["can_send"] is True
    assert thread_state({"status": "confirmed", "scheduled_at": now - timedelta(days=8)})["can_send"] is False
    assert thread_state({"status": "confirmed", "scheduled_at": now + timedelta(days=1),
                         "thread_closed": True})["can_send"] is False


def test_messages_are_one_category_and_never_muted():
    from app.services import notification_prefs as prefs
    assert prefs.category_of("appointment_message") == "message"
    assert prefs.category_of("case_message") == "message"
    assert "message" not in prefs.MUTABLE
