"""Appointments ended by a support decision (2026-12-05 cross-actor review).

When an admin takes a lawyer off the platform (deactivates, deletes, rejects
their KYC), deactivates or deletes a client, or ends a case, the appointments
still ahead of them used to stay `pending` / `confirmed`: the other person
kept a meeting with someone who could no longer attend, and was never told.

Two halves, so the cancellation can ride inside the same transaction as the
decision that causes it:

* `cancel_upcoming(...)` writes, optionally with a session, and returns the
  appointments it actually moved;
* `announce(...)` tells people, after the commit, best-effort (a delivery
  failure never undoes a decision that already happened).

Only appointments that have NOT STARTED are touched. One that already took
place keeps its own record: its outcome (completed, no-show) is the lawyer's
to record and, if disputed, support's to correct.
"""
from __future__ import annotations

from datetime import datetime, timezone

from app.core.constants import AppointmentStatus, NotificationType
from app.db.collections import get_appointments_col

OPEN = (AppointmentStatus.PENDING.value, AppointmentStatus.CONFIRMED.value)

# Who is told, and what, when support takes someone off the platform. Never
# the reason: a deactivation or rejection is between support and that account.
GONE_NOTICE = {
    "lawyer": ("client", "Your appointment on {slot} was cancelled: this lawyer is no longer "
                         "available on Attorney.AI. You can book another lawyer."),
    "client": ("lawyer", "The appointment on {slot} was cancelled: the client's account is no "
                         "longer active on Attorney.AI."),
}
CASE_ENDED_BODY = 'The appointment on {{slot}} was cancelled because the case "{title}" was {label} by support.'


def _slot(value) -> str:
    if not isinstance(value, datetime):
        return "the booked time"
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    # Pakistan time (2026-12-09): a 15:00 PKT appointment read "10:00 UTC".
    from app.core.pkt import PKT
    return value.astimezone(PKT).strftime("%d %b %Y, %I:%M %p PKT")


async def cancel_upcoming(match: dict, *, code: str, reason: str,
                          session=None, now: datetime | None = None) -> list[dict]:
    """Cancel every open appointment matching `match` that has not started.

    `code` names the decision ("lawyer_deactivated", "case_ended_by_support",
    …) and is stored with the reason; `cancelled_from` keeps the status each
    one had. Returns the appointments that were moved, as they were before.
    """
    now = now or datetime.now(timezone.utc)
    col = get_appointments_col()
    flt = {**match, "status": {"$in": list(OPEN)}, "scheduled_at": {"$gte": now}}
    before = await col.find(flt, session=session).to_list(length=None)
    if not before:
        return []
    ids = [a["_id"] for a in before]
    # A pipeline update so each row keeps ITS OWN previous status, and the
    # status filter is re-asserted: a row that moved in between is left alone.
    await col.update_many(
        {"_id": {"$in": ids}, "status": {"$in": list(OPEN)}},
        [{"$set": {
            "cancelled_from": "$status",
            "status": AppointmentStatus.CANCELLED.value,
            "cancelled_by": "support",
            "cancel_code": code,
            "cancel_reason": reason,
            "updated_at": now,
        }}],
        session=session,
    )
    moved = await col.find(
        {"_id": {"$in": ids}, "status": AppointmentStatus.CANCELLED.value, "cancel_code": code},
        {"_id": 1}, session=session).to_list(length=None)
    moved_ids = {m["_id"] for m in moved}
    return [a for a in before if a["_id"] in moved_ids]


async def announce(appointments: list[dict], *, notify: str, title: str, body: str, code: str) -> None:
    """Tell the people on each cancelled appointment. `notify` is "client",
    "lawyer" or "both"; `body` may use {slot}. Best-effort, after the commit."""
    from app.services.appointment_service import _notify

    for a in appointments:
        recipients = {"client": [a.get("client_id")], "lawyer": [a.get("lawyer_id")],
                      "both": [a.get("client_id"), a.get("lawyer_id")]}[notify]
        for who in filter(None, recipients):
            await _notify(
                a["_id"], "support_cancel",
                user_id=who,
                type=NotificationType.APPOINTMENT_CANCELLED,
                title=title,
                body=body.format(slot=_slot(a.get("scheduled_at"))),
                payload={"appointment_id": a["_id"]},
                # One notice per appointment, decision and person, even if the
                # decision is replayed.
                logical_event_id=f"support_cancel:{a['_id']}:{code}:{who}",
            )


