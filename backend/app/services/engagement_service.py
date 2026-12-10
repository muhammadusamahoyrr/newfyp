import logging
import secrets
from datetime import datetime, timezone

from pymongo.errors import DuplicateKeyError

from app.core.constants import (
    ENGAGEMENT_OPEN_STATUSES,
    TERMINAL_CASE_STATUSES,
    AgreementStatus,
    CaseStatus,
    EngagementStatus,
    NotificationType,
)
from app.core.exceptions import (
    AppValidationError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
)
from app.repositories.case_repo import CaseRepository
from app.repositories.engagement_repo import EngagementRepository
from app.repositories.user_repo import UserRepository, lawyer_profile_complete

logger = logging.getLogger(__name__)

engagement_repo = EngagementRepository()
case_repo = CaseRepository()
user_repo = UserRepository()

# The machine-readable cause written onto a letter cancelled because its
# engagement ended. One cancellation model across the module -- plan
# §3.G1.10 -- kept apart from `cancellation_reason`, which holds human prose.
CANCELLATION_SOURCE_ENGAGEMENT_TERMINATED = "engagement_terminated"

_FEE_TYPE_LABELS = {
    "fixed": "fixed fee",
    "hourly": "per hour",
    "per_hearing": "per hearing",
}


async def _public_engagement(engagement_id: str) -> dict:
    """Re-read and rename `_id` → `id`, which every endpoint returns.

    Six transitions now end this way; each one re-reading and renaming by hand
    is six chances for one of them to return the pre-transition document.
    """
    eng = await engagement_repo.find_by_id(engagement_id)
    if not eng:
        raise NotFoundError("Engagement request")
    eng = dict(eng)
    eng["id"] = eng.pop("_id")
    eng.pop("review_request_guard", None)       # review_request_service machinery
    return eng


async def _get_verified_lawyer(lawyer_id: str) -> dict:
    lawyer = await user_repo.find_by_id(lawyer_id)
    if not lawyer or lawyer.get("role") != "lawyer":
        raise NotFoundError("Lawyer")
    if not lawyer.get("is_active", True):
        raise AppValidationError("This lawyer is no longer active")
    if lawyer.get("activation_pending"):
        # Made by an admin; the lawyer has not set a password and signed in.
        raise AppValidationError("This lawyer has not activated their account yet")
    lp = lawyer.get("lawyer_profile") or {}
    if not lp.get("kyc_verified"):
        raise AppValidationError("This lawyer's account is not approved yet")
    # Approved at sign-up (LAWYER_AUTO_APPROVE) is not the same as listed: an
    # id from anywhere but the directory must not reach a lawyer who has not
    # finished onboarding. Admin-approved accounts were reviewed already.
    if lp.get("kyc_auto_approved") and not lawyer_profile_complete(lawyer):
        raise AppValidationError("This lawyer has not finished their profile yet")
    return lawyer


async def _notify(user_id: str, ntype: NotificationType, title: str, body: str, payload: dict) -> None:
    try:
        from app.services import notification_service
        await notification_service.create_notification(user_id, ntype, title, body, payload=payload)
    except Exception:
        # Must not block the engagement flow, but must be findable.
        logger.exception("engagement notification %s to %s failed", ntype.value, user_id)


def _fee_str(fee_amount, fee_type) -> str:
    if not fee_amount:
        return ""
    label = _FEE_TYPE_LABELS.get(fee_type or "", "")
    return f" Fee: PKR {fee_amount:,.0f}" + (f" ({label})." if label else ".")


async def request_engagement(client_id: str, data: dict) -> dict:
    """Client asks a lawyer to take their case. Consent-first: nothing is
    assigned until the lawyer accepts.

    A NEW hire follows a completed consultation with the same lawyer
    (AGREEMENTS_PRODUCT_PLAN.md §17 R5-1), so `appointment_id` is required and
    checked FIRST: client owns it, it is with this lawyer, it is completed.
    The appointment is the entry path only -- the engagement written below is
    still the Hire record, and nothing here claims the case.
    """
    from app.services import appointment_service
    appointment = await appointment_service.completed_consultation_for_hire(
        data.get("appointment_id"), client_id, data["lawyer_id"])

    case = await case_repo.find_by_id(data["case_id"])
    if not case:
        raise NotFoundError("Case")
    if case.get("client_id") != client_id:
        raise ForbiddenError("Case does not belong to you")
    if case.get("lawyer_id"):
        raise ConflictError("This case already has a lawyer assigned")
    if case.get("status") in (CaseStatus.CLOSED.value, CaseStatus.DISMISSED.value):
        raise AppValidationError("Cannot request a lawyer for a closed case")
    # A draft is the client's own unconfirmed work. Sending it to a lawyer
    # would put a real person's time against a case that does not exist yet.
    from app.services.case_service import assert_not_draft
    assert_not_draft(case, "be sent to a lawyer")

    # A consultation booked FOR a case hires for that case (§17 NR-40). One
    # booked without a case may lead to any case of the client's, which the
    # ownership check above has already established.
    appt_case_id = appointment.get("case_id")
    if appt_case_id and appt_case_id != case["_id"]:
        raise AppValidationError(
            "That consultation was booked for a different case. Ask the lawyer "
            "to take the case you consulted them about.")

    pending = await engagement_repo.find_pending_for_case(case["_id"])
    if pending:
        raise ConflictError(
            "You already have a pending request for this case. "
            "Cancel it before requesting another lawyer."
        )

    lawyer = await _get_verified_lawyer(data["lawyer_id"])
    # Hire requests are answered on the lawyer's Cases page (2026-12-08).
    from app.services import modules as _modules
    await _modules.assert_counterpart_on(lawyer, "cases")

    now = datetime.now(timezone.utc)
    doc = {
        "_id":            secrets.token_urlsafe(16),
        "case_id":        case["_id"],
        "client_id":      client_id,
        "lawyer_id":      lawyer["_id"],
        # The consultation this hire followed. A reference, never the Hire:
        # legacy engagements predate it and carry no such field.
        "appointment_id": appointment["_id"],
        "status":         EngagementStatus.REQUESTED.value,
        "message":        data.get("message"),
        "fee_amount":     None,
        "fee_type":       None,
        "scope_note":     None,
        "decline_reason": None,
        "created_at":     now,
        "updated_at":     now,
        "responded_at":   None,
    }
    try:
        await engagement_repo.insert(doc)
    except DuplicateKeyError as exc:
        # WHICH guard rejected this, read from `keyPattern` -- a structural
        # field -- rather than from the driver's message, which carries the
        # duplicated values themselves. Same approach as
        # `appointment_service._duplicate_constraint`.
        pattern = tuple((getattr(exc, "details", None) or {}).get("keyPattern") or {})
        if pattern == ("appointment_id",):
            # `uniq_engagement_appointment` (§17 NR-42 / R5-13): this
            # consultation has already been used for a hire request. The
            # database is what decides it, so two simultaneous requests cannot
            # both win.
            raise ConflictError(
                "You have already asked a lawyer to take a case after this "
                "consultation. Book another consultation to make a new request."
            ) from exc
        # Lost the race: a concurrent request already opened a pending engagement.
        raise ConflictError(
            "You already have a pending request for this case. "
            "Cancel it before requesting another lawyer."
        ) from exc

    # Case enters "waiting for lawyer" state while the request is open
    await case_repo.update_one(
        # Never an ended case (2026-12-09): support may close it between the
        # check above and this write.
        {"_id": case["_id"], "lawyer_id": None,
         "status": {"$nin": sorted(TERMINAL_CASE_STATUSES)}},
        {"$set": {"status": CaseStatus.PENDING_LAWYER.value, "updated_at": now}},
    )

    client = await user_repo.find_by_id(client_id)
    await _notify(
        lawyer["_id"],
        NotificationType.ENGAGEMENT_REQUESTED,
        "New case request",
        f"{(client or {}).get('full_name', 'A client')} wants to engage you for "
        f"\"{case.get('title', 'a case')}\" ({case.get('case_number', '')}).",
        {"engagement_id": doc["_id"], "case_id": case["_id"]},
    )
    # Return with the same `id` key the other endpoints use (list/accept/etc.
    # all rename `_id` → `id`); keeps the response contract consistent.
    doc = dict(doc)
    doc["id"] = doc.pop("_id")
    return doc


