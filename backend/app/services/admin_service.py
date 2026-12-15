import logging
import re
import secrets
from datetime import datetime, timedelta, timezone

from app.core.constants import (
    TERMINAL_CASE_STATUSES,
    CaseStatus,
    KycStatus,
    NotificationType,
)
from app.core.exceptions import AppValidationError, ConflictError, NotFoundError
from app.core.security import TOKENS_VALID_FROM, hash_password_async, password_change_cutoff
from app.db.collections import (
    get_admin_audit_col,
    get_agreements_col,
    get_appointments_col,
    get_cases_col,
    get_documents_col,
    get_users_col,
)
from app.repositories.case_repo import CaseRepository
from app.repositories.user_repo import UserRepository
from app.services.auth_service import initial_kyc_fields
from app.services.notification_service import create_notification
from app.utils.email import send_kyc_result_email
from app.utils.validators import PASSWORD_POLICY, validate_password_strength

logger = logging.getLogger(__name__)

user_repo = UserRepository()
case_repo = CaseRepository()


_SECRET_TOP_LEVEL = ("password_hash", "cnic_encrypted")


async def _audit(actor: dict, action: str, target_id: str | None, detail: dict | None = None) -> None:
    """Record which admin did what. Never raises.

    An audit write must not fail the action it describes — a failed insert here
    would otherwise turn a successful KYC approval into a 500 and leave the
    lawyer verified but the admin believing it had not worked. The failure is
    logged loudly instead, matching provenance_service.record_answer.
    """
    try:
        await get_admin_audit_col().insert_one({
            "_id": secrets.token_urlsafe(16),
            "action": action,
            "actor_id": (actor or {}).get("_id"),
            "actor_email": (actor or {}).get("email"),
            "target_id": target_id,
            "detail": detail or {},
            "timestamp": datetime.now(timezone.utc),
        })
    except Exception:
        logger.exception("admin audit write failed: action=%s target=%s", action, target_id)


# What the other person is told when support takes someone off the platform
# (2026-12-05 cross-actor review, item 3). Shared with the reconciler.
from app.services.support_cancellations import GONE_NOTICE as _GONE_NOTICE  # noqa: E402


async def _off_platform(user: dict, code: str, write=None) -> list[dict]:
    """Cancel the upcoming appointments of someone support has taken off the
    platform, in ONE transaction with `write` (the decision itself, given the
    session) when there is one. Returns what was cancelled; announcing is the
    caller's, after the commit."""
    from app.db.mongodb import get_client
    from app.services import support_cancellations

    side = {"lawyer": "lawyer_id", "client": "client_id"}.get(user.get("role"))
    if side is None:
        if write is not None:
            async with await get_client().start_session() as s:
                await s.with_transaction(write)
        return []

    async def _txn(session):
        if write is not None:
            await write(session)
        return await support_cancellations.cancel_upcoming(
            {side: user["_id"]}, code=code,
            reason="No longer available on Attorney.AI", session=session)

    async with await get_client().start_session() as s:
        return await s.with_transaction(_txn)


async def _announce_off_platform(user: dict, cancelled: list[dict], code: str) -> None:
    from app.services import support_cancellations
    if not cancelled or user.get("role") not in _GONE_NOTICE:
        return
    notify, body = _GONE_NOTICE[user["role"]]
    await support_cancellations.announce(
        cancelled, notify=notify, title="Appointment cancelled", body=body, code=code)


def _is_self(actor: dict, target_id: str) -> bool:
    return bool(actor) and actor.get("_id") == target_id


async def _assert_not_last_admin(target_id: str) -> None:
    """Refuse to remove the last admin's access.

    Deactivating or demoting the only remaining admin locks everyone out of
    every admin route, and there is no provisioning path back in:
    auth_service.register explicitly refuses the admin role, so recovery would
    mean editing the database by hand.
    """
    target = await user_repo.find_by_id(target_id)
    if not target or target.get("role") != "admin":
        return
    remaining = await get_users_col().count_documents(
        {"role": "admin", "is_active": True, "_id": {"$ne": target_id}}
    )
    if remaining == 0:
        raise AppValidationError(
            "This is the last active admin account. Promote another admin "
            "before removing this one, or the system will have no administrator."
        )


def _safe_user(u: dict) -> dict:
    """Admin-facing view of a user document.

    Also drops lawyer_profile.specialization_embedding — 384 floats of internal
    matching state that user_service._sanitize already strips for exactly this
    reason. UserProfileResponse passes lawyer_profile through as a raw dict, so
    anything left in the sub-document reaches the client.
    """
    out = {k: v for k, v in u.items() if k not in _SECRET_TOP_LEVEL}
    lp = out.get("lawyer_profile")
    if isinstance(lp, dict) and "specialization_embedding" in lp:
        lp = dict(lp)
        lp.pop("specialization_embedding", None)
        out["lawyer_profile"] = lp
    return out


