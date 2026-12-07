"""Tell the admins when a lawyer is ready for approval (2026-12-07).

When accounts are approved by an admin (LAWYER_AUTO_APPROVE off), a lawyer who
finishes onboarding used to land in the KYC queue silently: the admin saw a
count only by opening the panel. Now every active admin gets ONE in-app
notification per submission, which opens that lawyer's review.

"Ready" is the profile an admin can actually approve: waiting for review, with
a Bar number, a practice area and a province (process_kyc refuses an approval
without the last two). The onboarding wizard saves the province and the lawyer
profile in two parallel requests, so both paths call `announce_if_ready` and
whichever finishes second is the one that finds the profile complete.

Exactly once per submission: a conditional write sets
`lawyer_profile.kyc_review_announced`, and only the request that flips it sends.
A decision, a resubmission or a re-verification clears it (`reset`), so the
next time the lawyer is waiting the admins are told again.

Never fails the lawyer's request: the lawyer's save has already happened, and a
missed notice still leaves the lawyer in the queue and in the sidebar count.
"""
from __future__ import annotations

import logging

from app.core.constants import KycStatus, NotificationType

logger = logging.getLogger(__name__)

FLAG = "lawyer_profile.kyc_review_announced"


def ready_for_review(user: dict | None) -> bool:
    """Waiting for an admin, with everything an approval needs."""
    if not user or user.get("role") != "lawyer" or not user.get("is_active", True):
        return False
    lp = user.get("lawyer_profile") or {}
    if lp.get("kyc_verified"):
        return False
    if lp.get("kyc_status") not in (None, KycStatus.PENDING.value):
        return False   # rejected: only an explicit resubmission re-opens it
    return bool(str(lp.get("bar_number") or "").strip()
                and lp.get("specializations")
                and user.get("province"))


async def reset(user_id: str) -> None:
    """The next time this lawyer is waiting is a new submission."""
    from app.db.collections import get_users_col
    await get_users_col().update_one({"_id": user_id}, {"$unset": {FLAG: ""}})


async def announce_if_ready(user_id: str) -> bool:
    """Notify every active admin once, if this lawyer is now ready. True if sent."""
    try:
        return await _announce(user_id)
    except Exception:  # noqa: BLE001 - see the module docstring
        logger.exception("could not tell the admins that lawyer %s is waiting", user_id)
        return False


async def _announce(user_id: str) -> bool:
    from app.db.collections import get_users_col
    from app.services.notification_service import create_notification

    users = get_users_col()
    user = await users.find_one({"_id": user_id})
    if not ready_for_review(user):
        return False
    # Claim the announcement. Two parallel saves both reach here; only one
    # write matches, so the admins are told once.
    claimed = await users.update_one(
        {"_id": user_id, "role": "lawyer", "lawyer_profile.kyc_verified": {"$ne": True},
         FLAG: {"$ne": True}},
        {"$set": {FLAG: True}},
    )
    if claimed.modified_count != 1:
        return False

    lp = user.get("lawyer_profile") or {}
    name = (user.get("full_name") or "A lawyer").strip()
    bar = str(lp.get("bar_number") or "").strip()
    admins = await users.find({"role": "admin", "is_active": True}, {"_id": 1}).to_list(length=200)
    sent = 0
    for admin in admins:
        try:
            await create_notification(
                admin["_id"],
                NotificationType.KYC_SUBMITTED,
                "Lawyer waiting for approval",
                f"{name} (Bar {bar}) finished onboarding. Check their details and approve or reject.",
                payload={"lawyer_id": user_id},
            )
            sent += 1
        except Exception:  # noqa: BLE001 - one admin's failure must not stop the rest
            logger.exception("KYC notice to admin %s failed", admin["_id"])
    logger.info("lawyer %s waiting for approval; told %d admin(s)", user_id, sent)
    return True