# ── Reconciliation ─────────────────────────────────────────────────────────────

def _off_platform_code(user: dict) -> str | None:
    """Why this account must not keep appointments, as the decision's own code;
    None when it may. Closed outranks inactive (closing also deactivates)."""
    role = user.get("role")
    if role not in GONE_NOTICE:
        return None
    if user.get("is_closed"):
        return f"{role}_account_closed"
    if user.get("is_active") is False:
        return f"{role}_deactivated"
    if role == "lawyer" and (user.get("lawyer_profile") or {}).get("kyc_status") == "rejected":
        return "lawyer_kyc_rejected"
    return None


async def reconcile(now: datetime | None = None) -> dict:
    """Finish any support cancellation a crash left half-done.

    The decision paths cancel at the moment of the decision (deactivation, KYC
    rejection and case end inside the same transaction; deletion right after
    the closure). This is the backstop for the gap a process death can leave
    between deletion's two steps, and for anything written outside those
    paths: it looks at every open appointment that has not started, and
    cancels the ones whose lawyer or client support has taken off the platform,
    or whose case support has ended. It uses each decision's own code, so a
    notice the decision already sent is not sent twice, and a second run finds
    nothing to do.
    """
    from app.db.collections import get_cases_col, get_users_col

    now = now or datetime.now(timezone.utc)
    open_appts = await get_appointments_col().find(
        {"status": {"$in": list(OPEN)}, "scheduled_at": {"$gte": now}},
        {"lawyer_id": 1, "client_id": 1, "case_id": 1}).to_list(length=None)
    if not open_appts:
        return {"people": 0, "cases": 0, "cancelled": 0}

    people = {a.get("lawyer_id") for a in open_appts} | {a.get("client_id") for a in open_appts}
    people.discard(None)
    cancelled = 0
    touched_people = 0
    users = await get_users_col().find(
        {"_id": {"$in": list(people)}},
        {"role": 1, "is_active": 1, "is_closed": 1, "lawyer_profile.kyc_status": 1}).to_list(length=None)
    for u in users:
        code = _off_platform_code(u)
        if not code:
            continue
        side = "lawyer_id" if u["role"] == "lawyer" else "client_id"
        moved = await cancel_upcoming({side: u["_id"]}, code=code,
                                      reason="No longer available on Attorney.AI", now=now)
        if moved:
            touched_people += 1
            cancelled += len(moved)
            notify, body = GONE_NOTICE[u["role"]]
            await announce(moved, notify=notify, title="Appointment cancelled", body=body, code=code)

    case_ids = {a.get("case_id") for a in open_appts} - {None}
    touched_cases = 0
    if case_ids:
        ended = await get_cases_col().find(
            {"_id": {"$in": list(case_ids)}, "ended_by_admin": {"$exists": True},
             "status": {"$in": ["closed", "dismissed"]}},
            {"title": 1, "case_number": 1, "status": 1}).to_list(length=None)
        for c in ended:
            moved = await cancel_upcoming({"case_id": c["_id"]}, code="case_ended_by_support",
                                          reason=f"The case was {c['status']} by support", now=now)
            if moved:
                touched_cases += 1
                cancelled += len(moved)
                title = c.get("title") or c.get("case_number") or "your case"
                await announce(moved, notify="both", title="Appointment cancelled",
                               body=CASE_ENDED_BODY.format(title=title, label=c["status"]),
                               code="case_ended_by_support")
    return {"people": touched_people, "cases": touched_cases, "cancelled": cancelled}
