"""Sidebar modules the admin can turn off (2026-12-06).

Two layers: a default per role (all clients, all lawyers), kept in the
platform settings document, and an override per user (`users.module_overrides`).
The effective value is the user's override if set, else the role default,
else ON. Dashboard/Overview are not listed: a user always has a home screen.

A module that is off stays in the sidebar but is disabled ("Turned off by the
admin"). The server also refuses the module's own API where that API belongs
to the module alone: client AI Chat (the chat socket), Legal Intake, the
lawyer's Cause Lists and AI Assistant research, and Agreements. Screens whose
APIs other screens also read (appointments, cases, documents...) are switched
off in the app only, so turning one off cannot break another page.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials

from app.core.exceptions import AppValidationError, AuthError, NotFoundError

MODULES: dict[str, list[tuple[str, str]]] = {
    "client": [
        ("intake", "Legal Intake"), ("lawyers", "Lawyers"), ("appointments", "My Appointments"),
        ("tracking", "My Cases"), ("chatbot", "AI Chat"), ("documents", "Documents"), ("agreements", "Agreements"),
    ],
    "lawyer": [
        ("appointments", "Appointments"), ("cases", "Cases"), ("clients", "Clients"), ("causelist", "Cause Lists"),
        ("ai-legal", "AI Assistant"), ("documents", "Document Review"), ("doc-automation", "Legal Drafting"),
        ("vault", "Vault"), ("agreements", "Agreements"), ("caselaw", "Legal Library"),
        ("bail-checker", "Bail Checker"), ("calculators", "Calculators"),
    ],
}
KEYS = {role: {k for k, _ in items} for role, items in MODULES.items()}
OFF_MESSAGE = "This feature is turned off by the admin. Contact the admin if you need it."


def _users():
    from app.db.collections import get_users_col
    return get_users_col()


async def role_defaults() -> dict[str, dict[str, bool]]:
    from app.services import platform_settings
    stored = (await platform_settings.get_raw_modules()) or {}
    return {role: {k: bool((stored.get(role) or {}).get(k, True)) for k in KEYS[role]} for role in MODULES}


def _effective(role: str, defaults: dict, overrides: dict | None) -> dict[str, bool]:
    if role not in KEYS:
        return {}
    o = overrides or {}
    return {k: (o[k] if isinstance(o.get(k), bool) else defaults[role][k]) for k in KEYS[role]}


async def for_user(user: dict) -> dict[str, bool]:
    return _effective(user.get("role"), await role_defaults(), user.get("module_overrides"))


async def is_on(user: dict, key: str) -> bool:
    role = user.get("role")
    if key not in KEYS.get(role, set()):
        return True                      # not a module of this role: nothing to switch off
    try:
        return (await for_user(user))[key]
    except Exception:  # noqa: BLE001 -- unreadable settings: the module stays on
        return True


def module_guard(key: str):
    """A route dependency: refuse with 403 `module_off` when THIS user's module is off.

    Signed-out callers pass through (the route's own auth decides), so a public
    route on the same router keeps working."""
    from app.dependencies import bearer, get_current_user

    async def guard(request: Request, credentials: HTTPAuthorizationCredentials | None = Depends(bearer)):
        if not credentials:
            return
        try:
            user = await get_current_user(request, credentials)
        except AuthError:
            return
        if not await is_on(user, key):
            raise HTTPException(status_code=403, detail={"code": "module_off", "module": key, "message": OFF_MESSAGE})
    return guard


async def admin_defaults_view() -> dict:
    d = await role_defaults()
    return {role: [{"key": k, "label": label, "on": d[role][k]} for k, label in MODULES[role]] for role in MODULES}


async def set_role_default(actor: dict, role: str, key: str, on) -> dict:
    if role not in MODULES or key not in KEYS[role]:
        raise AppValidationError("Unknown module")
    if not isinstance(on, bool):
        raise AppValidationError("on must be true or false")
    from app.services import platform_settings
    await platform_settings.set_module_default(role, key, on)
    from app.services.admin_service import _audit
    await _audit(actor, "module_default_set", f"{role}:{key}", {"on": on})
    return await admin_defaults_view()


async def admin_user_view(user_id: str) -> dict:
    user = await _users().find_one({"_id": user_id}, {"role": 1, "module_overrides": 1, "full_name": 1})
    if not user or user.get("role") not in MODULES:
        raise NotFoundError("User")
    defaults = await role_defaults()
    o = user.get("module_overrides") or {}
    eff = _effective(user["role"], defaults, o)
    return {"user_id": user_id, "role": user["role"], "modules": [
        {"key": k, "label": label, "default": defaults[user["role"]][k],
         "override": o.get(k) if isinstance(o.get(k), bool) else None, "on": eff[k]}
        for k, label in MODULES[user["role"]]]}


async def set_user_override(actor: dict, user_id: str, key: str, value) -> dict:
    user = await _users().find_one({"_id": user_id}, {"role": 1})
    if not user or user.get("role") not in MODULES:
        raise NotFoundError("User")
    if key not in KEYS[user["role"]]:
        raise AppValidationError("Unknown module")
    if value is not None and not isinstance(value, bool):
        raise AppValidationError("value must be true, false or null (follow the default)")
    upd = ({"$unset": {f"module_overrides.{key}": ""}} if value is None
           else {"$set": {f"module_overrides.{key}": value}})
    upd.setdefault("$set", {})["updated_at"] = datetime.now(timezone.utc)
    await _users().update_one({"_id": user_id}, upd)
    from app.services.admin_service import _audit
    await _audit(actor, "module_override_set", user_id, {"module": key, "value": value})
    return await admin_user_view(user_id)
