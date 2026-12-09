"""Notification preferences (Module 7, 2026-12-05).

A user can turn a CATEGORY of in-app notifications off. A muted notification
is not stored and not pushed. Account and safety notices (KYC decisions,
disputes, anything uncategorised) cannot be muted. Reading the preference may
never stop a notification: on any failure the notification is delivered.

The categories mirror frontend/src/lib/notificationTarget.js
notificationCategory(), so the bell's filter chips and these switches agree.
"""
from __future__ import annotations

import logging

logger = logging.getLogger(__name__)

CATEGORIES: list[tuple[str, str]] = [
    ("appointment", "Appointments"),
    ("case", "Cases and hire requests"),
    ("hearing", "Hearings"),
    ("document", "Documents and agreements"),
    ("payment", "Payments and subscription"),
]
# "My reminders" is no longer a switch (2026-12-09): a reminder is one the
# user set themselves, and muting it marked it sent and delivered nothing.
MUTABLE = {c for c, _ in CATEGORIES}

# Never muted, whatever category they would fall in (2026-12-09): the answer
# to a report the user filed, a corrected record, a no-show recorded against
# them, the end of their representation, an admin's review alert. Muting
# "Appointments", "Cases" or "Payments" used to drop these for good.
ALWAYS_DELIVERED = frozenset({
    "appointment_dispute_resolved", "appointment_record_corrected",
    "appointment_no_show", "engagement_terminated", "payment_needs_review",
})


def category_of(type_value: str) -> str:
    t = str(type_value or "")
    if t in ALWAYS_DELIVERED:
        return "safety"
    # Both kinds of message (2026-12-09): an appointment message fell under
    # "Appointments". Messages are no longer a switch: unread counts come from
    # these notices, so muting them showed 0 unread for messages never read.
    if t in ("case_message", "appointment_message"):
        return "message"
    if t in ("hearing_scheduled", "hearing_reminder", "causelist_listed",
             "hearing_rescheduled", "hearing_cancelled"):
        return "hearing"
    if t == "reminder_due":
        return "reminder"
    if t.startswith("appointment_"):
        return "appointment"
    if t.startswith(("document_", "review_request_", "agreement_", "quick_review_")):
        return "document"
    if t.startswith("engagement_") or t in ("lawyer_assigned", "case_update"):
        return "case"
    if t.startswith(("payment_", "subscription_")):
        return "payment"
    if t.startswith("dispute_"):
        return "dispute"
    return "info"


def _users():
    from app.db.collections import get_users_col
    return get_users_col()


async def muted_categories(user_id: str) -> set[str]:
    user = await _users().find_one({"_id": user_id}, {"notification_prefs": 1})
    muted = ((user or {}).get("notification_prefs") or {}).get("muted") or []
    return {m for m in muted if m in MUTABLE}


async def is_muted(user_id: str, type_value: str) -> bool:
    cat = category_of(type_value)
    if cat not in MUTABLE:
        return False
    try:
        return cat in await muted_categories(user_id)
    except Exception:  # noqa: BLE001 -- fail open: a preference read never drops a notice
        logger.warning("notification prefs unreadable for %s; delivering", user_id)
        return False


async def delivery_state(user_id: str, type_value: str) -> tuple[bool, bool]:
    """(muted, active) for one notice, in one read. Fails open: unreadable
    means not muted and active."""
    try:
        user = await _users().find_one({"_id": user_id},
                                       {"notification_prefs": 1, "is_active": 1, "is_closed": 1})
    except Exception:  # noqa: BLE001
        logger.warning("notification prefs unreadable for %s; delivering", user_id)
        return False, True
    # A deactivated or closed account gets no live push (the row is kept, so
    # sweeps that check "already sent" stay settled and nothing is retried).
    active = (user or {}).get("is_active", True) is not False and not (user or {}).get("is_closed")
    cat = category_of(type_value)
    if cat not in MUTABLE:
        return False, active
    muted = ((user or {}).get("notification_prefs") or {}).get("muted") or []
    return cat in muted, active


async def get_prefs(user_id: str) -> dict:
    muted = await muted_categories(user_id)
    return {"categories": [{"id": c, "label": label, "on": c not in muted} for c, label in CATEGORIES]}


async def set_muted(user_id: str, muted: list[str]) -> dict:
    clean = sorted({m for m in muted if m in MUTABLE})
    await _users().update_one({"_id": user_id}, {"$set": {"notification_prefs.muted": clean}})
    return await get_prefs(user_id)