def _pending_kyc_filter() -> dict:
    """THE definition of "waiting for KYC review". The queue and the
    dashboard count both read it, so the two numbers cannot disagree."""
    return {
            "role": "lawyer",
            "lawyer_profile.kyc_verified": False,
            "lawyer_profile.bar_number": {"$ne": None},
            "is_active": True,
            # Rejected lawyers are NOT pending. Previously nothing distinguished
            # them, so a rejection reappeared in this queue on every load and was
            # re-reviewed forever with no sign a decision had been taken.
            #
            # A MISSING kyc_status counts as pending: documents written before
            # this field existed are genuinely awaiting review, and excluding
            # them would silently empty the queue on deploy.
            "$or": [
                {"lawyer_profile.kyc_status": KycStatus.PENDING.value},
                {"lawyer_profile.kyc_status": {"$exists": False}},
                {"lawyer_profile.kyc_status": None},
            ],
    }


async def list_pending_kyc() -> list[dict]:
    users = await user_repo.find_many(_pending_kyc_filter())
    # _safe_user rather than an inline copy of it — the duplicate here is how
    # this endpoint would have kept leaking the embedding after the shared
    # helper was fixed.
    return [_safe_user(u) for u in users]


def _matchability_gaps(lawyer: dict) -> list[str]:
    """What is missing before this lawyer could ever be matched to a case.

    Every filtered query in the system keys off the top-level `province` and
    `lawyer_profile.specializations`. A lawyer approved without them is verified
    and invisible: `find_lawyers` filters them out, and their embedding carries
    no domain signal. Before this check existed, 17 of 25 verified lawyers had
    no province and 16 of 25 had no specialization.

    A lawyer who genuinely practises nationwide is `province: "federal"` — which
    `query_similar_lawyers` already treats as matching every province. `None`
    means "unknown", never "everywhere", and is what this refuses.
    """
    gaps = []
    if not lawyer.get("province"):
        gaps.append(
            "a province (use 'federal' for a nationwide practice)"
        )
    if not (lawyer.get("lawyer_profile") or {}).get("specializations"):
        gaps.append("at least one specialization")
    return gaps


async def process_kyc(lawyer_id: str, approved: bool, reason: str | None,
                      actor: dict | None = None) -> int:
    """Approve or reject. Returns how many appointments a rejection cancelled."""
    # Imported here, not at module scope: app.ai pulls in chromadb and the
    # embedding model, and admin_service is imported by routes that never
    # touch either.
    from app.ai.lawyer_embeddings import forget_lawyers, schedule_embed

    lawyer = await user_repo.find_by_id(lawyer_id)
    if not lawyer or lawyer.get("role") != "lawyer":
        raise NotFoundError("Lawyer")

    from app.services import kyc_announce

    if approved:
        # Approving an unmatchable profile is a silent failure: the lawyer is
        # told they can now receive cases, and then never appears in a single
        # search or match. Refuse, and say exactly what the profile needs.
        gaps = _matchability_gaps(lawyer)
        if gaps:
            raise AppValidationError(
                "This profile cannot be approved yet — it is missing "
                + " and ".join(gaps)
                + ". Without these the lawyer is verified but will never appear "
                  "in a client's search or match results. Ask them to complete "
                  "their profile, then approve."
            )

        await user_repo.update_one(
            {"_id": lawyer_id},
            {
                "$set": {
                    "lawyer_profile.kyc_verified": True,
                    "lawyer_profile.kyc_status": KycStatus.APPROVED.value,
                    "lawyer_profile.kyc_rejection_reason": None,
                    "updated_at": datetime.now(timezone.utc),
                }
            },
        )
        await create_notification(
            lawyer_id,
            NotificationType.KYC_APPROVED,
            "KYC Approved",
            "Your lawyer profile has been verified. You can now receive cases.",
        )
        try:
            await send_kyc_result_email(lawyer["email"], approved=True)
        except Exception:
            # Decision + in-app notification are already persisted; the failed
            # delivery is logged loudly by the email util.
            logger.error("KYC approval email not delivered to %s", lawyer["email"])
        await _audit(actor, "kyc.approved", lawyer_id)
        # Decided: a later return to the queue is a new submission.
        await kyc_announce.reset(lawyer_id)
        # Approval is what makes a lawyer matchable, so it is what indexes them.
        # This used to be a manual admin endpoint nobody called, which is why
        # the vector store held two smoke-test rows and no real lawyer at all.
        # Scheduled after the decision is committed and cannot undo it.
        schedule_embed(lawyer_id)
    else:
        async def _reject(session):
            await get_users_col().update_one(
                {"_id": lawyer_id},
                {
                    "$set": {
                        "lawyer_profile.kyc_verified": False,
                        "lawyer_profile.kyc_status": KycStatus.REJECTED.value,
                        "lawyer_profile.kyc_rejection_reason": reason or "Not specified",
                        "updated_at": datetime.now(timezone.utc),
                    }
                },
                session=session,
            )
        # A rejected lawyer cannot keep meetings with clients: the rejection
        # and the cancellation of their upcoming appointments commit together.
        cancelled = await _off_platform(lawyer, "lawyer_kyc_rejected", _reject)
        await _announce_off_platform(lawyer, cancelled, "lawyer_kyc_rejected")
        await create_notification(
            lawyer_id,
            NotificationType.KYC_REJECTED,
            "KYC Rejected",
            f"Your verification was rejected. Reason: {reason or 'Not specified'}",
        )
        try:
            await send_kyc_result_email(lawyer["email"], approved=False, reason=reason)
        except Exception:
            logger.error("KYC rejection email not delivered to %s", lawyer["email"])
        await _audit(actor, "kyc.rejected", lawyer_id, {"reason": reason or "Not specified"})
        await kyc_announce.reset(lawyer_id)
        # A rejected lawyer must leave the candidate pool. Rejection can follow
        # an earlier approval, and nothing used to remove a vector once written.
        forget_lawyers([lawyer_id])
        return len(cancelled)
    return 0


