"""Platform settings the admin controls (Module 9, 2026-12-05).

One document, `platform_settings/_id="global"`. Each setting is enforced on the
server, not only shown:

  client_signups_open / lawyer_signups_open  -> auth_service.register refuses
  announcement                               -> GET /settings/public, shown as a banner
  lawyer_auto_approve (None = the .env value) -> new lawyer accounts' KYC state
  free_chat_daily_limit (None = no limit)    -> the chat socket refuses the next
                                                question of a user without a paid plan

Reads are cached for a few seconds (every sign-up and chat question reads
them); an update replaces the cache at once, so the admin sees it applied.
Every change is written to the admin audit log with the values before/after.
"""
from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone

from pymongo.errors import DuplicateKeyError

from app.core.config import settings
from app.core.exceptions import AppValidationError

DEFAULTS = {
    "client_signups_open": True,
    "lawyer_signups_open": True,
    "announcement": "",
    "lawyer_auto_approve": None,
    "free_chat_daily_limit": None,
}
MAX_ANNOUNCEMENT = 300
_TTL = 10.0
_cache: dict = {"at": 0.0, "value": None}


def _col():
    from app.db.mongodb import get_database
    return get_database()["platform_settings"]


def _merge(doc: dict | None) -> dict:
    out = dict(DEFAULTS)
    for k in DEFAULTS:
        if doc and k in doc:
            out[k] = doc[k]
    return out


async def get(fresh: bool = False) -> dict:
    if not fresh and _cache["value"] is not None and time.monotonic() - _cache["at"] < _TTL:
        return dict(_cache["value"])
    try:
        value = _merge(await _col().find_one({"_id": "global"}))
    except Exception:  # noqa: BLE001 -- unreadable: the last known values, else the defaults
        import logging
        logging.getLogger(__name__).warning("platform settings unreadable; using last known/defaults")
        return dict(_cache["value"] or DEFAULTS)
    _cache.update(at=time.monotonic(), value=value)
    return dict(value)


def auto_approve_now() -> bool:
    """For the sync KYC helpers: the last read value (callers refresh it first)."""
    v = (_cache["value"] or {}).get("lawyer_auto_approve")
    return settings.lawyer_auto_approve if v is None else bool(v)


async def auto_approve() -> bool:
    v = (await get()).get("lawyer_auto_approve")
    return settings.lawyer_auto_approve if v is None else bool(v)


async def admin_view() -> dict:
    s = await get(fresh=True)
    return {**s, "lawyer_auto_approve_default": settings.lawyer_auto_approve,
            "lawyer_auto_approve_effective": await auto_approve()}


def _validate(changes: dict) -> dict:
    clean: dict = {}
    for k, v in changes.items():
        if k not in DEFAULTS:
            raise AppValidationError(f"Unknown setting: {k}")
        if k in ("client_signups_open", "lawyer_signups_open"):
            if not isinstance(v, bool):
                raise AppValidationError(f"{k} must be true or false")
        elif k == "announcement":
            v = str(v or "").strip()
            if len(v) > MAX_ANNOUNCEMENT:
                raise AppValidationError(f"The announcement can be at most {MAX_ANNOUNCEMENT} characters.")
        elif k == "lawyer_auto_approve":
            if v is not None and not isinstance(v, bool):
                raise AppValidationError("lawyer_auto_approve must be true, false or null")
            if v is True and settings.app_env.lower() == "production":
                raise AppValidationError("Auto-approving lawyers is not allowed in production.")
        elif k == "free_chat_daily_limit":
            if v is not None and (isinstance(v, bool) or not isinstance(v, int) or not 1 <= v <= 500):
                raise AppValidationError("The daily limit must be a whole number from 1 to 500, or no limit.")
        clean[k] = v
    return clean


async def update(actor: dict, changes: dict) -> dict:
    clean = _validate(changes)
    if not clean:
        return await admin_view()
    before = await get(fresh=True)
    await _col().update_one({"_id": "global"},
                            {"$set": {**clean, "updated_at": datetime.now(timezone.utc), "updated_by": actor.get("_id")}},
                            upsert=True)
    from app.services.admin_service import _audit
    await _audit(actor, "platform_settings_updated", "global",
                 {"before": {k: before[k] for k in clean}, "after": clean})
    return await admin_view()     # admin_view re-reads, refreshing the cache


async def public_view() -> dict:
    s = await get()
    return {"announcement": s["announcement"], "client_signups_open": s["client_signups_open"],
            "lawyer_signups_open": s["lawyer_signups_open"]}