async def list_engagements(user_id: str, role: str, status: str | None = None,
                           case_id: str | None = None) -> list[dict]:
    # One case (2026-11-23, review item 5): the client's case page used to
    # download every record and filter in the browser, so a cap (200 fees,
    # 50 agreements) could drop a case's own records. Filtered here, inside
    # the caller's own scope: it can only narrow what they already see.
    if role == "client":
        items = await engagement_repo.find_for_client(user_id, status, case_id)
    elif role == "lawyer":
        items = await engagement_repo.find_for_lawyer(user_id, status, case_id)
    else:
        raise ForbiddenError("Only clients and lawyers have engagements")

    # Batch-fetch counterpart users and cases
    user_ids = list({e["client_id"] for e in items} | {e["lawyer_id"] for e in items})
    case_ids = list({e["case_id"] for e in items})
    users = await user_repo.find_many({"_id": {"$in": user_ids}}) if user_ids else []
    cases = await case_repo.find_many({"_id": {"$in": case_ids}}) if case_ids else []
    user_map = {u["_id"]: u for u in users}
    case_map = {c["_id"]: c for c in cases}
    # The consultation each request followed, by its STORED id only.
    from app.services.case_consultations import consultations_for
    consultations = await consultations_for(items)

    enriched = []
    for e in items:
        e = dict(e)
        e["id"] = e.pop("_id")
        e["consultation"] = consultations.get(str(e["id"]))
        e["consultation_unavailable"] = e["consultation"] is None
        e.pop("review_request_guard", None)     # review_request_service machinery
        e["client_name"] = user_map.get(e["client_id"], {}).get("full_name", "")
        e["lawyer_name"] = user_map.get(e["lawyer_id"], {}).get("full_name", "")
        case = case_map.get(e["case_id"], {})
        e["case_title"] = case.get("title", "")
        e["case_number"] = case.get("case_number", "")
        e["case_type"] = case.get("case_type", "")
        # Only while the request is live or the work is theirs (2026-12-09): a
        # lawyer who declined, or whose request was withdrawn, kept receiving
        # the client's story.
        e["case_description"] = ((case.get("description") or "")[:400]
                                 if e.get("status") in ("requested", "terms_proposed", "accepted", "completed")
                                 else "")
        enriched.append(e)
    return enriched


async def propose_terms(engagement_id: str, lawyer_id: str, terms: dict) -> dict:
    """Lawyer answers a request with a price. Claims NOTHING.

    This is the half of the old `accept_engagement` that belongs to the lawyer.
    The other half — claiming the case, moving it to in_progress, generating the
    letter — moved to `accept_terms`, where the client is the one acting.

    That split is the entire point of the redesign. Before it, a lawyer set a
    fee and took the case in one call: the client discovered the price from
    inside a relationship they had not agreed to and could not leave. The case
    stays `pending_lawyer` here and can still go to someone else.
    """
    eng = await engagement_repo.find_by_id(engagement_id)
    if not eng:
        raise NotFoundError("Engagement request")
    if eng["lawyer_id"] != lawyer_id:
        raise ForbiddenError("This request was not sent to you")
    if eng["status"] != EngagementStatus.REQUESTED.value:
        raise AppValidationError(
            f"Cannot propose terms for a request in '{eng['status']}' status"
        )

    fee_amount = terms.get("fee_amount")
    fee_type = terms.get("fee_type")
    # A proposal with no price is the old problem wearing the new flow's
    # clothes: the client would be asked to consent to terms that do not say
    # what they cost, and the letter would read "as mutually agreed" for a fee
    # nobody ever named.
    if fee_amount is None:
        raise AppValidationError(
            "State the fee you are proposing — the client has to see a price "
            "before they can agree to it."
        )
    if not fee_type:
        raise AppValidationError(
            "Say what the fee is for: a fixed fee, an hourly rate, or per hearing."
        )

    case = await case_repo.find_by_id(eng["case_id"])
    if not case:
        raise NotFoundError("Case")
    if case.get("lawyer_id"):
        # The case was taken while this request sat unanswered. Cancelled by
        # the system, and recorded as such so the client is not told they did it.
        await engagement_repo.claim_transition(
            engagement_id, EngagementStatus.REQUESTED.value,
            EngagementStatus.CANCELLED.value, {"cancelled_by": "system"})
        raise ConflictError("This case is no longer available — it was assigned to someone else")

    await _transition_or_conflict(
        engagement_id,
        EngagementStatus.REQUESTED.value,
        EngagementStatus.TERMS_PROPOSED.value,
        {
            "fee_amount":       fee_amount,
            "fee_type":         fee_type,
            "scope_note":       terms.get("scope_note"),
            "terms_proposed_at": datetime.now(timezone.utc),
        },
    )

    lawyer = await user_repo.find_by_id(lawyer_id)
    await _notify(
        eng["client_id"],
        NotificationType.ENGAGEMENT_TERMS_PROPOSED,
        "A lawyer sent you terms",
        f"{(lawyer or {}).get('full_name', 'The lawyer')} proposed terms for "
        f"\"{case.get('title', 'your case')}\"."
        + _fee_str(fee_amount, fee_type)
        + " Review and accept them to engage this lawyer — nothing is agreed until you do.",
        {"engagement_id": engagement_id, "case_id": eng["case_id"]},
    )

    return await _public_engagement(engagement_id)