async def get_analytics() -> dict:
    users_col = get_users_col()
    cases_col = get_cases_col()

    total_users = await users_col.count_documents({})
    total_cases = await cases_col.count_documents({})
    total_agreements = await get_agreements_col().count_documents({})
    total_documents = await get_documents_col().count_documents({})
    # Counts what the QUEUE shows. Using kyc_verified alone would include
    # rejected lawyers, so the dashboard number and the review list disagreed.
    pending_kyc = await users_col.count_documents(_pending_kyc_filter())

    users_by_role: dict[str, int] = {}
    for role in ["client", "lawyer", "admin"]:
        users_by_role[role] = await users_col.count_documents({"role": role})

    cases_by_type: dict[str, int] = {}
    for ct in ["civil", "criminal", "constitutional", "family"]:
        cases_by_type[ct] = await cases_col.count_documents({"case_type": ct})

    # Derived from the enum, not hand-listed.
    #
    # The hand-written list was exactly `CaseStatus` minus `DRAFT`, because it
    # predated drafts existing. `total_cases` counts every row, so the breakdown
    # silently stopped summing to the total the moment intake began producing
    # unconfirmed drafts — and the missing count was invisible rather than wrong,
    # which is worse. Reading the enum means a future status cannot go unreported
    # the same way.
    cases_by_status: dict[str, int] = {}
    for st in [s.value for s in CaseStatus]:
        cases_by_status[st] = await cases_col.count_documents({"status": st})

    return {
        "total_users": total_users,
        "users_by_role": users_by_role,
        "total_cases": total_cases,
        "cases_by_type": cases_by_type,
        "cases_by_status": cases_by_status,
        "pending_kyc": pending_kyc,
        "total_agreements": total_agreements,
        "total_documents": total_documents,
    }


# ── User management ──────────────────────────────────────────────────────────

async def list_users(page: int, page_size: int, role: str | None, search: str | None) -> dict:
    query: dict = {}
    if role and role != "all":
        query["role"] = role
    if search:
        # Escaped: the admin types text, not a pattern. Raw, "(" or "[" made
        # an invalid regex (the list came back as "no users"), and a crafted
        # pattern could make every search scan expensively.
        pattern = re.escape(search.strip()[:100])
        query["$or"] = [
            {"full_name": {"$regex": pattern, "$options": "i"}},
            {"email": {"$regex": pattern, "$options": "i"}},
        ]
    result = await user_repo.paginate(query, page, page_size)
    # The Users table's Sidebar column (2026-12-06): which sidebar modules each
    # client or lawyer cannot open, from one read of the role defaults.
    from app.services import modules as _modules
    defaults = await _modules.role_defaults()
    items = []
    for u in result.items:
        row = _safe_user(u)
        if u.get("role") in _modules.MODULES:
            eff = _modules._effective(u["role"], defaults, u.get("module_overrides"))
            row["modules_off"] = [k for k, _ in _modules.MODULES[u["role"]] if not eff[k]]
        items.append(row)
    return {
        "items": items,
        "total": result.total,
        "page": result.page,
        "page_size": result.page_size,
        "pages": result.pages,
    }


async def create_user(full_name: str, email: str, role: str,
                      actor: dict | None = None, details: dict | None = None) -> dict:
    """Create an account and email its owner a link to set their password.

    The admin used to type the password, so an admin knew it and could sign
    in as that person. The stored hash is now of a random secret nobody sees;
    the account becomes usable when its owner follows the link.
    """
    from app.services import platform_settings
    await platform_settings.get(fresh=True)   # the current auto-approve setting (Module 9)
    password = secrets.token_urlsafe(32)
    existing = await user_repo.find_by_email(email)
    if existing:
        raise ConflictError("Email already registered")
    user_id = secrets.token_urlsafe(16)
    d = details or {}
    # Same shape the lawyer's own onboarding saves: city is folded into the
    # address line. Only profile facts are kept here; a bar number does not
    # verify anyone (KYC still waits for documents).
    address = ", ".join(x for x in ((d.get("address") or "").strip(), (d.get("city") or "").strip()) if x) or None
    lawyer_profile = None
    if role == "lawyer":
        lawyer_profile = {"bar_number": d.get("bar_number"), "specializations": list(d.get("specializations") or []),
                          **initial_kyc_fields(),
                          "rating": 0.0, "total_reviews": 0, "availability": True,
                          "bio": (d.get("bio") or "").strip() or None,
                          "experience_years": d.get("experience_years") or 0,
                          "hourly_rate": d.get("hourly_rate")}
        if address:
            lawyer_profile["address"] = address
    province = d.get("province")
    doc = {
        "_id": user_id,
        "role": role,
        "email": email.lower(),
        "password_hash": await hash_password_async(password),
        "full_name": full_name,
        "phone": d.get("phone") or None,
        "province": getattr(province, "value", province) or None,
        "avatar_url": None,
        "is_active": True,
        "lawyer_profile": lawyer_profile,
        "created_at": datetime.now(timezone.utc),
        "updated_at": datetime.now(timezone.utc),
        # Made by an admin, not by its owner. Until the owner sets a password
        # and signs in once, nobody can find, book or hire them (2026-12-05
        # review, item 5); `auth_service.login` clears it.
        "activation_pending": True,
    }
    await user_repo.insert(doc)
    audit = {"role": role, "email": email.lower()}
    # Why the account was made, in the admin's words. Admin-only; the new
    # user never sees it.
    for key in ("source", "note", "reason"):
        if (d.get(key) or "").strip():
            audit[key] = d[key].strip()
    await _audit(actor, "user.created", user_id, audit)
    from app.services.auth_service import issue_reset_link
    delivered = await issue_reset_link(email.lower())
    out = _safe_user(doc)
    out["setup_link_sent"] = delivered is not False   # None = a recent link still valid
    return out


