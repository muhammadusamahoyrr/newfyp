"""The lawyers' template library, served by the server (2026-12-09).

The 44 drafting templates are generated from the reference Word files by
frontend/scripts/build_lawyer_template_library.py, which writes the same
library twice: frontend/src/lib/lawyerTemplateLibrary.js (the fallback the
drafting page uses when the server is not reached) and
app/assets/lawyer_template_library.json (read here). A drift test keeps them
identical.

Served from here so the admin's choices apply: a template can be hidden from
lawyers, or put on a plan (Free / Professional / Firm, the lawyers' own
subscription tiers). The choices live in `template_flags` under "lib_<id>",
beside the client templates' flags.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

from app.core.exceptions import AppValidationError

_FILE = Path(__file__).resolve().parents[1] / "assets" / "lawyer_template_library.json"
# Lawyers by default; the admin can also give one to clients (as a template
# in their Documents), to both, or hide it (2026-12-09).
AUDIENCES = ("lawyers", "clients", "both", "hidden")
PREFIX = "lib_"


@lru_cache(maxsize=1)
def library() -> tuple[dict, ...]:
    with open(_FILE, encoding="utf-8") as fh:
        return tuple(json.load(fh))


def flag_id(tid: int) -> str:
    return f"{PREFIX}{int(tid)}"


def _known(fid: str) -> bool:
    if not isinstance(fid, str) or not fid.startswith(PREFIX):
        return False
    try:
        n = int(fid[len(PREFIX):])
    except ValueError:
        return False
    return any(t["id"] == n for t in library())


async def _flags() -> dict[str, dict]:
    from app.services.template_access import _col
    try:
        rows = await _col().find({"_id": {"$regex": f"^{PREFIX}"}}).to_list(length=200)
    except Exception:  # noqa: BLE001 -- unreadable: everything shown, on Free
        return {}
    return {r["_id"]: r for r in rows}


def _plan(row: dict | None) -> str:
    from app.services.template_access import PLANS
    p = (row or {}).get("plan")
    return p if p in PLANS else "free"


def _audience(row: dict | None) -> str:
    a = (row or {}).get("audience")
    return a if a in AUDIENCES else "lawyers"


async def admin_rows() -> list[dict]:
    flags = await _flags()
    return [{
        "template_type": flag_id(t["id"]), "label": t["name"], "category": t["cat"],
        "source": "library", "audience": _audience(flags.get(flag_id(t["id"]))),
        "plan": _plan(flags.get(flag_id(t["id"]))), "paid": _plan(flags.get(flag_id(t["id"]))) != "free",
        "allowed": ["clients", "lawyers", "both", "hidden"], "copyable": True,
    } for t in library()]


async def for_lawyer(user: dict) -> list[dict]:
    """The library as this lawyer is shown it: hidden templates left out; a
    template on a plan above theirs is listed without its text."""
    from app.services.template_access import _RANK, user_plan
    flags = await _flags()
    mine = await user_plan(user)
    out = []
    for t in library():
        row = flags.get(flag_id(t["id"]))
        if _audience(row) not in ("lawyers", "both"):
            continue
        need = _plan(row)
        locked = need != "free" and _RANK[mine] < _RANK[need]
        out.append({"id": t["id"], "plan": need, "locked": locked, "html": None if locked else t["html"]})
    return out


async def set_flag(actor: dict, fid: str, *, audience=None, plan=None) -> dict:
    from app.services.template_access import PLANS, _col
    if not _known(fid):
        raise AppValidationError("Unknown template")
    s: dict = {"updated_at": datetime.now(timezone.utc), "updated_by": actor.get("_id")}
    if audience is not None:
        if audience not in AUDIENCES:
            raise AppValidationError("Shown to must be clients, lawyers, both or hidden.")
        s["audience"] = audience
    if plan is not None:
        if plan not in PLANS:
            raise AppValidationError("plan must be one of: free, professional, firm")
        s["plan"] = plan
        s["paid"] = plan != "free"
    await _col().update_one({"_id": fid}, {"$set": s}, upsert=True)
    from app.services.admin_service import _audit
    await _audit(actor, "lawyer_template_flag_set", fid, {k: v for k, v in s.items() if k in ("audience", "plan")})
    return {"template_type": fid, **{k: v for k, v in s.items() if k in ("audience", "plan")}}