async def accept_terms(engagement_id: str, client_id: str) -> dict:
    """Client agrees to the proposed terms. THIS is what claims the case.

    Everything that used to happen the moment a lawyer accepted happens here
    instead, on the client's action: the atomic claim, the move to in_progress
    and the timeline entry. No engagement letter is generated (§17 R5-3).
    """
    eng = await engagement_repo.find_by_id(engagement_id)
    if not eng:
        raise NotFoundError("Engagement request")
    if eng["client_id"] != client_id:
        raise ForbiddenError("This engagement is not yours")
    # An already-accepted engagement REPLAYS rather than failing. This is a
    # button a client double-clicks, and the second press must not be able to
    # damage what the first one achieved.
    if eng["status"] == EngagementStatus.ACCEPTED.value:
        # ...and finishes what the first press may not have. Acceptance is two
        # writes (engagement, then case); a crash between them left an
        # accepted engagement on an unassigned case, and this replay used to
        # return without looking, so the case was never repaired.
        await _ensure_case_claimed(eng)
        return await _public_engagement(engagement_id)
    if eng["status"] != EngagementStatus.TERMS_PROPOSED.value:
        raise AppValidationError(
            f"There are no proposed terms to accept — this engagement is "
            f"'{eng['status']}'"
        )

    now = datetime.now(timezone.utc)
    lawyer_id = eng["lawyer_id"]

    # KYC, AGAIN (AGREEMENTS_PRODUCT_PLAN.md §17 R5-2). `request_engagement`
    # verified the lawyer when the client asked; terms and acceptance can come
    # much later, and the lawyer must still be an active, verified lawyer at the
    # moment they take the case. The same rule as the request, not a second one.
    #
    # HERE, BEFORE EITHER CLAIM, and nowhere later. A refusal at this point has
    # written nothing, so there is nothing to undo. Between the two claims below
    # it would leave an engagement `accepted` with no case behind it, which is
    # the partial acceptance the ordering exists to prevent.
    await _get_verified_lawyer(lawyer_id)

    # TWO atomic steps, in this order, and the order is the whole correctness
    # argument.
    #
    # FIRST the engagement's own status, because that is what the client is
    # asking about and what both concurrent callers will read back. Claiming the
    # case first is not enough: the loser re-reads an engagement the winner has
    # not finished writing and answers "terms_proposed" for an engagement that
    # is already accepted — a double-clicked Accept button whose second response
    # tells the client to accept again.
    won = await engagement_repo.claim_transition(
        engagement_id,
        EngagementStatus.TERMS_PROPOSED.value,
        EngagementStatus.ACCEPTED.value,
        {"accepted_at": now},
    )
    if not won:
        # Someone else is doing this. Whatever they end up with is the answer.
        current = await engagement_repo.find_by_id(engagement_id) or eng
        if current.get("status") == EngagementStatus.ACCEPTED.value:
            return await _public_engagement(engagement_id)
        raise AppValidationError(
            f"There are no proposed terms to accept — this engagement is "
            f"'{current.get('status')}'"
        )

    # THEN the case. Still the only thing standing between two lawyers and one
    # case; it moved from the lawyer's call to this one, it did not disappear.
    claimed = await case_repo.update_one(
        {"_id": eng["case_id"], "lawyer_id": None,
         # An ended case (closed/dismissed by support) is never revived.
         "status": {"$nin": sorted(TERMINAL_CASE_STATUSES)}},
        {"$set": {
            "lawyer_id": lawyer_id,
            "status": CaseStatus.IN_PROGRESS.value,
            "updated_at": now,
        }},
    )
    if claimed:
        from app.services.case_service import adopt_unassigned_messages
        await adopt_unassigned_messages(eng["case_id"], lawyer_id)
    if not claimed:
        # Not necessarily a conflict: a retry that already holds this case gets
        # here too. Only a case held by SOMEONE ELSE means the client lost it.
        case_now = await case_repo.find_by_id(eng["case_id"])
        if not (case_now and case_now.get("lawyer_id") == lawyer_id):
            await engagement_repo.claim_transition(
                engagement_id, EngagementStatus.ACCEPTED.value,
                EngagementStatus.CANCELLED.value, {"cancelled_by": "system"})
            raise ConflictError(
                "This case is no longer available — it was assigned or removed")

    lawyer = await user_repo.find_by_id(lawyer_id)
    lawyer_name = (lawyer or {}).get("full_name", "Your lawyer")
    case = await case_repo.find_by_id(eng["case_id"])
    client = await user_repo.find_by_id(client_id)

    fee_amount = eng.get("fee_amount")
    fee_type = eng.get("fee_type")
    scope_note = eng.get("scope_note")

    # NO ENGAGEMENT LETTER (AGREEMENTS_PRODUCT_PLAN.md §17 R5-3, R3-1).
    #
    # Acceptance used to generate one here and roll both claims back when it
    # could not. The engagement is now the Hire record in its own right: the
    # client's acceptance of the proposed terms is what is recorded, billing is
    # governed by the validated engagement (payment_service), and reviews by the
    # retained engagement itself. So there is no agreement written, no
    # `agreement_id` stored, and no letter failure that can undo an acceptance.
    # Letters created before this remain as legacy records.

    # Taking on a case changes what this lawyer's profile MEANS.
    # `build_profile_text` folds in their five most recent cases — the
    # EF_in_Legal_CQA idea that an expert is described by their past work, not
    # only their bio — but nothing ever re-ran it when that work changed. The
    # design note lists "lawyer closes a case" as the trigger; there is no
    # close-case action in this system, and `embed_lawyer` reads cases by
    # `lawyer_id` with no status filter, so ASSIGNMENT is the moment the text
    # actually changes. Until now case history reached the vector only by the
    # accident of an unrelated bio edit.
    #
    # Scheduled, not awaited: the claim above is already committed, and an
    # engagement must not wait on (or be failed by) a model load.
    from app.ai.lawyer_embeddings import schedule_embed
    schedule_embed(lawyer_id)

    # Record the engagement on the case timeline
    await case_repo.add_milestone(eng["case_id"], {
        "title": f"Lawyer engaged — {lawyer_name}",
        "description": (scope_note or "Engagement accepted by the client.")
        + _fee_str(fee_amount, fee_type),
        "date": now,
        "completed": True,
        "completed_at": now,
    })

    await _notify(
        lawyer_id,
        NotificationType.ENGAGEMENT_ACCEPTED,
        "Your terms were accepted",
        f"{(client or {}).get('full_name', 'The client')} accepted your terms for "
        f"\"{(case or {}).get('title', 'the case')}\"."
        + _fee_str(fee_amount, fee_type),
        {"engagement_id": engagement_id, "case_id": eng["case_id"]},
    )

    return await _public_engagement(engagement_id)