async def _role_change_blockers(user: dict) -> list[str]:
    """What this account still has open IN ITS CURRENT ROLE.

    A role change leaves every such record pointing at someone who no longer
    holds the role it needs: a lawyer turned client cannot raise a fee, record
    an outcome or end the engagement, and the client on the other side is left
    waiting on nobody (2026-12-05 cross-actor review). Deleting an account has
    long refused while obligations are open; a role change must too.
    Empty list = clear to change.
    """
    from app.core.constants import (
        ENGAGEMENT_OPEN_STATUSES,
        AppointmentStatus,
        EngagementStatus,
        PaymentStatus,
    )
    from app.db.collections import (
        get_appointments_col,
        get_engagements_col,
        get_payments_col,
    )

    role = user.get("role")
    if role not in ("lawyer", "client"):
        return []
    uid = user["_id"]
    side = "lawyer_id" if role == "lawyer" else "client_id"
    money = "payee_id" if role == "lawyer" else "payer_id"
    now = datetime.now(timezone.utc)
    counts = [
        (await get_engagements_col().count_documents({
            side: uid, "status": {"$in": [*ENGAGEMENT_OPEN_STATUSES, EngagementStatus.ACCEPTED.value]}}),
         ("open or active engagement", "open or active engagements")),
        (await get_cases_col().count_documents({
            side: uid, "status": {"$nin": sorted(TERMINAL_CASE_STATUSES)}}),
         ("case that has not ended", "cases that have not ended")),
        (await get_payments_col().count_documents({
            money: uid, "status": {"$in": [PaymentStatus.CREATED.value, PaymentStatus.PENDING.value, PaymentStatus.FAILED.value]},
            "$or": [{"status": PaymentStatus.PENDING.value}, {"expires_at": {"$gt": now}}, {"expires_at": None}]}),
         ("unsettled payment", "unsettled payments")),
        (await get_appointments_col().count_documents({
            side: uid, "scheduled_at": {"$gte": now},
            "status": {"$in": [AppointmentStatus.PENDING.value, AppointmentStatus.CONFIRMED.value]}}),
         ("upcoming appointment", "upcoming appointments")),
    ]
    return [f"{n} {one if n == 1 else many}" for n, (one, many) in counts if n]