async def assert_signups_open(role: str) -> None:
    s = await get(fresh=True)
    if role == "client" and not s["client_signups_open"]:
        raise AppValidationError("New client sign-ups are paused right now. Please try again later.")
    if role == "lawyer" and not s["lawyer_signups_open"]:
        raise AppValidationError("New lawyer sign-ups are paused right now. Please try again later.")


def _pkt_day(now: datetime | None = None) -> str:
    from datetime import timedelta
    return ((now or datetime.now(timezone.utc)) + timedelta(hours=5)).strftime("%Y-%m-%d")


async def take_chat_question(user_id: str) -> str | None:
    """Count one AI chat question against today's free limit.

    Returns the refusal text when the user has already used today's limit,
    else None. Users with a paid plan, and every user when no limit is set,
    are not counted. The count and the check are one atomic update: a
    question is counted only when it is under the limit.

    Fails OPEN: if the settings or the counter cannot be read, the question is
    answered. A broken counter must not take the chat down."""
    try:
        limit = (await get()).get("free_chat_daily_limit")
        if not limit:
            return None
        from app.services import subscription_service
        if await subscription_service.is_paid(user_id):
            return None
        from app.db.mongodb import get_database
        col = get_database()["chat_daily_usage"]
        key = f"{user_id}:{_pkt_day()}"
        try:
            # expires_at: rows are kept two days, then a TTL index removes them.
            await col.find_one_and_update({"_id": key, "count": {"$lt": limit}},
                                          {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": next_pkt_midnight() + timedelta(days=1)}},
                                          upsert=True)
            return None
        except DuplicateKeyError:
            return (f"You have used today's {limit} free AI questions. The limit resets at midnight "
                    "(Pakistan time). You can still message your lawyer and use the rest of Attorney.AI.")
    except Exception:  # noqa: BLE001 -- fail open
        import logging
        logging.getLogger(__name__).warning("chat daily limit unreadable for %s; allowing", user_id)
        return None


def next_pkt_midnight(now: datetime | None = None) -> datetime:
    """When today's count resets: the next midnight in Pakistan (UTC+5), in UTC."""
    from datetime import timedelta
    now = now or datetime.now(timezone.utc)
    pkt = now + timedelta(hours=5)
    midnight_pkt = (pkt + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return midnight_pkt - timedelta(hours=5)


async def chat_usage(user_id: str) -> dict:
    """Today's AI question count for the chat's limit card (2026-12-06).

    `limit` is None when there is no limit, or when this user is not counted
    (a paid plan). Read only: asking a question is what counts."""
    s = await get()
    limit = s.get("free_chat_daily_limit")
    out = {"limit": None, "used": 0, "remaining": None, "resets_at": next_pkt_midnight().isoformat()}
    if not limit:
        return out
    try:
        from app.services import subscription_service
        if await subscription_service.is_paid(user_id):
            return out
        from app.db.mongodb import get_database
        row = await get_database()["chat_daily_usage"].find_one({"_id": f"{user_id}:{_pkt_day()}"})
    except Exception:  # noqa: BLE001 -- unknown usage: show no card rather than a wrong one
        return out
    used = int((row or {}).get("count", 0))
    return {**out, "limit": limit, "used": used, "remaining": max(0, limit - used)}


# ── Module defaults per role (2026-12-06) ─────────────────────────────────────
# Stored under `modules: {client: {key: bool}, lawyer: {...}}` in the same
# document; read through app/services/modules.py. Cached like the rest.
_mod_cache: dict = {"at": 0.0, "value": None}


async def get_raw_modules(fresh: bool = False) -> dict:
    if not fresh and _mod_cache["value"] is not None and time.monotonic() - _mod_cache["at"] < _TTL:
        return _mod_cache["value"]
    try:
        doc = await _col().find_one({"_id": "global"}, {"modules": 1})
    except Exception:  # noqa: BLE001 -- unreadable: last known, else everything on
        return _mod_cache["value"] or {}
    value = (doc or {}).get("modules") or {}
    _mod_cache.update(at=time.monotonic(), value=value)
    return value


async def set_module_default(role: str, key: str, on: bool) -> None:
    await _col().update_one({"_id": "global"}, {"$set": {f"modules.{role}.{key}": on,
                                                          "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    await get_raw_modules(fresh=True)


async def give_back_chat_question(user_id: str) -> None:
    """Undo the count for a question the chat then refused without answering
    (busy, or a duplicate still in progress). Never below zero; never raises."""
    try:
        if not (await get()).get("free_chat_daily_limit"):
            return
        from app.db.mongodb import get_database
        await get_database()["chat_daily_usage"].update_one(
            {"_id": f"{user_id}:{_pkt_day()}", "count": {"$gt": 0}}, {"$inc": {"count": -1}})
    except Exception:  # noqa: BLE001
        pass
