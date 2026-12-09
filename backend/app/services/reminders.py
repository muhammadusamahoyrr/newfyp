"""Custom reminders (Module 7, 2026-12-05).

A user sets a reminder (a title, an optional note, a time, optionally one of
their own cases). When its time comes the scheduler turns it into an in-app
notification. Each reminder fires at most once: a pending row is claimed
atomically (pending -> sent) before the notification is created, and the
notification carries a logical_event_id, so two overlapping sweeps cannot
notify twice.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

from app.core.exceptions import AppValidationError, NotFoundError

MAX_PENDING = 50
MAX_AHEAD = timedelta(days=366)


def _col():
    from app.db.mongodb import get_database
    return get_database()["reminders"]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _out(r: dict) -> dict:
    return {"id": r["_id"], "title": r["title"], "note": r.get("note") or "", "remind_at": r["remind_at"],
            "case_id": r.get("case_id"), "status": r["status"], "created_at": r.get("created_at")}


async def create(user_id: str, role: str, title: str, remind_at: datetime, note: str = "",
                 case_id: str | None = None) -> dict:
    title = (title or "").strip()
    if not title:
        raise AppValidationError("Give the reminder a title.")
    if remind_at.tzinfo is None:
        remind_at = remind_at.replace(tzinfo=timezone.utc)
    now = _now()
    if remind_at <= now:
        raise AppValidationError("Choose a time in the future.")
    if remind_at > now + MAX_AHEAD:
        raise AppValidationError("A reminder can be at most a year ahead.")
    if case_id:
        from app.services import case_service
        await case_service.get_case(case_id, user_id, role)          # only the user's own case
    if await _col().count_documents({"user_id": user_id, "status": "pending"}) >= MAX_PENDING:
        raise AppValidationError(f"You can have at most {MAX_PENDING} upcoming reminders.")
    doc = {"_id": secrets.token_urlsafe(12), "user_id": user_id, "title": title[:120], "note": (note or "").strip()[:500],
           "remind_at": remind_at, "case_id": case_id or None, "status": "pending", "created_at": now}
    await _col().insert_one(doc)
    return _out(doc)


async def list_mine(user_id: str) -> list[dict]:
    cur = _col().find({"user_id": user_id, "status": {"$in": ["pending", "sent"]}}).sort("remind_at", 1).limit(200)
    return [_out(r) for r in await cur.to_list(length=200)]


async def cancel(user_id: str, reminder_id: str) -> None:
    res = await _col().update_one({"_id": reminder_id, "user_id": user_id, "status": "pending"},
                                  {"$set": {"status": "cancelled", "cancelled_at": _now()}})
    if not res.matched_count:
        raise NotFoundError("Reminder")


async def send_due(limit: int = 200) -> int:
    """Notify every reminder whose time has come. Returns how many were sent."""
    from app.core.constants import NotificationType
    from app.services.notification_service import create_notification
    sent = 0
    for _ in range(limit):
        now = _now()
        r = await _col().find_one_and_update(
            {"status": "pending", "remind_at": {"$lte": now}},
            {"$set": {"status": "sent", "sent_at": now}}, sort=[("remind_at", 1)])
        if not r:
            break
        try:
            await create_notification(
                r["user_id"], NotificationType.REMINDER_DUE, f"Reminder: {r['title']}", r.get("note") or "",
                payload={"reminder_id": r["_id"], **({"case_id": r["case_id"]} if r.get("case_id") else {})},
                logical_event_id=f"reminder:{r['_id']}")
        except Exception:  # noqa: BLE001
            # Back to pending, a minute later (2026-12-09): it was left "sent"
            # with no notice, and the error ended the whole run.
            await _col().update_one(
                {"_id": r["_id"], "status": "sent"},
                {"$set": {"status": "pending", "remind_at": now + timedelta(minutes=1)},
                 "$unset": {"sent_at": ""}, "$inc": {"attempts": 1}})
            import logging
            logging.getLogger(__name__).exception("reminder %s: delivery failed; will retry", r["_id"])
            continue
        sent += 1
    return sent