async def update_user(user_id: str, data: dict, actor: dict | None = None) -> dict:
    user = await user_repo.find_by_id(user_id)
    if not user:
        raise NotFoundError("User")
    # The promotion acknowledgement is input to this decision, never a field
    # written onto the user.
    data = dict(data)
    reason = (data.pop("reason", None) or "").strip()
    confirm_access = data.pop("confirm_access", None) is True
    updates = {k: v for k, v in data.items() if v is not None}
    # A closed account has been anonymised. Switching it back on would revive
    # an empty shell and break the promise that deleting means deleted.
    if user.get("is_closed"):
        raise AppValidationError("This account was deleted and cannot be changed or reactivated.")

    # An admin removing their OWN access is almost always a misclick, and it is
    # unrecoverable from inside the app: register() refuses the admin role, so
    # nobody can grant it back.
    losing_admin = (updates.get("is_active") is False
                    or (updates.get("role") is not None and updates["role"] != "admin"))
    if losing_admin and _is_self(actor, user_id):
        raise AppValidationError(
            "You cannot remove your own admin access. Ask another admin to do it."
        )
    if losing_admin:
        await _assert_not_last_admin(user_id)

    new_role = updates.get("role")
    if new_role is not None and new_role != user.get("role"):
        # Nobody is left holding records for a role they no longer have.
        blockers = await _role_change_blockers(user)
        if blockers:
            raise ConflictError(
                f"This {user.get('role')}'s role cannot change while they still have "
                + ", ".join(blockers)
                + f". Those would be left with someone who is no longer a {user.get('role')}."
                  " Finish or cancel them first, then change the role.")
        # Making someone an admin asks what creating one asks: a written reason
        # and an explicit acknowledgement. Enforced here, so it cannot be
        # skipped by calling the API without the form.
        if new_role == "admin":
            if len(reason) < 10:
                raise AppValidationError(
                    "Say why this person needs admin access (at least 10 characters).")
            if not confirm_access:
                raise AppValidationError(
                    "Confirm that this person may see all users, cases and documents.")

    # Promoting an account to lawyer: it has no lawyer sub-document (a client's
    # is null), and every lawyer-profile write is `$set lawyer_profile.<x>`,
    # which Mongo refuses inside null. Give it the same one sign-up creates.
    if updates.get("role") == "lawyer" and not isinstance(user.get("lawyer_profile"), dict):
        from app.services.auth_service import new_lawyer_profile
        updates["lawyer_profile"] = new_lawyer_profile()

    # Deactivating an account, or changing its role, ENDS ITS SESSIONS
    # (2026-12-02), as every password-change path already does. A deactivated
    # user was refused only while `is_active` stayed false: their refresh
    # cookie (7-day life) and session rows survived, so reactivating the
    # account -- the usual end of an incident -- brought the old sessions,
    # an attacker's included, straight back. A role change ends them too, so
    # nobody keeps acting on a role they no longer hold.
    deactivating = updates.get("is_active") is False and user.get("is_active", True)
    role_changed = updates.get("role") is not None and updates["role"] != user.get("role")
    ends_sessions = bool(deactivating or role_changed)

    log_fields = {k: v for k, v in updates.items()}
    if updates.get("role") == "admin" and user.get("role") != "admin":
        log_fields["reason"] = reason
    if ends_sessions:
        updates[TOKENS_VALID_FROM] = password_change_cutoff()
    updates["updated_at"] = datetime.now(timezone.utc)
    cancelled: list[dict] = []
    if deactivating and user.get("role") in _GONE_NOTICE:
        # The switch-off and the cancellation of their upcoming appointments
        # commit together (2026-12-05 review, item 3): nobody is left holding
        # a meeting with someone who can no longer sign in.
        async def _write(session):
            await get_users_col().update_one({"_id": user_id}, {"$set": updates}, session=session)
        cancelled = await _off_platform(user, f"{user['role']}_deactivated", _write)
        # Their unpaid fees are withdrawn too (2026-12-09).
        if user.get("role") == "lawyer":
            try:
                from app.services import payment_service
                await payment_service.cancel_open_fees_for_lawyer(user_id, "lawyer_deactivated")
            except Exception:  # noqa: BLE001
                logger.exception("withdrawing fees of deactivated lawyer %s failed", user_id)
            # And their hire requests and engagements (2026-12-09): the client
            # was left stuck with a lawyer who could not sign in.
            try:
                from app.services import engagement_service
                await engagement_service.release_for_deactivated_lawyer(user_id)
            except Exception:  # noqa: BLE001
                logger.exception("releasing engagements of deactivated lawyer %s failed", user_id)
    else:
        await user_repo.update_one({"_id": user_id}, {"$set": updates})
    await _audit(actor, "user.updated", user_id, log_fields)
    if ends_sessions:
        from app.services import auth_sessions
        await auth_sessions.revoke_all_best_effort(
            user_id, reason="admin_deactivated" if deactivating else "admin_role_changed")

    await _announce_off_platform(user, cancelled, f"{user.get('role')}_deactivated")

    updated = await user_repo.find_by_id(user_id)
    # Deactivating a lawyer, or moving them off the lawyer role, does not go
    # through the closure path — so keep the vector store honest here too.
    # Everything in that collection is someone a client can be shown.
    if user.get("role") == "lawyer" or updated.get("role") == "lawyer":
        from app.ai.lawyer_embeddings import forget_lawyers, schedule_embed
        lp = updated.get("lawyer_profile") or {}
        was_matchable = (
            user.get("role") == "lawyer"
            and user.get("is_active", True)
            and (user.get("lawyer_profile") or {}).get("kyc_verified")
        )
        still_matchable = (
            updated.get("role") == "lawyer"
            and updated.get("is_active", True)
            and lp.get("kyc_verified")
        )
        if not still_matchable:
            forget_lawyers([user_id])
        elif not was_matchable:
            # The other half of the same rule, and it was missing. Deactivating
            # a lawyer dropped their vector; REACTIVATING them put nothing back,
            # so they returned verified, active and searchable in MongoDB while
            # permanently absent from semantic matching — until they happened to
            # edit their bio or an admin remembered the manual embed endpoint.
            # A membership rule that only ever removes is not a membership rule.
            schedule_embed(user_id)

    out = _safe_user(updated)
    out["cancelled_appointments"] = len(cancelled)
    return out


async def reset_user_password(user_id: str, actor: dict | None = None) -> bool:
    """Sign the user out everywhere and email them a reset link.

    The admin no longer chooses the new password (and so never knows it). The
    old password is replaced with a random secret straight away, which is what
    an admin reset is for: the account is locked to its owner, who sets a new
    password from the link. Returns whether the email was delivered.
    """
    user = await user_repo.find_by_id(user_id)
    if not user:
        raise NotFoundError("User")
    if user.get("is_closed"):
        raise AppValidationError("This account was deleted.")
    if _is_self(actor, user_id):
        # Locking yourself out from here is unrecoverable if the email does
        # not arrive. Admins change their own password under Account.
        raise AppValidationError("Change your own password under Account.")

    # The link FIRST. If it cannot be sent, nothing is changed: replacing the
    # password with no way to set a new one would lock the user out for good.
    # None = a link sent moments ago is still valid, which counts as sent.
    from app.services.auth_service import issue_reset_link
    delivered = await issue_reset_link(user["email"])
    if delivered is False:
        return False
    await user_repo.update_one(
        {"_id": user_id},
        {"$set": {
            "password_hash": await hash_password_async(secrets.token_urlsafe(32)),
            # The THIRD password-change path, and the one most likely to be
            # incident response: an admin resets a password precisely when an
            # account is suspected compromised. Without this the attacker's
            # refresh token outlived the reset by up to 7 days.
            # auth_service.reset_password and user_service.change_password
            # already do this; leaving one of the three out is the trap.
            TOKENS_VALID_FROM: password_change_cutoff(),
            "updated_at": datetime.now(timezone.utc),
        }},
    )
    await _audit(actor, "user.password_reset", user_id)
    from app.services import auth_sessions
    await auth_sessions.revoke_all_best_effort(user_id, reason="admin_password_reset")
    return True