async def decline_terms(engagement_id: str, client_id: str, reason: str | None) -> dict:
    """Client refuses the proposed terms. The case goes back on the market."""
    eng = await engagement_repo.find_by_id(engagement_id)
    if not eng:
        raise NotFoundError("Engagement request")
    if eng["client_id"] != client_id:
        raise ForbiddenError("This engagement is not yours")
    if eng["status"] != EngagementStatus.TERMS_PROPOSED.value:
        raise AppValidationError(
            f"There are no proposed terms to decline — this engagement is "
            f"'{eng['status']}'"
        )

    await _transition_or_conflict(
        engagement_id, EngagementStatus.TERMS_PROPOSED.value,
        EngagementStatus.DECLINED.value,
        {"decline_reason": reason, "declined_by": "client"},
    )
    await _reopen_case(eng["case_id"])

    client = await user_repo.find_by_id(client_id)
    case = await case_repo.find_by_id(eng["case_id"])
    await _notify(
        eng["lawyer_id"],
        NotificationType.ENGAGEMENT_DECLINED,
        "Your terms were declined",
        f"{(client or {}).get('full_name', 'The client')} declined your terms for "
        f"\"{(case or {}).get('title', 'a case')}\"."
        + (f" Reason: {reason}" if reason else ""),
        {"engagement_id": engagement_id, "case_id": eng["case_id"]},
    )

    return await _public_engagement(engagement_id)

async def decline_engagement(engagement_id: str, lawyer_id: str, reason: str | None) -> dict:
    eng = await engagement_repo.find_by_id(engagement_id)
    if not eng:
        raise NotFoundError("Engagement request")
    if eng["lawyer_id"] != lawyer_id:
        raise ForbiddenError("This request was not sent to you")
    # Also allowed after proposing: a lawyer who has sent terms and then finds a
    # conflict must be able to withdraw them. Without this the proposal would
    # sit there blocking the case until the client happened to decline it.
    if eng["status"] not in ENGAGEMENT_OPEN_STATUSES:
        raise AppValidationError(f"Cannot decline a request in '{eng['status']}' status")

    # Withdrawing terms already sent is not declining a request, and the
    # client was told it was. Same transition, said truthfully, and recorded
    # so the client's history can say it too.
    withdrawn = eng["status"] == EngagementStatus.TERMS_PROPOSED.value
    await _transition_or_conflict(
        engagement_id, eng["status"], EngagementStatus.DECLINED.value,
        {"decline_reason": reason, "declined_by": "lawyer", "terms_withdrawn": withdrawn},
    )
    await _reopen_case(eng["case_id"])

    lawyer = await user_repo.find_by_id(lawyer_id)
    case = await case_repo.find_by_id(eng["case_id"])
    who = (lawyer or {}).get('full_name', 'The lawyer')
    what = (case or {}).get('title', 'your case')
    await _notify(
        eng["client_id"],
        NotificationType.ENGAGEMENT_DECLINED,
        "Terms withdrawn" if withdrawn else "Engagement request declined",
        (f"{who} withdrew the terms they proposed for \"{what}\"."
         if withdrawn else f"{who} declined your request for \"{what}\".")
        + (f" Reason: {reason}" if reason else "")
        + " You can request another lawyer from the directory.",
        {"engagement_id": engagement_id, "case_id": eng["case_id"]},
    )

    eng = dict(await engagement_repo.find_by_id(engagement_id))
    eng["id"] = eng.pop("_id")
    return eng


async def cancel_engagement(engagement_id: str, client_id: str) -> dict:
    eng = await engagement_repo.find_by_id(engagement_id)
    if not eng:
        raise NotFoundError("Engagement request")
    if eng["client_id"] != client_id:
        raise ForbiddenError("This request is not yours")
    # Cancelling covers `terms_proposed` as well: a client who asked a lawyer and
    # then changed their mind should not have to formally decline terms they
    # never wanted in order to get their case back.
    if eng["status"] not in ENGAGEMENT_OPEN_STATUSES:
        raise AppValidationError(f"Cannot cancel a request in '{eng['status']}' status")

    await _transition_or_conflict(
        engagement_id, eng["status"], EngagementStatus.CANCELLED.value,
        {"cancelled_by": "client"})
    await _reopen_case(eng["case_id"])

    client = await user_repo.find_by_id(client_id)
    case = await case_repo.find_by_id(eng["case_id"])
    await _notify(
        eng["lawyer_id"],
        NotificationType.ENGAGEMENT_CANCELLED,
        "Case request withdrawn",
        f"{(client or {}).get('full_name', 'The client')} withdrew the request for "
        f"\"{(case or {}).get('title', 'a case')}\".",
        {"engagement_id": engagement_id, "case_id": eng["case_id"]},
    )

    eng = dict(await engagement_repo.find_by_id(engagement_id))
    eng["id"] = eng.pop("_id")
    return eng


async def _reopen_case(case_id: str) -> None:
    """Return a still-unassigned case from pending_lawyer back to open.

    Not while ANOTHER request on it is still open (2026-12-09): a client who
    withdrew one request and sent the next at once had the new one's
    "waiting for a lawyer" overwritten by the old one's late reopen."""
    from app.db.collections import get_engagements_col
    if await get_engagements_col().find_one(
            {"case_id": case_id, "status": {"$in": list(ENGAGEMENT_OPEN_STATUSES)}}, {"_id": 1}):
        return
    await case_repo.update_one(
        {"_id": case_id, "lawyer_id": None, "status": CaseStatus.PENDING_LAWYER.value},
        {"$set": {"status": CaseStatus.OPEN.value, "updated_at": datetime.now(timezone.utc)}},
    )


async def _ensure_case_claimed(eng: dict) -> None:
    """Give an ACCEPTED engagement's case to its lawyer if it is still free.

    Idempotent: matches only an unassigned case, so a case already held (by
    this lawyer, or legitimately by someone else) is left alone.
    """
    now = datetime.now(timezone.utc)
    claimed = await case_repo.update_one(
        {"_id": eng["case_id"], "lawyer_id": None,
         # An ended case (closed/dismissed by support) is never revived.
         "status": {"$nin": sorted(TERMINAL_CASE_STATUSES)}},
        {"$set": {"lawyer_id": eng["lawyer_id"],
                  "status": CaseStatus.IN_PROGRESS.value, "updated_at": now}},
    )
    from app.services.case_service import adopt_unassigned_messages
    if claimed:
        await adopt_unassigned_messages(eng["case_id"], eng["lawyer_id"])
        logger.warning("engagement %s: repaired case %s left unassigned by an "
                       "interrupted acceptance", eng["_id"], eng["case_id"])
    else:
        # Already this lawyer's: finish an adoption an interrupted acceptance
        # left undone (2026-12-09). Idempotent -- only unowned rows move.
        held = await case_repo.find_by_id(eng["case_id"])
        if held and held.get("lawyer_id") == eng["lawyer_id"]:
            await adopt_unassigned_messages(eng["case_id"], eng["lawyer_id"])


