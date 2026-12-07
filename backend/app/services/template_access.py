"""Template plans (Module 6, 2026-12-05; plan names 2026-12-06).

Every template is on the Free plan unless the admin puts it on a higher one,
named as the website's plans are: Free, Professional, Firm. A template on a
plan can be used by a lawyer whose current plan is that one or higher;
clients have no plan to buy, so for them anything above Free is shown with
its plan name and locked. The rule is enforced where a document is made from
a template (documents v2 create/generate, the legacy generate and the quick
notice), not only in the screen.

Rows written before plan names (`paid: true`) read as Professional.
"""
from __future__ import annotations

import time
from datetime import datetime, timezone

from fastapi import HTTPException

from app.core.exceptions import AppValidationError

PLANS = ("free", "professional", "firm")
PLAN_NAMES = {"free": "Free", "professional": "Professional", "firm": "Firm"}
_RANK = {p: i for i, p in enumerate(PLANS)}
_TTL = 10.0
_cache: dict = {"at": 0.0, "plans": None}


def _col():
    from app.db.mongodb import get_database
    return get_database()["template_flags"]


def _plan_of(row: dict) -> str:
    plan = row.get("plan")
    if plan in _RANK:
        return plan
    return "professional" if row.get("paid") is True else "free"


async def plan_map(fresh: bool = False) -> dict[str, str]:
    """template_type -> plan, for every template NOT on Free."""
    if not fresh and _cache["plans"] is not None and time.monotonic() - _cache["at"] < _TTL:
        return dict(_cache["plans"])
    try:
        rows = await _col().find({}, {"_id": 1, "plan": 1, "paid": 1}).to_list(length=1000)
    except Exception:  # noqa: BLE001 -- unreadable: last known, else everything Free
        return dict(_cache["plans"] or {})
    plans = {r["_id"]: _plan_of(r) for r in rows if _plan_of(r) != "free"}
    _cache.update(at=time.monotonic(), plans=plans)
    return dict(plans)


async def paid_set(fresh: bool = False) -> set[str]:
    """Templates above the Free plan (kept for callers that only need yes/no)."""
    return set(await plan_map(fresh))


async def user_plan(user: dict) -> str:
    """The plan this user holds: a lawyer's live subscription tier; a client is Free."""
    if user.get("role") != "lawyer":
        return "free"
    from app.services import subscription_service
    tier = await subscription_service.get_tier(str(user["_id"]))
    return tier if tier in _RANK else "free"


async def can_use(user: dict, template_type: str | None, plans: dict | None = None) -> bool:
    if not template_type:
        return True
    plans = await plan_map() if plans is None else plans
    need = plans.get(template_type, "free")
    if need == "free":
        return True
    if user.get("role") != "lawyer":
        return False
    return _RANK[await user_plan(user)] >= _RANK[need]


async def assert_usable(user: dict, template_type: str | None) -> None:
    if not await can_use(user, template_type):
        need = (await plan_map()).get(template_type, "professional")
        raise HTTPException(status_code=403, detail={
            "code": "paid_template", "plan": need,
            "message": f"This template is available on the {PLAN_NAMES[need]} plan."})


async def annotate(items: list[dict], user: dict) -> list[dict]:
    """Add `plan`, `plan_name`, `paid` and `locked` (for THIS user) to the catalogue."""
    plans = await plan_map()
    mine = await user_plan(user) if plans else "free"
    for it in items:
        need = plans.get(it["template_type"], "free")
        it["plan"] = need
        it["plan_name"] = PLAN_NAMES[need]
        it["paid"] = need != "free"
        it["locked"] = need != "free" and (user.get("role") != "lawyer" or _RANK[mine] < _RANK[need])
    return items


async def admin_list() -> list[dict]:
    from app.services import template_registry
    plans = await plan_map(fresh=True)
    out = []
    for t in template_registry.listing(include_system=False, include_lawyer_authored=False):
        need = plans.get(t["template_type"], "free")
        out.append({"template_type": t["template_type"], "label": t.get("label") or t["template_type"],
                    "category": t.get("category"), "plan": need, "paid": need != "free"})
    return out


async def set_plan(actor: dict, template_type: str, plan) -> dict:
    from app.services import template_registry
    if plan not in _RANK:
        raise AppValidationError("plan must be one of: free, professional, firm")
    if not template_registry.known(template_type) or template_type in template_registry.SYSTEM_ISSUED \
            or template_type in template_registry.FREEFORM:
        raise AppValidationError("Unknown template")
    await _col().update_one({"_id": template_type},
                            {"$set": {"plan": plan, "paid": plan != "free", "updated_at": datetime.now(timezone.utc),
                                      "updated_by": actor.get("_id")}}, upsert=True)
    from app.services.admin_service import _audit
    await _audit(actor, "template_plan_set", template_type, {"plan": plan})
    await plan_map(fresh=True)
    return {"template_type": template_type, "plan": plan, "plan_name": PLAN_NAMES[plan]}


async def set_paid(actor: dict, template_type: str, paid) -> dict:
    """The earlier yes/no form: Paid means Professional."""
    if not isinstance(paid, bool):
        raise AppValidationError("paid must be true or false")
    return await set_plan(actor, template_type, "professional" if paid else "free")