async def delete_user(user_id: str, actor: dict | None = None) -> int:
    user = await user_repo.find_by_id(user_id)
    if not user:
        raise NotFoundError("User")
    if _is_self(actor, user_id):
        raise AppValidationError(
            "You cannot delete your own admin account. Ask another admin to do it."
        )
    await _assert_not_last_admin(user_id)

    # A repeat of a deletion that was interrupted after the closure: the
    # account is already gone, so only the appointment step is left to finish.
    if user.get("is_closed"):
        code = f"{user.get('role')}_account_closed"
        cancelled = await _off_platform(user, code)
        await _announce_off_platform(user, cancelled, code)
        return len(cancelled)

    # ONE deletion semantic. This used to flip `is_active` to False and nothing
    # else: no obligation check, so an admin could strand a client's lawyer
    # mid-engagement or a lawyer's clients; and no anonymisation, so a route
    # named DELETE reported success while every personal detail stayed in the
    # document. It now takes the same path as a user closing their own account
    # — refuse while engagements or payments are open, then erase.
    from app.services.user_service import _close_account_record

    await _close_account_record(user, reason="closed_by_admin")
    await _audit(actor, "user.deleted", user_id, {"role": user.get("role")})
    # Closing already refuses open engagements and payments; appointments are
    # not obligations it checks, so the ones still ahead end here and the
    # other person is told. Idempotent: a repeat finds nothing left to cancel.
    code = f"{user.get('role')}_account_closed"
    cancelled = await _off_platform(user, code)
    await _announce_off_platform(user, cancelled, code)
    return len(cancelled)


# ── Case management ───────────────────────────────────────────────────────────

# "Not moving" (2026-12-05): a live case (not a client's draft, not ended) with
# no update for 30 days. One definition, counted by the server: the dashboard
# said 9 from its first 100 cases while Case tracking said 10 for one page.
STALE_STATUSES = ("open", "in_progress", "pending_lawyer")
STALE_DAYS = 30


def _stale_clause(now: datetime | None = None) -> dict:
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=STALE_DAYS)
    return {"$or": [
        {"updated_at": {"$lt": cutoff}},
        {"updated_at": None, "created_at": {"$lt": cutoff}},
    ]}


async def list_admin_cases(page: int, page_size: int, status: str | None, search: str | None,
                           stale: bool = False, lawyer_id: str | None = None,
                           client_id: str | None = None) -> dict:
    query: dict = {}
    if lawyer_id:   # "View cases" from a lawyer's details (2026-12-09)
        query["lawyer_id"] = str(lawyer_id)[:64]
    if client_id:   # ... and from a client's
        query["client_id"] = str(client_id)[:64]
    if status and status != "all":
        query["status"] = status
    if stale:
        if status and status != "all" and status not in STALE_STATUSES:
            query["status"] = {"$in": []}          # an ended case or a draft is never "not moving"
        elif not (status and status != "all"):
            query["status"] = {"$in": list(STALE_STATUSES)}
        query.setdefault("$and", []).append(_stale_clause())
    if search:
        pattern = re.escape(search.strip()[:100])   # text, not a pattern
        query["$or"] = [
            {"case_number": {"$regex": pattern, "$options": "i"}},
            {"title": {"$regex": pattern, "$options": "i"}},
        ]
    result = await case_repo.paginate(query, page, page_size)

    # Batch-fetch all referenced users in one query (fixes N+1)
    user_ids = {c.get("client_id") for c in result.items if c.get("client_id")}
    user_ids |= {c.get("lawyer_id") for c in result.items if c.get("lawyer_id")}
    user_docs = await user_repo.find_many({"_id": {"$in": list(user_ids)}}) if user_ids else []
    user_map = {u["_id"]: u for u in user_docs}

    # An ALLOWLIST, not the case document: the admin oversees the platform
    # and does not read the client's story, facts, AI summary or documents.
    enriched = []
    for c in result.items:
        client = user_map.get(c.get("client_id") or "")
        lawyer = user_map.get(c.get("lawyer_id") or "")
        enriched.append({
            "_id": c["_id"],
            "case_number": c.get("case_number"),
            # A draft's title is the first sentence of the client's own story
            # (2026-12-09); the admin does not read that.
            "title": ("Draft case (not confirmed)" if c.get("status") == "draft" else c.get("title")),
            "case_type": c.get("case_type"),
            "status": c.get("status"),
            "province": c.get("province"),
            "client_id": c.get("client_id"),
            "client_name": (client or {}).get("full_name"),
            "lawyer_id": c.get("lawyer_id"),
            "lawyer_name": (lawyer or {}).get("full_name"),
            "created_at": c.get("created_at"),
            "updated_at": c.get("updated_at"),
            "closed_at": c.get("closed_at"),
        })
    return {
        "items": enriched,
        "total": result.total,
        "page": result.page,
        "page_size": result.page_size,
        "pages": result.pages,
    }