async def _close_case_for_completion(eng: dict, now: datetime) -> None:
    """Close a COMPLETED engagement's case, with its lawyer kept on it.

    Idempotent: an already-closed case is not touched, so `closed_at` (the
    retention clock) is stamped once. A case this engagement's lawyer is not on
    is logged, never forced closed.
    """
    closed = await case_repo.update_one(
        {"_id": eng["case_id"], "lawyer_id": eng["lawyer_id"],
         # Neither closed nor dismissed: an ended case keeps how and when it
         # ended (a support dismissal must not turn into "closed").
         "status": {"$nin": sorted(TERMINAL_CASE_STATUSES)}},
        {"$set": {"status": CaseStatus.CLOSED.value,
                  "updated_at": now, "closed_at": now}},
    )
    # A finished engagement leaves no meeting waiting to be chosen (2026-12-09).
    from app.db.collections import get_meeting_proposals_col
    await get_meeting_proposals_col().update_many(
        {"case_id": eng["case_id"], "lawyer_id": eng["lawyer_id"], "status": "open"},
        {"$set": {"status": "cancelled", "updated_at": now}},
    )
    if not closed:
        case = await case_repo.find_by_id(eng["case_id"])
        if case and case.get("status") not in TERMINAL_CASE_STATUSES:
            logger.error("engagement %s completed but case %s could not be "
                         "closed (lawyer on case: %s)", eng["_id"],
                         eng["case_id"], case.get("lawyer_id"))


async def _transition_or_conflict(
    engagement_id: str, from_status: str, to_status: str, extra: dict | None = None,
) -> None:
    """Move the engagement only if it is still in the status the caller read.

    Every exit from an open or accepted engagement goes through this, so two
    parties acting at once cannot both win: the client's Accept and the
    lawyer's withdrawal, or a cancel racing a proposal. The loser is told the
    request changed instead of silently overwriting the winner's state.
    """
    won = await engagement_repo.claim_transition(
        engagement_id, from_status, to_status, extra)
    if not won:
        current = await engagement_repo.find_by_id(engagement_id) or {}
        raise ConflictError(
            "This request has just changed (it is now "
            f"'{current.get('status', 'unknown')}'). Refresh to see where it stands.")


def _quoted(text: str) -> str:
    """A case title wrapped in double quotes, for notification bodies."""
    return chr(34) + str(text) + chr(34)


# ─── Exits from `accepted` ───────────────────────────────────────────────────
#
# `accepted` used to be absorbing. Neither party could leave: the client got
# 422 on cancel, the lawyer got 422 on decline, and the only way out was an
# administrator closing the case. A relationship a client cannot end is not a
# relationship they consented to, whatever the letter says.
#
# Two exits, and the difference between them is what happens to the case.
# COMPLETION means the work is finished, so the lawyer keeps the case and it
# closes with them on it. TERMINATION means the relationship ended before the
# work did, so the case is released and the client can engage someone else.


def _party_of(eng: dict, user_id: str) -> str:
    if eng.get("client_id") == user_id:
        return "client"
    if eng.get("lawyer_id") == user_id:
        return "lawyer"
    raise ForbiddenError("This engagement is not yours")


def _other_party_id(eng: dict, party: str) -> str:
    return eng["lawyer_id"] if party == "client" else eng["client_id"]


async def _party_names(eng: dict) -> tuple[str, str]:
    client = await user_repo.find_by_id(eng["client_id"])
    lawyer = await user_repo.find_by_id(eng["lawyer_id"])
    return (
        (client or {}).get("full_name", "The client"),
        (lawyer or {}).get("full_name", "The lawyer"),
    )


async def complete_engagement(
    engagement_id: str,
    user_id: str,
    note: str | None = None,
    one_sided: bool = False,
) -> dict:
    """Mark the work finished. Either party may start it; the other confirms.

    The default is a handshake, because "this matter is concluded" is a claim
    about shared reality, and one party asserting it alone is how a client finds
    their case closed under them. The first call records a proposal and leaves
    the engagement `accepted`; the other party's call completes it.

    `one_sided` is the escape hatch the handshake needs — a counterparty who has
    stopped responding must not be able to hold the engagement open forever — so
    it completes immediately, requires a note saying why, and is recorded as
    one-sided so the record never claims an agreement that did not happen.
    """
    eng = await engagement_repo.find_by_id(engagement_id)
    if not eng:
        raise NotFoundError("Engagement")
    party = _party_of(eng, user_id)
    if eng["status"] == EngagementStatus.COMPLETED.value:
        # Completion is two writes (engagement, then case). A crash between
        # them left a completed engagement on an open case, and the retry was
        # refused before it could close it. Close it now, then refuse as before.
        await _close_case_for_completion(eng, datetime.now(timezone.utc))
    if eng["status"] != EngagementStatus.ACCEPTED.value:
        raise AppValidationError(
            f"Only an active engagement can be completed — this one is "
            f"'{eng['status']}'"
        )

    now = datetime.now(timezone.utc)
    proposed_by = eng.get("completion_proposed_by")

    if not one_sided and proposed_by is None:
        # First mover: record the proposal, change nothing else.
        proposed = await engagement_repo.update_one(
            {"_id": engagement_id, "status": EngagementStatus.ACCEPTED.value,
             "completion_proposed_by": None},
            {"$set": {
                "completion_proposed_by": party,
                "completion_proposed_at": now,
                "completion_note":        note,
                "updated_at":             now,
            }},
        )
        if not proposed:
            raise ConflictError(
                "This engagement has just changed. Refresh to see where it stands.")
        client_name, lawyer_name = await _party_names(eng)
        case = await case_repo.find_by_id(eng["case_id"])
        await _notify(
            _other_party_id(eng, party),
            NotificationType.ENGAGEMENT_COMPLETION_PROPOSED,
            "Completion proposed",
            f"{lawyer_name if party == 'lawyer' else client_name} marked the work on "
            f"{_quoted((case or {}).get('title', 'the case'))} as finished."
            + (f" Note: {note}" if note else "")
            + " Confirm to close the engagement.",
            {"engagement_id": engagement_id, "case_id": eng["case_id"]},
        )
        return await _public_engagement(engagement_id)

    if not one_sided and proposed_by == party:
        raise AppValidationError(
            "You have already proposed completion — the other party needs to "
            "confirm it. Complete it one-sided if they are not responding."
        )

    if one_sided and not (note or "").strip():
        raise AppValidationError(
            "Say why you are ending this engagement without the other party's "
            "confirmation — the reason is part of the record."
        )

    mutual = proposed_by is not None and proposed_by != party
    completion = {
        "completed_at":    now,
        "completed_by":    party,
        "completion_kind": "mutual" if mutual else "one_sided",
        "completion_note": note or eng.get("completion_note"),
    }

    from app.services import review_request_lifecycle
    if not review_request_lifecycle.enabled():
        # DOCUMENT_REVIEW_REQUESTS off: the original path, unchanged -- no
        # transaction, so a standalone Mongo completes engagements as before.
        # Conditional on `accepted`: a termination that won the race leaves
        # the case released, and completing over it would close it unassigned.
        await _transition_or_conflict(
            engagement_id, EngagementStatus.ACCEPTED.value,
            EngagementStatus.COMPLETED.value, completion)
    else:
        await _complete_with_review_requests(engagement_id, now, completion)

    # The lawyer KEEPS the case. They did the work; the history is theirs, and
    # the case closes with them on it rather than being handed back unowned.
    #
    # `closed_at` starts the case-data retention clock. Stamped unconditionally
    # because this path cannot run on an already-closed case: it requires the
    # engagement to be ACCEPTED and sets it COMPLETED, so one engagement cannot
    # close a case twice, and a second engagement cannot reach ACCEPTED here —
    # both the request and accept paths require `lawyer_id: None`, and the line
    # above deliberately leaves the lawyer on the case.
    await _close_case_for_completion(eng, now)
    await _end_relationship_extras(eng, code="engagement_completed",
                                   body="The engagement was completed.", close_files=False)

    case = await case_repo.find_by_id(eng["case_id"])
    await case_repo.add_milestone(eng["case_id"], {
        "title": "Engagement completed",
        "description": (note or "The engagement was completed.")
        + ("" if mutual else " Recorded by one party without confirmation."),
        "date": now,
        "completed": True,
        "completed_at": now,
    })
    await _notify(
        _other_party_id(eng, party),
        NotificationType.ENGAGEMENT_COMPLETED,
        "Engagement completed",
        f"The engagement for {_quoted((case or {}).get('title', 'the case'))} is complete."
        + (f" Note: {note}" if note else ""),
        {"engagement_id": engagement_id, "case_id": eng["case_id"]},
    )
    return await _public_engagement(engagement_id)


