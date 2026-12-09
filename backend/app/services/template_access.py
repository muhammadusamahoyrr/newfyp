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
_aud_cache: dict = {"at": 0.0, "aud": None}
# A built-in client template is in the clients' Documents by default; the
# admin can also give it to lawyers (its text, in Legal Drafting), to both, or
# hide it (2026-12-09). Only one with a text view can go to lawyers.
BUILTIN_AUDIENCES = ("clients", "lawyers", "both", "hidden")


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


async def audience_map(fresh: bool = False) -> dict[str, str]:
    """template_type -> audience, for every built-in template NOT on the
    default ("clients"). Unreadable: last known, else nothing hidden."""
    if not fresh and _aud_cache["aud"] is not None and time.monotonic() - _aud_cache["at"] < _TTL:
        return dict(_aud_cache["aud"])
    try:
        rows = await _col().find({"audience": {"$exists": True}}, {"_id": 1, "audience": 1}).to_list(length=1000)
    except Exception:  # noqa: BLE001
        return dict(_aud_cache["aud"] or {})
    aud = {r["_id"]: r["audience"] for r in rows if r.get("audience") in BUILTIN_AUDIENCES and r["audience"] != "clients"}
    _aud_cache.update(at=time.monotonic(), aud=aud)
    return dict(aud)


async def builtin_visible(user: dict, template_type: str | None) -> bool:
    """Whether this user may see a client built-in, by its "Shown to".

    Clients: shown to clients or both. Lawyers (2026-12-09): anything the
    admin did not HIDE -- they used to reach hidden ones on the bare routes.
    A "clients" built-in stays open to lawyers on purpose: a lawyer reviews
    and returns client documents of that type, and their own types
    (lawyer_draft, pleadings) are not on the audience list at all. Their
    template list (`reg_`) applies the finer setting. Admins always see."""
    if not template_type:
        return True
    role = user.get("role")
    if role not in ("client", "lawyer"):
        return True
    audience = (await audience_map()).get(template_type, "clients")
    if role == "lawyer":
        return audience != "hidden"
    return audience in ("clients", "both")


async def assert_visible(user: dict, template_type: str | None) -> None:
    """Refuse a built-in this user may not see, as if it did not exist."""
    from app.core.exceptions import NotFoundError
    if not await builtin_visible(user, template_type):
        raise NotFoundError("Template")


async def set_audience(actor: dict, template_type: str, audience) -> dict:
    from app.services import template_registry
    if audience not in BUILTIN_AUDIENCES:
        raise AppValidationError("Shown to must be clients, lawyers, both or hidden.")
    if not template_registry.known(template_type) or template_type in template_registry.SYSTEM_ISSUED \
            or template_type in template_registry.FREEFORM:
        raise AppValidationError("Unknown template")
    if audience in ("lawyers", "both") and not template_registry.text_editable(template_type):
        raise AppValidationError(
            "This template exists only as a PDF (calculated or in Urdu), so it has no text a "
            "lawyer could draft from. Show it to clients or hide it.")
    await _col().update_one({"_id": template_type},
                            {"$set": {"audience": audience, "updated_at": datetime.now(timezone.utc),
                                      "updated_by": actor.get("_id")}}, upsert=True)
    from app.services.admin_service import _audit
    await _audit(actor, "template_audience_set", template_type, {"audience": audience})
    await audience_map(fresh=True)
    return {"template_type": template_type, "audience": audience}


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
    """A plan gates LAWYERS only (2026-12-09). Plans are the lawyers'
    subscription tiers; a client cannot buy one, so a plan on a template used
    to lock it for every client for good. A client may use any template they
    are shown."""
    if not template_type:
        return True
    if user.get("role") != "lawyer":
        return True
    plans = await plan_map() if plans is None else plans
    need = plans.get(template_type, "free")
    if need == "free":
        return True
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
    lawyer = user.get("role") == "lawyer"
    for it in items:
        # A client is never on a plan, and none applies to them (2026-12-09).
        need = plans.get(it["template_type"], "free") if lawyer else "free"
        it["plan"] = need
        it["plan_name"] = PLAN_NAMES[need]
        it["paid"] = need != "free"
        it["locked"] = need != "free" and _RANK[mine] < _RANK[need]
    return items


async def admin_list() -> list[dict]:
    from app.services import template_registry, uploaded_templates
    plans = await plan_map(fresh=True)
    aud = await audience_map(fresh=True)
    out = []
    for up in await uploaded_templates.admin_rows():
        out.append({**up, "paid": up["plan"] != "free", "allowed": list(uploaded_templates.AUDIENCES), "copyable": True})
    for t in template_registry.listing(include_system=False, include_lawyer_authored=False):
        need = plans.get(t["template_type"], "free")
        editable = template_registry.text_editable(t["template_type"])
        out.append({"template_type": t["template_type"], "label": t.get("label") or t["template_type"],
                    "category": t.get("category"), "plan": need, "paid": need != "free",
                    "source": "built-in", "audience": aud.get(t["template_type"], "clients"),
                    "allowed": list(BUILTIN_AUDIENCES) if editable else ["clients", "hidden"],
                    "copyable": editable, "pdf_only": not editable})
    # The lawyers' library (2026-12-09): shown to lawyers or hidden, on a plan.
    from app.services import lawyer_library
    out.extend(await lawyer_library.admin_rows())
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