async def end_case(case_id: str, status: str, reason: str,
                   actor: dict | None = None) -> dict:
    """End a case as an administrator: `closed` or `dismissed`, with a reason.

    This replaces a control that could set ANY status in one click -- including
    moving a live matter back to `draft` -- with no rule, no confirmation and no
    word to the people whose case it is. A case's lifecycle belongs to its
    client and lawyer; the admin's only intervention is ending one that cannot
    end normally, and both parties are told why.
    """
    if status not in TERMINAL_CASE_STATUSES:
        raise AppValidationError("An admin can only close or dismiss a case.")
    reason = (reason or "").strip()
    if len(reason) < 10:
        raise AppValidationError("Give a reason of at least 10 characters; both parties will see it.")
    case = await case_repo.find_by_id(case_id)
    if not case:
        raise NotFoundError("Case")
    if case.get("status") in TERMINAL_CASE_STATUSES:
        raise ConflictError("This case has already ended.")

    from app.db.collections import get_engagements_col
    from app.db.mongodb import get_client
    from app.services import support_cancellations
    engagements = get_engagements_col()
    now = datetime.now(timezone.utc)

    class _Refused(Exception):
        pass

    # ONE operation (2026-12-05 review, item 4): the case ends, the requests
    # still waiting on it end, and its appointments that have not started are
    # cancelled -- all committed together or not at all.
    # Lawyers with a request still open on it are told too (2026-12-09):
    # their request just disappeared, and the old "New case request" notice
    # pointed at nothing.
    waiting_lawyers = {e.get("lawyer_id") for e in await engagements.find(
        {"case_id": case_id, "status": {"$in": ["requested", "terms_proposed"]}},
        {"lawyer_id": 1}).to_list(length=50)} - {None}

    async def _txn(session):
        # A hired lawyer's engagement has its own exits (complete / terminate),
        # with their consequences for the case. Ending the case under it would
        # leave an active engagement on an ended case.
        if await engagements.find_one({"case_id": case_id, "status": "accepted"},
                                      {"_id": 1}, session=session):
            raise _Refused("engaged")
        # Guarded on the status read above, so two admins cannot both end it
        # and an end cannot land on a case that changed meanwhile.
        res = await get_cases_col().update_one(
            {"_id": case_id, "status": case.get("status")},
            {"$set": {"status": status, "updated_at": now, "closed_at": now,
                      "ended_by_admin": {"status": status, "reason": reason, "at": now}}},
            session=session)
        if res.modified_count == 0:
            raise _Refused("changed")
        # Requests still waiting on the case end with it, so accepting old
        # terms cannot bring the case back.
        await engagements.update_many(
            {"case_id": case_id, "status": {"$in": ["requested", "terms_proposed"]}},
            {"$set": {"status": "cancelled", "cancelled_by": "support",
                      "updated_at": now, "responded_at": now}},
            session=session)
        # Agreements still waiting on the case end with it (2026-12-09).
        from app.services.agreement_service import cancel_pending_on_case
        await cancel_pending_on_case(
            session, case_id=case_id, actor_id=str((actor or {}).get("_id") or "support"),
            reason=f"The case was {status} by support.", source="case_ended", now=now)
        return await support_cancellations.cancel_upcoming(
            {"case_id": case_id}, code="case_ended_by_support",
            reason=f"The case was {status} by support", session=session, now=now)

    try:
        async with await get_client().start_session() as s:
            cancelled = await s.with_transaction(_txn)
    except _Refused as why:
        if str(why) == "engaged":
            raise ConflictError(
                "A lawyer is engaged on this case. The client or lawyer must complete "
                "or end that engagement first.")
        raise ConflictError("This case changed just now. Reload and try again.")
    await _audit(actor, "case.ended_by_admin", case_id,
                 {"from": case.get("status"), "to": status, "reason": reason})

    label = "closed" if status == "closed" else "dismissed"
    title = case.get("title") or case.get("case_number") or "your case"
    for party in {case.get("client_id"), case.get("lawyer_id")} - {None}:
        try:
            await create_notification(
                party, NotificationType.CASE_UPDATE, f"Case {label} by support",
                f'"{title}" was {label} by the platform support team. Reason: {reason}',
                payload={"case_id": case_id}, always=True,
            )
        except Exception:  # noqa: BLE001 -- the decision stands; logged
            logger.exception("case-ended notification to %s failed", party)
    for lawyer in waiting_lawyers - {case.get("lawyer_id")}:
        try:
            await create_notification(
                lawyer, NotificationType.ENGAGEMENT_CANCELLED, "Hire request closed",
                f'"{title}" was {label} by the platform support team, so the request '
                "to hire you on it has ended.",
                payload={"case_id": case_id}, always=True,
            )
        except Exception:  # noqa: BLE001
            logger.exception("case-ended notification to lawyer %s failed", lawyer)
    await support_cancellations.announce(
        cancelled, notify="both", title="Appointment cancelled",
        body=support_cancellations.CASE_ENDED_BODY.format(title=title, label=label),
        code="case_ended_by_support")

    return {"_id": case_id, "status": status, "cancelled_appointments": len(cancelled)}