async def _complete_with_review_requests(engagement_id: str, now, completion: dict) -> None:
    """DOCUMENT_REVIEW_REQUESTS on: ONE TRANSACTION. The status leaves
    `accepted` together with the engagement's document review requests (open
    ones cancelled, accepted ones retained); if either fails, neither happens.
    Conditional on `accepted`, so a concurrent completion or termination makes
    this one lose cleanly. Needs a replica set, which startup guarantees while
    the flag is on (`review_request_lifecycle.assert_ready`)."""

    async def _complete_txn(session):
        from app.db.collections import get_engagements_col
        from app.services import review_request_lifecycle
        from app.services.agreement_service import _TransitionConflict

        moved = await get_engagements_col().update_one(
            {"_id": engagement_id, "status": EngagementStatus.ACCEPTED.value},
            {"$set": {
                "status":       EngagementStatus.COMPLETED.value,
                "responded_at": now,
                "updated_at":   now,
                **completion,
            }},
            session=session,
        )
        if moved.modified_count == 0:
            raise _TransitionConflict(
                "This engagement is no longer active, so it cannot be completed. "
                "Reload it to see its current state.")
        await review_request_lifecycle.end_for_engagement(
            session, engagement_id=engagement_id, now=now)

    from app.services.agreement_service import _run_in_transaction, _TransitionConflict
    try:
        await _run_in_transaction(_complete_txn)
    except _TransitionConflict as conflict:
        raise AppValidationError(conflict.message) from conflict


async def release_for_deactivated_lawyer(lawyer_id: str) -> int:
    """End every open engagement of a lawyer support has switched off.

    Before (2026-12-09) only their appointments and fees were cancelled: a
    pending request kept the case `pending_lawyer` (the client could neither
    edit it nor ask anyone else), accepting its terms failed, and an accepted
    engagement left the case with a lawyer who could not sign in. Nothing told
    the client. Open requests are declined and accepted engagements ended, each
    through its normal path, so the case is released and the client notified.
    Best effort per engagement: one failure never blocks the rest."""
    reason = "The lawyer's account is no longer active on AttorneyAI."
    rows = await engagement_repo.col.find(
        {"lawyer_id": lawyer_id,
         "status": {"$in": [*ENGAGEMENT_OPEN_STATUSES, EngagementStatus.ACCEPTED.value]}},
        {"_id": 1, "status": 1}).to_list(length=500)
    done = 0
    for row in rows:
        try:
            if row["status"] == EngagementStatus.ACCEPTED.value:
                await terminate_engagement(row["_id"], lawyer_id, reason)
            else:
                await decline_engagement(row["_id"], lawyer_id, reason)
            done += 1
        except Exception:  # noqa: BLE001
            logger.exception("releasing engagement %s of deactivated lawyer %s failed",
                             row["_id"], lawyer_id)
    # Their pending agreements with no engagement behind them (2026-12-09):
    # one they had signed could still be signed into force.
    try:
        from app.services.agreement_service import cancel_pending_for_user
        await cancel_pending_for_user(lawyer_id, reason=reason, source="account_deactivated")
    except Exception:  # noqa: BLE001
        logger.exception("cancelling agreements of deactivated lawyer %s failed", lawyer_id)
    return done


async def _end_relationship_extras(eng: dict, *, code: str, body: str, close_files: bool) -> None:
    """What ending the work also ends (2026-12-09): the case's upcoming
    meetings with this lawyer, writing in their chats, and the documents the
    client sent them for review. Termination did this; completion did not, so
    a client who completed one-sided kept a booked meeting, an open chat and
    documents the lawyer could still approve."""
    from app.db.collections import get_appointments_col
    from app.services import support_cancellations
    now = datetime.now(timezone.utc)
    try:
        cancelled = await support_cancellations.cancel_upcoming(
            {"case_id": eng["case_id"], "lawyer_id": eng["lawyer_id"]}, code=code,
            reason=body, now=now)
        stamp = {"thread_closed": True}
        if not close_files:
            # Completed: the chat closes, but the lawyer who did the work
            # keeps reading the meeting's files and summary.
            stamp["thread_closed_reason"] = "completed"
        await get_appointments_col().update_many(
            {"case_id": eng["case_id"], "lawyer_id": eng["lawyer_id"],
             "thread_closed": {"$ne": True}}, {"$set": stamp})
        if cancelled:
            await support_cancellations.announce(
                cancelled, notify="both", title="Appointment cancelled",
                body="The appointment on {slot} was cancelled because the engagement ended.",
                code=code)
    except Exception:  # noqa: BLE001
        logger.exception("engagement %s: ending its meetings failed", eng.get("_id"))
    try:
        from app.services import document_transitions
        await document_transitions.end_reviews_for_engagement(
            client_id=eng["client_id"], lawyer_id=eng["lawyer_id"],
            case_id=eng.get("case_id"), engagement_id=eng["_id"])
    except Exception:  # noqa: BLE001
        logger.exception("engagement %s: ending its document reviews failed", eng.get("_id"))
    # And the agreements still waiting between them on the case (2026-12-09),
    # as termination does: they sat unsignable for 90 days.
    if not close_files:
        try:
            from app.services.agreement_service import cancel_pending_for_relationship
            await cancel_pending_for_relationship(
                None, case_id=eng.get("case_id"), client_id=eng["client_id"],
                lawyer_id=eng["lawyer_id"], actor_id="system",
                reason="The engagement was completed.", source="engagement_completed",
                now=now, engagement_id=eng["_id"])
        except Exception:  # noqa: BLE001
            logger.exception("engagement %s: cancelling its pending agreements failed", eng.get("_id"))


