import logging
import secrets
from datetime import datetime, timezone

from fastapi.encoders import jsonable_encoder
from pymongo.errors import DuplicateKeyError

from app.core.constants import NotificationType
from app.repositories.notification_repo import NotificationRepository

logger = logging.getLogger(__name__)
notification_repo = NotificationRepository()

# set by websocket manager at startup — avoids circular import
_ws_manager = None


def set_ws_manager(manager) -> None:
    global _ws_manager
    _ws_manager = manager


async def create_notification(
    user_id: str,
    type: NotificationType,
    title: str,
    body: str,
    payload: dict | None = None,
    logical_event_id: str | None = None,
    always: bool = False,
) -> dict:
    """Create a notification, optionally idempotent on `logical_event_id`.

    The DOCUMENTS_V2 outbox delivers at-least-once, so a redelivery must not
    produce a second notification (or a second WebSocket ping). When
    `logical_event_id` is supplied it is stored under a unique+sparse index; a
    duplicate-key means the notification is already there — that is SUCCESS, and
    the existing row is returned WITHOUT a second WS push. Legacy callers pass
    nothing and behave exactly as before.
    """
    # A category the user turned off is STORED HIDDEN, never pushed
    # (2026-12-09). It used to be dropped, so nothing could later say it had
    # been sent: reminder sweeps re-picked it every run, and a notice that
    # mattered was gone for good. Hidden rows are read, never listed, and
    # expire like any read row. `always` is for notices that must reach them.
    from app.services.notification_prefs import delivery_state
    muted, active = await delivery_state(user_id, type.value)
    muted = muted and not always

    doc = {
        "_id": secrets.token_urlsafe(16),
        "user_id": user_id,
        "type": type.value,
        "title": title,
        "body": body,
        "payload": payload or {},
        "read": muted,
        "read_at": datetime.now(timezone.utc) if muted else None,
        "created_at": datetime.now(timezone.utc),
    }
    if muted:
        doc["muted"] = True
    if logical_event_id is not None:
        doc["logical_event_id"] = logical_event_id
        try:
            await notification_repo.insert(doc)
        except DuplicateKeyError:
            # Already delivered by a prior attempt — return the existing row and
            # do NOT push again.
            existing = await notification_repo.find_one(
                {"logical_event_id": logical_event_id})
            return existing or doc
    else:
        await notification_repo.insert(doc)

    # Nothing to push: hidden, or the account is no longer active (a
    # deactivated user's open tab kept receiving pushes until its next
    # session check).
    if muted or not active:
        return doc

    # Push to WebSocket if user is connected. The row above IS the
    # notification; the push is a courtesy. A socket or Redis failure must not
    # turn a stored notification into an error -- an outbox would then retry a
    # delivery that already happened.
    if _ws_manager:
        try:
            await _ws_manager.send_to_user(
                user_id,
                {
                    "type": "notification",
                    "notification": jsonable_encoder(doc),
                },
            )
        except Exception as exc:  # noqa: BLE001
            # `exc.__class__`, not `type(exc)`: the parameter `type` shadows the builtin here.
            logger.warning("notification %s stored; websocket push failed (%s)",
                           doc["_id"], exc.__class__.__name__)

    return doc


# Unread notifications are always listed (up to this bound), however old.
# The list was the newest 30 of ALL notifications, so an unread one behind 30
# newer read ones was never shown and never counted on any badge.
MAX_UNREAD_LISTED = 100
RECENT_LISTED = 30


async def get_notifications(user_id: str) -> list[dict]:
    recent = await notification_repo.find_all_for_user(user_id, limit=RECENT_LISTED)
    unread = await notification_repo.find_many(
        {"user_id": user_id, "read": False, "muted": {"$ne": True}},
        sort=[("created_at", -1)], limit=MAX_UNREAD_LISTED)
    merged = {n["_id"]: n for n in recent}
    for n in unread:
        merged.setdefault(n["_id"], n)
    # (has a date, the date): rows without one sort last and are never
    # compared with a datetime.
    return sorted(merged.values(),
                  key=lambda n: (n.get("created_at") is not None, n.get("created_at") or 0),
                  reverse=True)


async def _say_read(user_id: str, message: dict) -> None:
    """Tell the user's other tabs and devices (2026-12-09): reading in one
    left every other bell counting until a reload."""
    if not _ws_manager:
        return
    try:
        await _ws_manager.send_to_user(user_id, {"type": "notifications_read", **message})
    except Exception as exc:  # noqa: BLE001
        logger.warning("read state push failed (%s)", exc.__class__.__name__)


async def mark_read(notification_id: str, user_id: str) -> bool:
    done = await notification_repo.mark_read(notification_id, user_id)
    await _say_read(user_id, {"ids": [notification_id]})
    return done


async def mark_all_read(user_id: str, before: datetime | None = None) -> None:
    """Everything up to `before` -- the newest notice the reader had in front
    of them (2026-12-09). Without it, one that arrived while they looked was
    marked read unseen."""
    await notification_repo.mark_all_read(user_id, before=before)
    await _say_read(user_id, {"all": True,
                              "before": before.isoformat() if before else None})