# ── Lawyer monitoring ─────────────────────────────────────────────────────────

async def list_lawyers_monitoring() -> list[dict]:
    lawyers = await user_repo.find_many({"role": "lawyer"})
    if not lawyers:
        return []

    lawyer_ids = [lw["_id"] for lw in lawyers]
    cases_col = get_cases_col()

    # Batch aggregate active + completed counts — 2 queries instead of 2*N (fixes N+1)
    active_agg = await cases_col.aggregate([
        {"$match": {"lawyer_id": {"$in": lawyer_ids}, "status": {"$in": ["open", "in_progress"]}}},
        {"$group": {"_id": "$lawyer_id", "count": {"$sum": 1}}},
    ]).to_list(None)
    active_map = {r["_id"]: r["count"] for r in active_agg}

    completed_agg = await cases_col.aggregate([
        {"$match": {"lawyer_id": {"$in": lawyer_ids}, "status": "closed"}},
        {"$group": {"_id": "$lawyer_id", "count": {"$sum": 1}}},
    ]).to_list(None)
    completed_map = {r["_id"]: r["count"] for r in completed_agg}

    # "Waiting for review" is read from THE pending-KYC filter, the one the KYC
    # queue and the dashboard use, so this table cannot count differently
    # (2026-12-04: it showed "2 pending" while the queue was empty -- one was a
    # closed account, one had never given a bar number).
    waiting = {u["_id"] for u in await user_repo.find_many(_pending_kyc_filter())}

    result = []
    for lw in lawyers:
        lw = _safe_user(lw)
        lawyer_id = lw["_id"]
        lp = lw.get("lawyer_profile") or {}
        result.append({
            "_id": lawyer_id,
            "full_name": lw.get("full_name", ""),
            "email": lw.get("email", ""),
            "bar_number": lp.get("bar_number"),
            "specializations": lp.get("specializations") or [],
            "kyc_verified": bool(lp.get("kyc_verified")),
            "rating": lp.get("rating") or 0.0,
            "total_reviews": lp.get("total_reviews") or 0,
            # A stored null (e.g. a closed account) failed the whole list with a 500 (2026-12-13).
            "experience_years": lp.get("experience_years") or 0,
            "active_cases": active_map.get(lawyer_id, 0),
            "completed_cases": completed_map.get(lawyer_id, 0),
            "is_active": bool(lw.get("is_active")),
            "kyc_state": _kyc_state(lw, lawyer_id in waiting),
        })
    return result


def _kyc_state(lawyer: dict, waiting: bool) -> str:
    """Where this lawyer's verification stands, for the monitoring table.
    closed: the account is closed; verified; waiting: in the KYC queue;
    rejected; not_submitted: anything else (e.g. no bar number given yet)."""
    lp = lawyer.get("lawyer_profile") or {}
    if not lawyer.get("is_active", False):
        return "closed"
    if lp.get("kyc_verified"):
        return "verified"
    if waiting:
        return "waiting"
    if lp.get("kyc_status") == KycStatus.REJECTED.value:
        return "rejected"
    return "not_submitted"


async def purge_intake_retention(
    *,
    dry_run: bool = True,
    limit: int | None = None,
    actor: dict | None = None,
) -> dict:
    """Run the intake retention sweep as an administrator, and record who did.

    Here rather than in `intake_deletion` so that auditing stays where every
    other privileged action's auditing lives, and the retention service stays
    free of it: the sweep is meant to be callable by something other than an
    admin — a scheduled job has no acting user to record — and a service that
    demanded one would have to be given a fake.

    `intake_deletion.purge` owns every safety decision. This adds the audit
    line and nothing else: the dry-run default, the configuration flag and the
    per-record legal-hold re-read are all enforced there, and passing through
    this function cannot relax any of them.
    """
    from app.services.intake_deletion import purge

    result = await purge(limit, dry_run=dry_run)
    totals = result.get("totals") or {}
    await _audit(
        actor, "retention.intakes_purge", None,
        {
            "dry_run": dry_run,
            "enabled": result.get("enabled"),
            "eligible": totals.get("eligible"),
            "deleted": totals.get("deleted"),
            "held_skipped": totals.get("held_skipped"),
            "failed": totals.get("failed"),
        },
    )
    return result


async def appointments_per_day(year: int, month: int) -> dict[str, int]:
    """How many appointments fall on each day of one month, for the dashboard
    calendar. Counts only: no names, notes or links leave this function."""
    start = datetime(year, month, 1, tzinfo=timezone.utc)
    end = datetime(year + (month == 12), month % 12 + 1, 1, tzinfo=timezone.utc)
    pipeline = [
        {"$match": {"scheduled_at": {"$gte": start, "$lt": end}}},
        {"$group": {"_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$scheduled_at"}}, "n": {"$sum": 1}}},
    ]
    rows = await get_appointments_col().aggregate(pipeline).to_list(length=40)
    return {r["_id"]: r["n"] for r in rows}