async def terminate_engagement(engagement_id: str, user_id: str, reason: str) -> dict:
    """End the relationship before the work is done. Either party, always allowed.

    No handshake and no confirmation. A client who wants out of a representation
    they are unhappy with cannot be made to wait for the other party to agree —
    that is the trap this redesign exists to remove — and the same is true of a
    lawyer who has to withdraw. The reason is required because it is the only
    record of why, and it is shown to the other party.

    The case is RELEASED: lawyer cleared, status back to open, so the client can
    engage someone else immediately. Fees for work already performed remain
    payable; see the billing gate in payment_service.
    """
    eng = await engagement_repo.find_by_id(engagement_id)
    if not eng:
        raise NotFoundError("Engagement")
    party = _party_of(eng, user_id)
    if eng["status"] != EngagementStatus.ACCEPTED.value:
        raise AppValidationError(
            f"Only an active engagement can be terminated — this one is "
            f"'{eng['status']}'"
        )
    if not (reason or "").strip():
        raise AppValidationError(
            "Give a reason for ending this engagement — it is recorded and "
            "shown to the other party."
        )

    reason = reason.strip()
    client_name, lawyer_name = await _party_names(eng)
    ender = lawyer_name if party == "lawyer" else client_name

    # ONE TRANSACTION. Before gate 3A this was four independent writes -- status,
    # case release, milestone, notify -- so a crash between them left an
    # engagement `terminated` with its case still assigned, and a client still
    # holding a lawyer who believed they had withdrawn. That is the Gate 2
    # defect's mirror, in the code Gate 2 did not touch.
    async def _txn(session):
        return await _terminate_in_transaction(
            session, engagement_id=engagement_id, expected=eng, party=party,
            reason=reason, ender=ender,
        )

    from app.services.agreement_service import (
        _run_in_transaction,
        _TransitionConflict,
    )
    try:
        await _run_in_transaction(_txn)
    except _TransitionConflict as conflict:
        raise AppValidationError(conflict.message) from conflict

    # Their cancelled meetings are announced to both (2026-12-09).
    try:
        cancelled = eng.get("_cancelled_appts") or []
        if cancelled:
            from app.services import support_cancellations
            await support_cancellations.announce(
                cancelled, notify="both", title="Appointment cancelled",
                body="The appointment on {slot} was cancelled because the engagement ended.",
                code="engagement_terminated")
    except Exception:
        logger.exception("engagement %s: announcing cancelled meetings failed", engagement_id)

    # Documents the client had sent this lawyer go back to the client
    # (2026-12-09): a removed lawyer kept reading, approving and returning them.
    try:
        from app.services import document_transitions
        await document_transitions.end_reviews_for_engagement(
            client_id=eng["client_id"], lawyer_id=eng["lawyer_id"],
            case_id=eng.get("case_id"), engagement_id=engagement_id)
    except Exception:
        logger.exception("engagement %s: ending its document reviews failed", engagement_id)

    # Post-commit only: prompt delivery. The relay in main.py is the guarantee.
    # Bounded (2026-12-09): this request's own events are first in line,
    # and it no longer delivers up to 50 rows of everyone else's backlog.
    try:
        from app.services import event_outbox
        await event_outbox.drain_once(limit=10)
    except Exception:
        pass

    return await _public_engagement(engagement_id)


async def _terminate_in_transaction(session, *, engagement_id: str, expected: dict,
                                    party: str, reason: str, ender: str) -> None:
    """Terminate, release, cancel the pending letter, notify -- atomically.

    TERMINATION IS A SAFETY EXIT AND MUST NOT BE BLOCKED BY THE AGREEMENT SIDE.
    This inverts the rule Gate 2 applies to declining, deliberately: declining
    is an action ABOUT a letter, so a broken letter link aborts it; terminating
    is an action about the ENGAGEMENT, and a client who wants out of a
    representation cannot be held there because a letter row is missing,
    superseded or corrupt. A broken link records an anomaly and the termination
    completes.
    """
    from app.db.collections import (
        get_agreements_col,
        get_cases_col,
        get_engagements_col,
    )
    from app.services import event_outbox

    now = datetime.now(timezone.utc)
    case_id = expected["case_id"]
    lawyer_id = expected["lawyer_id"]

    # 1. The engagement, conditional on the state the preflight saw. A second
    #    terminate, or a concurrent completion, matches nothing and loses.
    moved = await get_engagements_col().update_one(
        {"_id": engagement_id, "status": EngagementStatus.ACCEPTED.value},
        {"$set": {
            "status":             EngagementStatus.TERMINATED.value,
            "terminated_at":      now,
            "terminated_by":      party,
            "termination_reason": reason,
            "responded_at":       now,
            "updated_at":         now,
        }},
        session=session,
    )
    if moved.modified_count == 0:
        from app.services.agreement_service import _TransitionConflict
        raise _TransitionConflict(
            "This engagement is no longer active, so it cannot be terminated. "
            "Reload it to see its current state."
        )

    # 1b. Its document review requests, in THIS transaction: open ones are
    #     cancelled, accepted ones start their read-only retention. A failure
    #     here rolls the termination back (DOCUMENT_REVIEW_REQUEST_PLAN.md §7.3).
    from app.services import review_request_lifecycle
    await review_request_lifecycle.end_for_engagement(
        session, engagement_id=engagement_id, now=now)

    # 2. The case. Read the disposition under this session rather than inferring
    #    it from a zero match, which cannot tell "somebody else holds it" from
    #    "nobody does" -- the distinction Gate 2 learned to make.
    case = await get_cases_col().find_one({"_id": case_id}, session=session)
    if case is None:
        disposition = "missing"
    elif case.get("lawyer_id") == lawyer_id:
        disposition = "released"
    elif case.get("lawyer_id") is None:
        disposition = "already_unassigned"
    else:
        disposition = "reassigned"

    if disposition == "released":
        await get_cases_col().update_one(
            {"_id": case_id, "lawyer_id": lawyer_id},
            {"$set": {"lawyer_id": None,
                      "status": CaseStatus.OPEN.value,
                      "updated_at": now}},
            session=session,
        )
        # The departing lawyer's conversation and tasks stay with THEM: the
        # next lawyer engaged on this case must not read either.
        from app.services.case_service import seal_threads_for
        await seal_threads_for(case_id, lawyer_id, session=session)
        # Their open meeting proposals go with them (2026-12-09): the client
        # was still asked to choose a time with a lawyer no longer on the case.
        from app.db.collections import get_meeting_proposals_col
        await get_meeting_proposals_col().update_many(
            {"case_id": case_id, "lawyer_id": lawyer_id, "status": "open"},
            {"$set": {"status": "cancelled", "updated_at": now}},
            session=session,
        )
        # And their meetings on the case (2026-12-09): upcoming ones are
        # cancelled, and the chat of any that already happened closes -- a
        # fired lawyer kept a writable thread with the client through them.
        from app.db.collections import get_appointments_col
        from app.services import support_cancellations
        expected["_cancelled_appts"] = await support_cancellations.cancel_upcoming(
            {"case_id": case_id, "lawyer_id": lawyer_id}, code="engagement_terminated",
            reason=reason, session=session, now=now)
        await get_appointments_col().update_many(
            {"case_id": case_id, "lawyer_id": lawyer_id},
            {"$set": {"thread_closed": True}}, session=session)
        # The milestone belongs to the RELEASE. A case now run by another
        # lawyer must not gain an entry about an engagement that is not its own.
        await get_cases_col().update_one(
            {"_id": case_id},
            {"$push": {"milestones": {
                "title": f"Engagement ended by the {party}",
                "description": reason,
                "date": now,
                "completed": True,
                "completed_at": now,
            }}},
            session=session,
        )

    # 3. The pending letter. Cancelled only when the link is sound AND it is
    #    still pending -- an EXECUTED letter matches nothing and survives
    #    untouched, because a properly formed instrument is not unmade by the
    #    relationship later ending.
    anomaly = await _cancel_pending_letter(
        session, expected=expected, engagement_id=engagement_id,
        party=party, reason=reason, now=now,
    )
    # 3b. Every other pending agreement between them on this case (2026-12-09):
    #     a retainer sent on the case stayed signable after the hire ended.
    from app.services.agreement_service import cancel_pending_for_relationship
    await cancel_pending_for_relationship(
        session, case_id=expected.get("case_id"),
        client_id=expected["client_id"], lawyer_id=expected["lawyer_id"],
        actor_id=expected["client_id"] if party == "client" else expected["lawyer_id"],
        reason=reason, source=CANCELLATION_SOURCE_ENGAGEMENT_TERMINATED, now=now,
        engagement_id=engagement_id)
    if anomaly:
        # Discoverable rather than silent. The termination still stands.
        await get_engagements_col().update_one(
            {"_id": engagement_id},
            {"$set": {"letter_anomaly": anomaly, "letter_anomaly_at": now}},
            session=session,
        )
        logger.error(
            "engagement %s terminated with a broken letter link (%s); "
            "termination completed and the anomaly recorded",
            engagement_id, anomaly,
        )

    # 4. The notification, parked INSIDE this transaction. The direct `_notify`
    #    call that used to live here is REPLACED, not supplemented -- keeping
    #    both would double-send.
    recipient = _other_party_id(expected, party)
    title = _quoted((case or {}).get("title", "the case"))
    body = (
        f"{ender} ended the engagement for {title}. Reason: {reason}"
        + (" Your case is open again and you can engage another lawyer."
           if disposition == "released" and party == "lawyer" else "")
    )
    logical_id = f"engagement:{engagement_id}:terminated:{recipient}"
    await event_outbox.park_in_transaction(
        session, logical_id, "notifications",
        {
            "logical_event_id": logical_id,
            "recipient_id": recipient,
            "ntype": NotificationType.ENGAGEMENT_TERMINATED.value,
            "title": "Engagement ended",
            "body": body,
            "data": {"engagement_id": engagement_id, "case_id": case_id},
        },
    )


async def _cancel_pending_letter(session, *, expected: dict, engagement_id: str,
                                 party: str, reason: str, now) -> str | None:
    """Cancel this engagement's still-pending letter. Returns an anomaly, or None.

    Anomalies are REPORTED, never raised: see `_terminate_in_transaction`. The
    return values are `letter_missing` and `letter_superseded` -- a present
    but broken legacy link. No letter at all is not an anomaly (§17 R5-3);
    an executed or already-cancelled letter is NOT an anomaly, merely nothing
    to do.
    """
    from app.db.collections import get_agreements_col
    from app.services.agreement_service import body_digest

    agreement_id = expected.get("agreement_id")
    if not agreement_id:
        # No letter to cancel. Every engagement accepted since §17 R5-3 is in
        # this state BY DESIGN -- acceptance no longer generates a letter -- so
        # it is not an anomaly and nothing is recorded. Only a legacy link
        # that is present but broken (below) is worth a human's attention.
        return None

    letter = await get_agreements_col().find_one(
        {"_id": agreement_id}, session=session)
    if letter is None:
        return "letter_missing"
    if letter.get("engagement_id") != engagement_id:
        # Points at a different engagement: superseded. Cancelling it would end
        # a letter belonging to somebody else's relationship.
        return "letter_superseded"

    digest = letter.get("body_sha256") or body_digest(letter.get("body_html", ""))

    # Conditional on `pending`. An executed letter does not match and is left
    # exactly as it is; an already-cancelled one does not match either, so no
    # second audit entry is appended.
    await get_agreements_col().update_one(
        {"_id": agreement_id, "status": AgreementStatus.PENDING.value},
        {
            "$set": {
                "status": AgreementStatus.CANCELLED.value,
                # The one cancellation model -- plan §3.G1.10.
                "cancellation_source": CANCELLATION_SOURCE_ENGAGEMENT_TERMINATED,
                "cancellation_reason": reason,
                "cancelled_at": now,
                "cancelled_by": expected["client_id"] if party == "client"
                else expected["lawyer_id"],
                "updated_at": now,
            },
            "$push": {"audit_log": {
                "action": "cancelled",
                "actor_id": expected["client_id"] if party == "client"
                else expected["lawyer_id"],
                "timestamp": now,
                "ip_address": None,
                "reason": reason,
                "note": "engagement terminated",
                "body_sha256": digest,
            }},
        },
        session=session,
    )
    return None
