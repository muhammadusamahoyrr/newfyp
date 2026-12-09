"""Payments — client→lawyer fees (peshi/professional) and lawyer subscriptions.

Money-handling safeguards (see plan):
  1. take_rate is snapshotted on the doc; fees are never recomputed from live
     config after creation.
  2. payer/payee/case are denormalized as immutable snapshots for receipts+audit.
  3. Settlement is idempotent three ways: unique webhook event id, a
     status=="paid" guard, and an atomic status!=paid conditional update.
  4. Unpaid fee requests carry expires_at and flip to `expired` on read/attempt.
"""
import logging
import math
import secrets
from datetime import datetime, timedelta, timezone

from pymongo.errors import DuplicateKeyError

from app.core.config import settings
from app.core.constants import (
    TERMINAL_CASE_STATUSES,
    ENGAGEMENT_RETAINED_STATUSES,
    EngagementStatus,
    NotificationType,
    PaymentKind,
    PaymentPurpose,
    PaymentStatus,
)
from app.core.exceptions import (
    AppValidationError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    ServiceUnavailableError,
)
from app.db.collections import (
    get_engagements_col,
    get_payment_events_col,
    get_payments_col,
)
from app.db.mongodb import get_client
from app.repositories.case_repo import CaseRepository
from app.repositories.user_repo import UserRepository
from app.services.payments import get_provider
from app.services.payments.base import WebhookSignatureError

logger = logging.getLogger(__name__)

case_repo = CaseRepository()
user_repo = UserRepository()

_FEE_PURPOSES = {PaymentPurpose.PESHI_FEE.value, PaymentPurpose.PROFESSIONAL_FEE.value}

# Statuses a payer may start (or restart) checkout from.
_PAYABLE_STATUSES = (
    PaymentStatus.CREATED.value,
    PaymentStatus.PENDING.value,
    PaymentStatus.FAILED.value,
)
# What a captured payment may turn PAID (2026-12-09): the payable states, and
# an expiry (money taken late is real, and flagged). Never CANCELLED or
# REFUNDED -- the guard used to be only "not already PAID", so a withdrawn fee
# settled, and a refunded plan re-activated, when money arrived.
_SETTLEABLE = (*_PAYABLE_STATUSES, PaymentStatus.EXPIRED.value)


async def _refused_settlement(payment: dict, event_id: str, now: datetime) -> dict:
    """Money arrived for a payment that may not become PAID: it stays as it
    is and support is asked to return the money."""
    fresh = await get_payments_col().find_one({"_id": payment["_id"]}) or payment
    if fresh.get("status") == PaymentStatus.PAID.value:
        await _flag_possible_second_capture(fresh, event_id, now)
        return {"already_paid": True}
    await _flag_review(fresh, f"money arrived for a {fresh.get('status')} payment -- refund it", now, event_id)
    return {"refused": True, "status": fresh.get("status")}

# Provider outcomes that END an attempt unsuccessfully. Anything that is neither
# "paid" nor one of these (a started / in-progress / unknown state) is not a
# settlement at all and must not mark the payment failed.
_FAILURE_STATES = frozenset({
    "failed", "failure", "declined", "cancelled", "canceled", "expired",
    "error", "rejected", "voided",
})

# An event row whose settlement never finished. A row this old was left by a
# process that died between recording the event and marking the payment paid;
# the provider's redelivery completes it instead of being deduped forever.
_STALE_EVENT_AFTER = timedelta(seconds=60)
_CHECKOUT_REUSE_FOR = timedelta(minutes=30)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt):
    """MongoDB returns tz-naive UTC datetimes — coerce for safe comparison."""
    if dt is not None and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


async def _notify(user_id, ntype, title, body, payload):
    try:
        from app.services import notification_service
        await notification_service.create_notification(user_id, ntype, title, body, payload=payload)
    except Exception:
        logger.exception("payment notification failed for %s", user_id)


def _mock_outside_dry_run(provider) -> bool:
    return provider.name == "mock" and not settings.payments_dry_run


def _public(doc: dict) -> dict:
    out = {k: v for k, v in doc.items() if k not in ("_id",)}
    out["id"] = doc["_id"]
    return out


# ── Fee requests (client → lawyer) ─────────────────────────────────────────────

# The engagements a NEW fee request may be raised under. Derived from the
# retained set rather than stated as a second list: `terminated` is retained --
# it happened, and fees raised before it stay payable -- but it no longer
# authorises NEW fees (AGREEMENTS_PRODUCT_PLAN.md §17 R5-5 / C-B). V1 cannot
# tell whether a fee raised after termination is for work done before it, so
# no fee is raised after it at all; there is no grace period and no cap.
_NEW_FEE_ENGAGEMENT_STATUSES = tuple(
    s for s in ENGAGEMENT_RETAINED_STATUSES
    if s != EngagementStatus.TERMINATED.value
)


async def _require_billable_engagement(
    engagement_id: str | None, case: dict, lawyer_id: str,
) -> dict:
    """The engagement a new fee is billed under, validated -- or a refusal.

    The engagement is the Hire (§17 R5-10), so it is what authorises billing.
    `case.lawyer_id` alone cannot: termination clears it, and it says nothing
    about WHICH relationship a fee belongs to. The id arrives from the caller,
    so every link is checked against the stored row rather than trusted:

        this lawyer's -> this case's -> this case's client -> billable now

    A missing engagement and another lawyer's are refused identically, so the
    endpoint cannot be used to learn which engagement ids exist.
    """
    if not engagement_id:
        raise AppValidationError(
            "Cannot raise a fee request: name the engagement this fee is "
            "billed under.")
    eng = await get_engagements_col().find_one({"_id": engagement_id})
    if not eng or eng.get("lawyer_id") != lawyer_id:
        raise ForbiddenError(
            "Cannot raise a fee request: that engagement is not yours to bill "
            "under.")
    if eng.get("case_id") != case["_id"]:
        raise AppValidationError(
            "Cannot raise a fee request: that engagement is for a different "
            "case.")
    if eng.get("client_id") != case.get("client_id"):
        raise AppValidationError(
            "Cannot raise a fee request: that engagement is with a different "
            "client from the one on this case.")
    status = eng.get("status")
    if status == EngagementStatus.TERMINATED.value:
        raise AppValidationError(
            "Cannot raise a fee request: this engagement has been terminated, "
            "so no new fees can be raised under it. Fee requests raised before "
            "it ended remain payable.")
    if status not in _NEW_FEE_ENGAGEMENT_STATUSES:
        raise AppValidationError(
            "Cannot raise a fee request: the client has not accepted this "
            f"engagement's terms (it is '{status}').")
    return eng


async def create_fee_request(lawyer_id: str, data: dict) -> dict:
    """Lawyer raises a fee (peshi/professional) on one of their cases."""
    amount = data.get("amount")
    if not isinstance(amount, (int, float)) or amount <= 0:
        raise AppValidationError("Amount must be greater than zero")
    if amount > 10_000_000:
        raise AppValidationError("Amount is unrealistically large")
    # Whole rupees, at least one (2026-12-09): 0.004 became 0 paisa at the
    # gateway, and fractions of a rupee are not billed in PKR.
    if amount < 1 or float(amount) != int(amount):
        raise AppValidationError("Enter the fee in whole rupees (PKR 1 or more)")

    # A retry of the same request (lost reply) returns the first (2026-12-09).
    request_id = (data.get("request_id") or "").strip() or None
    if request_id:
        existing = await get_payments_col().find_one({"created_by": lawyer_id, "request_id": request_id})
        if existing:
            return _public(existing)

    purpose = data.get("purpose", PaymentPurpose.PROFESSIONAL_FEE.value)
    if purpose not in _FEE_PURPOSES:
        raise AppValidationError("Invalid fee purpose")

    case = await case_repo.find_by_id(data["case_id"])
    if not case:
        raise NotFoundError("Case")
    client_id = case.get("client_id")
    if not client_id:
        raise AppValidationError("This case has no client to bill")
    # Not on an ended case (2026-12-09): a completed engagement keeps its
    # lawyer on the closed case, so new fees could be raised months later.
    if case.get("status") in TERMINAL_CASE_STATUSES:
        raise AppValidationError("This case has ended, so no new fee can be raised on it.")
    hearing_id = data.get("hearing_id") or None
    if hearing_id and not any(h.get("_id") == hearing_id for h in case.get("hearing_dates") or []):
        raise AppValidationError("That hearing is not on this case.")

    # The Hire. Checked BEFORE the case's current lawyer, so a terminated
    # engagement -- whose termination cleared `case.lawyer_id` -- is refused
    # for what it is rather than as "not the assigned lawyer".
    engagement = await _require_billable_engagement(
        data.get("engagement_id"), case, lawyer_id)

    # And the case must still be this engagement's. An accepted or completed
    # engagement keeps its lawyer on the case; one whose lawyer is no longer
    # attached does not bill it, whatever the engagement row says.
    if case.get("lawyer_id") != engagement["lawyer_id"]:
        raise ForbiddenError("You are not the assigned lawyer on this case")

    # No letter gate (§17 R5-3, R3-25). The validated engagement above IS the
    # consent on record: the client accepted its terms. It runs before anything
    # is written, so a refused request leaves no half-made payment behind.

    lawyer = await user_repo.find_by_id(lawyer_id)
    client = await user_repo.find_by_id(client_id)

    # Safeguard 1: snapshot the take-rate; compute fee once, store it.
    take_rate = float(settings.platform_take_rate)
    # Half up (2026-12-09): Python's round() is half-to-even, so PKR 50 at
    # 5% paid the platform 2 and PKR 70 paid 4.
    platform_fee = math.floor(amount * take_rate + 0.5)
    net_to_payee = amount - platform_fee

    now = _now()
    doc = {
        "_id":           secrets.token_urlsafe(16),
        "kind":          PaymentKind.FEE.value,
        "purpose":       purpose,
        "provider":      None,
        "provider_ref":  None,
        "payer_id":      client_id,
        "payee_id":      lawyer_id,
        "case_id":       case["_id"],
        # The VALIDATED engagement, never the caller's string as received.
        "engagement_id": engagement["_id"],
        "hearing_id":    hearing_id,
        "amount":        float(amount),
        "currency":      "PKR",
        "take_rate":     take_rate,        # safeguard 1
        "platform_fee":  float(platform_fee),
        "net_to_payee":  float(net_to_payee),
        # Safeguard 2: immutable snapshots
        "payer_snapshot": {"id": client_id, "name": (client or {}).get("full_name", "Client")},
        "payee_snapshot": {"id": lawyer_id, "name": (lawyer or {}).get("full_name", "Advocate")},
        "case_snapshot":  {"id": case["_id"], "title": case.get("title", ""), "case_number": case.get("case_number", "")},
        "note":          (data.get("note") or "")[:500],
        "status":        PaymentStatus.CREATED.value,
        "checkout_url":  None,
        "event_id":      None,
        "created_by":    lawyer_id,
        "created_at":    now,
        "updated_at":    now,
        "paid_at":       None,
        # Safeguard 4: expiry
        "expires_at":    now + timedelta(days=settings.fee_request_expiry_days),
    }
    if request_id:
        doc["request_id"] = request_id
    try:
        await get_payments_col().insert_one(doc)
    except DuplicateKeyError:
        # Two copies of one retry raced; the other one won.
        existing = await get_payments_col().find_one({"created_by": lawyer_id, "request_id": request_id})
        if existing:
            return _public(existing)
        raise

    label = "appearance (peshi)" if purpose == PaymentPurpose.PESHI_FEE.value else "professional"
    await _notify(
        client_id,
        NotificationType.PAYMENT_REQUESTED,
        "Fee request from your lawyer",
        f"{doc['payee_snapshot']['name']} requested a {label} fee of PKR {amount:,.0f} "
        f"for \"{case.get('title', 'your case')}\". Open the app to pay securely.",
        {"payment_id": doc["_id"], "case_id": case["_id"], "amount": amount},
    )
    return _public(doc)


async def create_subscription_payment(lawyer_id: str, tier: str, cycle: str, amount: float) -> dict:
    """A lawyer→platform subscription charge. Same doc shape as a fee so it flows
    through the same checkout/settlement core; take_rate is 0 (platform keeps all)."""
    lawyer = await user_repo.find_by_id(lawyer_id)
    now = _now()
    doc = {
        "_id":           secrets.token_urlsafe(16),
        "kind":          PaymentKind.SUBSCRIPTION.value,
        "purpose":       PaymentPurpose.SUBSCRIPTION.value,
        "provider":      None,
        "provider_ref":  None,
        "payer_id":      lawyer_id,
        "payee_id":      None,          # platform
        "case_id":       None,
        "amount":        float(amount),
        "currency":      "PKR",
        "take_rate":     0.0,
        "platform_fee":  float(amount),
        "net_to_payee":  0.0,
        "payer_snapshot": {"id": lawyer_id, "name": (lawyer or {}).get("full_name", "Advocate")},
        "payee_snapshot": {"id": None, "name": "Attorney.AI"},
        "case_snapshot":  None,
        "meta":          {"tier": tier, "cycle": cycle},
        "note":          f"{tier.title()} plan ({cycle})",
        "status":        PaymentStatus.CREATED.value,
        "checkout_url":  None,
        "event_id":      None,
        "created_by":    lawyer_id,
        "created_at":    now,
        "updated_at":    now,
        "paid_at":       None,
        "expires_at":    now + timedelta(days=2),   # a subscription checkout is short-lived
    }
    await get_payments_col().insert_one(doc)
    return _public(doc)


# ── Checkout + settlement ──────────────────────────────────────────────────────

async def _maybe_expire(payment: dict) -> dict:
    """Lazily flip an unpaid, past-due request to `expired` (safeguard 4)."""
    if (
        payment["status"] in _PAYABLE_STATUSES      # FAILED is payable, so it expires too
        and payment.get("expires_at")
        and _now() > _aware(payment["expires_at"])
    ):
        await get_payments_col().update_one(
            {"_id": payment["_id"], "status": payment["status"]},
            {"$set": {"status": PaymentStatus.EXPIRED.value, "updated_at": _now()}},
        )
        payment = dict(payment, status=PaymentStatus.EXPIRED.value)
    return payment


async def _get_owned(payment_id: str, user_id: str) -> dict:
    payment = await get_payments_col().find_one({"_id": payment_id})
    if not payment:
        raise NotFoundError("Payment")
    if user_id not in (payment.get("payer_id"), payment.get("payee_id")):
        raise ForbiddenError("This payment is not yours")
    return payment


async def _refuse_if_payee_gone(payment: dict) -> None:
    """A fee to a lawyer no longer on the platform is not paid (2026-12-09):
    it was, and counted as earned by a deactivated account."""
    if payment.get("kind") != PaymentKind.FEE.value or not payment.get("payee_id"):
        return
    from app.db.collections import get_users_col
    payee = await get_users_col().find_one({"_id": payment["payee_id"]}, {"is_active": 1, "is_closed": 1})
    if payee and (payee.get("is_active") is False or payee.get("is_closed")):
        raise ConflictError("This lawyer is no longer on the platform, so this fee can't be paid.")


async def cancel_open_fees_for_lawyer(lawyer_id: str, reason: str) -> int:
    """Withdraw a deactivated lawyer's unpaid fees and tell each client
    (2026-12-09). An open checkout stays: it lapses, and paying is refused."""
    now = _now()
    rows = await get_payments_col().find(
        {"payee_id": lawyer_id, "kind": PaymentKind.FEE.value,
         "status": {"$in": [PaymentStatus.CREATED.value, PaymentStatus.FAILED.value]}}).to_list(length=500)
    done = 0
    for p in rows:
        res = await get_payments_col().update_one(
            {"_id": p["_id"], "status": p["status"]},
            {"$set": {"status": PaymentStatus.CANCELLED.value, "cancelled_at": now,
                      "cancel_reason": reason, "updated_at": now}})
        if res.modified_count:
            done += 1
            await _notify(
                p["payer_id"], NotificationType.PAYMENT_CANCELLED, "Fee request withdrawn",
                f"The fee of PKR {p['amount']:,.0f} for \"{p['case_snapshot']['title']}\" was withdrawn "
                "because the lawyer is no longer on the platform. Nothing is owed for it.",
                {"payment_id": p["_id"], "case_id": p.get("case_id")})
    return done


async def create_checkout(payment_id: str, payer_id: str) -> dict:
    payment = await get_payments_col().find_one({"_id": payment_id})
    if not payment:
        raise NotFoundError("Payment")
    if payment.get("payer_id") != payer_id:
        raise ForbiddenError("Only the payer can pay this")

    payment = await _maybe_expire(payment)
    if payment["status"] == PaymentStatus.PAID.value:
        raise ConflictError("This payment has already been completed")
    # FAILED is payable again: a declined card is the payer's to retry, and
    # the failure notification tells them to.
    if payment["status"] not in _PAYABLE_STATUSES:
        raise ConflictError(f"This payment cannot be paid (status: {payment['status']})")
    await _refuse_if_payee_gone(payment)

    provider = get_provider()
    if _mock_outside_dry_run(provider):
        # Live mode with no Safepay key: a mock checkout could never settle
        # (mock-pay is dry-run only), so the payer would wait forever.
        logger.error("payments_dry_run is off but no Safepay key is set")
        raise ServiceUnavailableError("Online payment is not available right now")
    # A checkout opened in the last 30 minutes is the one to finish (2026-12-09).
    # Every click used to open a NEW order, so a payer who came back and pressed
    # Pay again could complete both and be charged twice.
    started = _aware(payment.get("checkout_started_at") or payment.get("updated_at"))
    if (payment["status"] == PaymentStatus.PENDING.value and payment.get("checkout_url")
            and payment.get("provider") == provider.name and started
            and _now() - started < _CHECKOUT_REUSE_FOR):
        return {
            "checkout_url": payment["checkout_url"],
            "provider":     provider.name,
            "dry_run":      provider.name == "mock",
            "payment_id":   payment_id,
            "reused":       True,
        }
    result = await provider.create_checkout(payment)
    # The new tracker becomes current, but every earlier one is KEPT: a payer
    # can open checkout twice and complete it in the first tab, and that
    # provider event must still resolve to this payment (handle_webhook).
    # The status guard stops a settle racing this write from being undone.
    res = await get_payments_col().update_one(
        {"_id": payment_id, "status": {"$in": list(_PAYABLE_STATUSES)}},
        {
            "$set": {
                "provider":     provider.name,
                "provider_ref": result["provider_ref"],
                "checkout_url": result["checkout_url"],
                "status":       PaymentStatus.PENDING.value,
                "checkout_started_at": _now(),
                "updated_at":   _now(),
            },
            "$addToSet": {"provider_refs": result["provider_ref"]},
        },
    )
    if res.matched_count == 0:
        raise ConflictError("This payment has just changed; refresh and try again")
    return {
        "checkout_url": result["checkout_url"],
        "provider":     provider.name,
        "dry_run":      provider.name == "mock",
        "payment_id":   payment_id,
    }


# Control-flow sentinels for the subscription transaction (audit #9).
class _SettleDeduped(Exception):
    """Event already processed — a prior settle committed the whole unit."""


class _SettleAlreadyPaid(Exception):
    """Payment was already marked paid by a concurrent/prior settle."""


async def _settle_subscription_txn(payment: dict, event_id: str, now: datetime) -> dict:
    """Transactional subscription settlement (audit #9).

    Atomic unit: {record webhook event, mark payment→paid, activate subscription}.
    with_transaction auto-retries transient errors. On a non-recoverable failure
    NOTHING commits (payment stays PENDING) and the error propagates so the webhook
    returns a retryable 5xx — the provider redelivers and dedup keeps it idempotent.
    Money is captured at the provider regardless; the DB never shows a false 'paid'.
    """
    from app.services import subscription_service

    async def _txn(session):
        # Dedup: unique event id. A duplicate means a prior settle already
        # committed the full unit → abort and report deduped.
        try:
            await get_payment_events_col().insert_one(
                {"event_id": event_id, "payment_id": payment["_id"], "created_at": now},
                session=session,
            )
        except DuplicateKeyError:
            raise _SettleDeduped()

        # Atomic conditional transition — 0 rows means someone else settled it.
        res = await get_payments_col().update_one(
            {"_id": payment["_id"], "status": {"$in": list(_SETTLEABLE)}},
            {"$set": {
                "status":     PaymentStatus.PAID.value,
                "paid_at":    now,
                "event_id":   event_id,
                "updated_at": now,
            }},
            session=session,
        )
        if res.modified_count == 0:
            raise _SettleAlreadyPaid()

        # Same transaction — the subscription can't outlive a rolled-back payment.
        return await subscription_service.activate(payment, session=session)

    client = get_client()
    async with await client.start_session() as session:
        try:
            activation = await session.with_transaction(_txn)
        except _SettleDeduped:
            return {"deduped": True}
        except _SettleAlreadyPaid:
            return await _refused_settlement(payment, event_id, now)

    # Post-commit side-effect (never inside the txn): activation notification.
    await subscription_service.notify_activated(payment, activation)
    return {"status": "paid"}


async def _flag_review(payment: dict, reason: str, now: datetime, event_id: str | None = None) -> None:
    """Mark a payment for a person to look at, and tell the admins once
    (2026-12-09). The flag used to be written and read by nobody."""
    col = get_payments_col()
    try:
        await col.update_one(
            {"_id": payment["_id"]},
            {"$set": {"needs_payment_review": True},
             "$push": {"review_reasons": {"reason": reason, "event_id": event_id, "at": now}}},
        )
        claimed = await col.update_one(
            {"_id": payment["_id"], "review_notified": {"$ne": True}},
            {"$set": {"review_notified": True}},
        )
        if claimed.modified_count != 1:
            return
        from app.db.collections import get_users_col
        admins = await get_users_col().find({"role": "admin", "is_active": True}, {"_id": 1}).to_list(length=200)
        payer = (payment.get("payer_snapshot") or {}).get("name") or "A payer"
        for admin in admins:
            await _notify(
                admin["_id"], NotificationType.PAYMENT_NEEDS_REVIEW, "Payment needs review",
                f"PKR {float(payment.get('amount') or 0):,.0f} from {payer}: {reason}.",
                {"payment_id": payment["_id"], "case_id": payment.get("case_id")},
            )
    except Exception:  # noqa: BLE001 - logged; the payment itself is already settled or refused
        logger.exception("payment %s: could not record a review flag (%s)", payment["_id"], reason)


async def _flag_possible_second_capture(payment: dict, event_id: str, now: datetime) -> None:
    """A DIFFERENT "paid" event for a payment that is already paid (2026-12-02).

    A replay of the same event never reaches here (the unique event id dedups
    it). A new event does, and the likeliest cause is real: every earlier
    checkout tracker is kept on purpose (`create_checkout`), so a payer who
    opened checkout in two tabs can complete both and be CHARGED TWICE. It
    used to return `already_paid` with no log and no record, so a double charge
    was visible to nobody. It is now recorded on the payment and logged for
    review. Recorded, not asserted: a provider may also send two events for one
    capture, which a person has to tell apart.
    """
    # The very event that paid it, replayed after its dedup record aged out
    # (90 days) or retried after a stale claim, is not a second capture.
    current = await get_payments_col().find_one({"_id": payment["_id"]}, {"event_id": 1})
    if current and current.get("event_id") == event_id:
        return
    logger.warning("payment %s: another 'paid' event %s arrived after it was "
                   "already paid -- possible second capture, review for a refund",
                   payment["_id"], event_id)
    try:
        await get_payments_col().update_one(
            {"_id": payment["_id"]},
            {"$push": {"possible_duplicate_captures": {"event_id": event_id, "at": now}}},
        )
    except Exception:  # noqa: BLE001 - the log above is the record of last resort
        logger.exception("payment %s: could not record the possible second capture",
                         payment["_id"])
    await _flag_review(payment, "a second payment may have been taken -- check for a refund", now, event_id)


async def _settle(payment: dict, event_id: str, status: str) -> dict:
    """Shared idempotent settlement core for both webhooks and mock-pay."""
    col = get_payments_col()
    events = get_payment_events_col()
    now = _now()
    status = (status or "").lower()

    if status != "paid":
        if status not in _FAILURE_STATES:
            # Started / in-progress / unrecognised: not an outcome. Treating it
            # as a failure would dead-end a payment that may still succeed.
            logger.info("payment %s: non-final provider state %r ignored",
                        payment["_id"], status)
            return {"ignored": True, "status": status}
        # One notification per provider event: a redelivered failure is a no-op.
        # Keyed apart from success events: a provider may reuse one id (e.g.
        # the tracker) for a decline and then the successful retry on the same
        # checkout, and a stored failure must never dedupe away that payment.
        try:
            await events.insert_one({
                "event_id": f"{event_id}:failed", "payment_id": payment["_id"],
                "outcome": "failed", "applied": True, "created_at": now,
            })
        except DuplicateKeyError:
            return {"deduped": True}
        res = await col.update_one(
            {"_id": payment["_id"], "status": {"$in": [
                PaymentStatus.CREATED.value, PaymentStatus.PENDING.value,
                PaymentStatus.FAILED.value]}},
            {"$set": {"status": PaymentStatus.FAILED.value, "updated_at": now}},
        )
        if res.matched_count == 0:
            # Already paid, refunded, expired or cancelled: a late failure for
            # an old attempt changes nothing and tells the payer nothing.
            return {"status": "failed", "applied": False}
        await _notify(
            payment["payer_id"], NotificationType.PAYMENT_FAILED, "Payment did not go through",
            f"Your payment of PKR {payment['amount']:,.0f} could not be completed. Please try again.",
            # The case, as the requested/received notices carry (2026-11-23):
            # without it the client app opened the fee under whichever case
            # it picked, so one case's header sat over another case's fee.
            {"payment_id": payment["_id"], "case_id": payment.get("case_id")},
        )
        return {"status": "failed"}

    # Subscription settlements are transactional (audit #9): payment→paid and
    # subscription activation commit together or not at all, so a partial write
    # can never leave the customer charged-but-not-subscribed.
    if payment["kind"] == PaymentKind.SUBSCRIPTION.value:
        return await _settle_subscription_txn(payment, event_id, now)

    # ── Fee settlement ──
    # Safeguard 3a: unique event id — a replayed event is a no-op. The row is
    # written `applied: False` and flipped once the payment is marked paid, so
    # a process that dies between the two writes is not deduped forever: the
    # provider's redelivery finds a STALE unapplied row for a still-unpaid
    # payment and finishes the job. A fresh unapplied row is a settle still in
    # flight, and a concurrent replay of it is deduped as before.
    try:
        await events.insert_one({
            "event_id": event_id, "payment_id": payment["_id"],
            "outcome": "paid", "applied": False, "created_at": now,
        })
    except DuplicateKeyError:
        prior = await events.find_one({"event_id": event_id})
        stale = (
            prior is not None
            and prior.get("applied") is False
            and prior.get("payment_id") == payment["_id"]
            and prior.get("created_at") is not None
            and now - _aware(prior["created_at"]) > _STALE_EVENT_AFTER
        )
        if not stale:
            return {"deduped": True}
        logger.warning("payment %s: completing settlement left unfinished by "
                       "event %s", payment["_id"], event_id)

    # Safeguard 3b + 3c: status guard + atomic conditional transition.
    res = await col.update_one(
        {"_id": payment["_id"], "status": {"$in": list(_SETTLEABLE)}},
        {"$set": {
            "status":     PaymentStatus.PAID.value,
            "paid_at":    now,
            "event_id":   event_id,
            "updated_at": now,
        }},
    )
    await events.update_one({"event_id": event_id}, {"$set": {"applied": True}})
    if res.modified_count == 0:
        return await _refused_settlement(payment, event_id, now)

    # Money taken on a request that had already expired is real and is
    # recorded, but a person looks at it (2026-12-09). Only on the write that
    # actually paid it, never on a replay.
    if (payment.get("status") == PaymentStatus.EXPIRED.value
            or (payment.get("expires_at") and now > _aware(payment["expires_at"]))):
        await _flag_review(payment, "it was paid after the request had expired", now, event_id)

    payment = await col.find_one({"_id": payment["_id"]})

    # Fee payment: notify both parties exactly once.
    payee_name = payment["payee_snapshot"]["name"]
    payer_name = payment["payer_snapshot"]["name"]
    case_title = payment["case_snapshot"]["title"]
    await _notify(
        payment["payee_id"], NotificationType.PAYMENT_RECEIVED, "Fee payment received",
        f"{payer_name} paid PKR {payment['amount']:,.0f} for \"{case_title}\". "
        f"Net to you: PKR {payment['net_to_payee']:,.0f} (after PKR {payment['platform_fee']:,.0f} platform fee).",
        {"payment_id": payment["_id"], "case_id": payment.get("case_id")},
    )
    await _notify(
        payment["payer_id"], NotificationType.PAYMENT_RECEIVED, "Payment successful",
        f"Your payment of PKR {payment['amount']:,.0f} to {payee_name} is complete. "
        f"A receipt is available in the app.",
        {"payment_id": payment["_id"], "case_id": payment.get("case_id")},
    )
    return {"status": "paid"}


async def handle_webhook(headers: dict, raw_body: bytes) -> dict:
    """Provider webhook entrypoint — verify, resolve payment, settle idempotently."""
    provider = get_provider()
    if _mock_outside_dry_run(provider):
        # The mock parser checks no signature and defaults to "paid". Outside
        # dry-run it must never settle anything (fail closed -> HTTP 401).
        raise WebhookSignatureError(
            "mock_outside_dry_run", "Payment webhook verification is not configured")
    event = await provider.verify_and_parse_webhook(headers, raw_body)
    ref = event.get("provider_ref")
    # Any tracker this payment was ever given, not only the latest: a payer who
    # opened checkout twice may finish in the first tab (create_checkout).
    payment = await get_payments_col().find_one(
        {"$or": [{"provider_refs": ref}, {"provider_ref": ref}]}
    ) if ref else None
    if not payment:
        logger.warning("webhook for unknown provider_ref %s", event.get("provider_ref"))
        return {"ignored": True}
    # An earlier checkout still SETTLES (money taken there is real), but its
    # failure must not fail the attempt the payer is on now.
    if (str(event.get("status") or "").lower() != "paid"
            and payment.get("provider_ref") and ref != payment.get("provider_ref")):
        logger.info("payment %s: failure for superseded checkout %s ignored",
                    payment["_id"], ref)
        return {"ignored": True, "superseded": True}
    # A "paid" event is settled only if what the provider says it charged is
    # what this payment asks for (2026-12-02). The signature proves the event
    # came from the provider, not that it is about THIS amount. Units are not
    # yet confirmed against Safepay's real payload (we send minor units), so
    # either form matches; anything else, or a non-PKR currency, is refused.
    if str(event.get("status") or "").lower() == "paid":
        problem = _charge_mismatch(payment, event)
        if problem:
            logger.error("payment %s: refusing to settle, %s (event %s)",
                         payment["_id"], problem, event.get("event_id"))
            await get_payments_col().update_one(
                {"_id": payment["_id"]},
                {"$push": {"refused_events": {"event_id": event.get("event_id"),
                                              "reason": problem, "at": _now()}}},
            )
            await _flag_review(payment, f"a paid event was refused: {problem}", _now(), event.get("event_id"))
            return {"refused": problem}
    return await _settle(payment, event["event_id"], event["status"])


def _charge_mismatch(payment: dict, event: dict) -> str | None:
    """Why a provider's paid event does not match the payment, or None."""
    currency = event.get("currency")
    if currency and str(currency).upper() != str(payment.get("currency") or "PKR").upper():
        return f"currency {currency!r} is not {payment.get('currency') or 'PKR'}"
    amount = event.get("amount")
    if amount is None:
        return None
    try:
        charged = float(amount)
    except (TypeError, ValueError):
        return f"unreadable amount {amount!r}"
    due = float(payment.get("amount") or 0)
    if abs(charged - due) < 0.005 or abs(charged - round(due * 100)) < 0.5:
        return None
    return f"amount {charged:g} does not match {due:g}"


async def mock_pay(payment_id: str, payer_id: str) -> dict:
    """Dry-run only: simulate a successful settlement through the real core."""
    if not settings.payments_dry_run:
        raise ForbiddenError("Mock payments are disabled")
    payment = await get_payments_col().find_one({"_id": payment_id})
    if not payment:
        raise NotFoundError("Payment")
    if payment.get("payer_id") != payer_id:
        raise ForbiddenError("Only the payer can pay this")

    payment = await _maybe_expire(payment)
    if payment["status"] == PaymentStatus.PAID.value:
        return {"status": "paid", "already_paid": True}
    if payment["status"] == PaymentStatus.EXPIRED.value:
        raise ConflictError("This fee request has expired")
    if payment["status"] not in _PAYABLE_STATUSES:
        raise ConflictError("This fee was withdrawn, so it can't be paid." if payment["status"] == PaymentStatus.CANCELLED.value
                            else f"This payment can't be paid (status: {payment['status']}).")
    await _refuse_if_payee_gone(payment)

    # Stable event id → a second mock-pay is caught by event dedup as well.
    return await _settle(payment, f"mock_{payment_id}", "paid")


# ── Reads ──────────────────────────────────────────────────────────────────────

async def get_payment(payment_id: str, user_id: str) -> dict:
    payment = await _get_owned(payment_id, user_id)
    payment = await _maybe_expire(payment)
    return _public(payment)


async def list_payments(user_id: str, role: str, case_id: str | None = None) -> list[dict]:
    field = "payer_id" if role == "client" else "payee_id"
    query = {field: user_id, "kind": PaymentKind.FEE.value}
    # One case (2026-11-23, review item 5): the client's case page used to
    # download every record and filter in the browser, so a cap (200 fees,
    # 50 agreements) could drop a case's own records. Filtered here, inside
    # the caller's own scope: it can only narrow what they already see.
    if case_id:
        query["case_id"] = case_id
    # Tracking may say "nothing is due", so every actionable record must be
    # included even when it is older than the bounded recent-history window.
    # The UI labels the remainder as recent history; a paginated history API
    # can replace this bounded portion later without risking hidden fees.
    actionable_query = dict(query)
    actionable_query["status"] = {"$in": list(_PAYABLE_STATUSES)}
    cursors = (
        get_payments_col().find(actionable_query).sort("created_at", -1),
        get_payments_col().find(query).sort("created_at", -1).limit(200),
    )
    out = []
    seen: set[str] = set()
    for cursor in cursors:
        async for d in cursor:
            payment_id = str(d.get("_id", ""))
            if payment_id in seen:
                continue
            seen.add(payment_id)
            d = await _maybe_expire(d)
            out.append(_public(d))
    return out


async def payment_summary(user_id: str, role: str) -> dict:
    field = "payer_id" if role == "client" else "payee_id"
    paid = pending = net = 0.0
    async for d in get_payments_col().find({field: user_id, "kind": PaymentKind.FEE.value}):
        if d["status"] == PaymentStatus.PAID.value:
            paid += d["amount"]
            net += d.get("net_to_payee", d["amount"])
        elif d["status"] in _PAYABLE_STATUSES:
            # Still payable (2026-12-09): failed is retried; a request past
            # its expiry is not owed any more, even before it is flipped.
            if d.get("expires_at") and _now() > _aware(d["expires_at"]):
                continue
            pending += d["amount"]
    key = "spent" if role == "client" else "earned"
    return {key: round(paid, 2), "net": round(net, 2), "pending": round(pending, 2)}


# ── Admin: read-only view of every payment (2026-12-05) ───────────────────────

# What the admin list may carry. Settlement plumbing (provider_ref,
# checkout_url, event_id, created_by, provider) never leaves the server.
_ADMIN_FIELDS = ("kind", "purpose", "amount", "currency", "platform_fee", "net_to_payee",
                 "case_id", "created_at", "paid_at", "expires_at")
ADMIN_LIST_CAP = 2000


def admin_status(payment: dict, now: datetime | None = None) -> str:
    """The status the admin sees. A request still payable past its expiry is
    shown as expired (the stored row flips lazily when its payer next opens
    it); created/pending are both "waiting" for the admin."""
    status = payment.get("status")
    now = now or _now()
    if status in _PAYABLE_STATUSES and payment.get("expires_at") and now > _aware(payment["expires_at"]):
        return PaymentStatus.EXPIRED.value
    if status in (PaymentStatus.CREATED.value, PaymentStatus.PENDING.value):
        return "waiting"
    return status


def _admin_row(doc: dict, now: datetime) -> dict:
    row = {k: doc.get(k) for k in _ADMIN_FIELDS}
    row["id"] = doc["_id"]
    row["status"] = admin_status(doc, now)
    row["payer_name"] = (doc.get("payer_snapshot") or {}).get("name")
    row["payee_name"] = (doc.get("payee_snapshot") or {}).get("name")
    case = doc.get("case_snapshot") or {}
    row["case_title"] = case.get("title")
    row["case_number"] = case.get("case_number")
    # Shown to support (2026-12-09): reasons only, no provider plumbing.
    row["needs_review"] = bool(doc.get("needs_payment_review"))
    row["review_reasons"] = [r.get("reason") for r in doc.get("review_reasons") or [] if r.get("reason")]
    return row


async def admin_list_payments(days: int | None = None) -> dict:
    """Every payment asked or paid in the last `days` days (all when None),
    newest first. View only: nothing here changes a payment."""
    now = _now()
    query: dict = {}
    if days:
        since = now - timedelta(days=days)
        query = {"$or": [{"created_at": {"$gte": since}}, {"paid_at": {"$gte": since}}]}
    cursor = get_payments_col().find(query).sort("created_at", -1).limit(ADMIN_LIST_CAP + 1)
    docs = await cursor.to_list(length=ADMIN_LIST_CAP + 1)
    return {"items": [_admin_row(d, now) for d in docs[:ADMIN_LIST_CAP]],
            "truncated": len(docs) > ADMIN_LIST_CAP, "as_of": now}


async def admin_get_payment(payment_id: str) -> dict:
    """One payment for an admin, in the same shape its payer gets."""
    doc = await get_payments_col().find_one({"_id": payment_id})
    if not doc:
        raise NotFoundError("Payment")
    out = _public(doc)
    for key in ("provider", "provider_ref", "checkout_url", "event_id", "created_by"):
        out.pop(key, None)
    return out



# ── Ending a payment (2026-12-09) ─────────────────────────────────────────────

async def cancel_fee_request(payment_id: str, lawyer_id: str, reason: str | None = None) -> dict:
    """The lawyer withdraws a fee that has not been paid. Not while a checkout
    is open (the payer may be paying this minute): it lapses or settles first."""
    payment = await get_payments_col().find_one({"_id": payment_id})
    if not payment or payment.get("kind") != PaymentKind.FEE.value:
        raise NotFoundError("Payment")
    if payment.get("payee_id") != lawyer_id:
        raise ForbiddenError("Only the lawyer who asked for this fee can cancel it")
    payment = await _maybe_expire(payment)
    # A checkout opened and left: after the reuse window it no longer blocks
    # withdrawing (2026-12-09); it used to for the whole 14 days.
    started = _aware(payment.get("checkout_started_at")) if payment.get("checkout_started_at") else None
    abandoned = (payment["status"] == PaymentStatus.PENDING.value
                 and (started is None or _now() - started > _CHECKOUT_REUSE_FOR))
    if payment["status"] == PaymentStatus.PENDING.value and not abandoned:
        raise ConflictError("The client has started paying this fee. Try again in half an hour.")
    allowed = (PaymentStatus.CREATED.value, PaymentStatus.FAILED.value, PaymentStatus.EXPIRED.value,
               *((PaymentStatus.PENDING.value,) if abandoned else ()))
    if payment["status"] not in allowed:
        raise ConflictError(f"This fee can't be cancelled (status: {payment['status']}).")
    now = _now()
    res = await get_payments_col().update_one(
        {"_id": payment_id, "status": {"$in": list(allowed)}},
        {"$set": {"status": PaymentStatus.CANCELLED.value, "cancelled_at": now,
                  "cancel_reason": (reason or "").strip()[:300] or None, "updated_at": now}},
    )
    if res.modified_count != 1:
        raise ConflictError("This fee has just changed; refresh and try again")
    if payment["status"] != PaymentStatus.EXPIRED.value:
        await _notify(
            payment["payer_id"], NotificationType.PAYMENT_CANCELLED, "Fee request withdrawn",
            f"{payment['payee_snapshot']['name']} withdrew the fee of PKR {payment['amount']:,.0f} "
            f"for \"{payment['case_snapshot']['title']}\". Nothing is owed for it.",
            {"payment_id": payment_id, "case_id": payment.get("case_id")},
        )
    return _public(await get_payments_col().find_one({"_id": payment_id}))


async def admin_record_refund(payment_id: str, admin_id: str, note: str, scope: str = "full") -> dict:
    """Support records a refund made through the gateway's own dashboard. The
    paid record and its snapshots stay; the status says it was refunded, so
    the lawyer's earnings and the totals stop counting it.

    `scope="duplicate"` (2026-12-09): only an EXTRA charge was returned -- the
    fee stays paid, its receipt stays, and the review flag is cleared. A full
    refund was the only tool, and it made the client look as if they owed it."""
    note = (note or "").strip()
    if len(note) < 5:
        raise AppValidationError("Say how the refund was made (at least 5 characters)")
    payment = await get_payments_col().find_one({"_id": payment_id})
    if not payment:
        raise NotFoundError("Payment")
    if payment.get("status") != PaymentStatus.PAID.value:
        raise ConflictError("Only a paid payment can be refunded")
    now = _now()
    if scope == "duplicate":
        await get_payments_col().update_one(
            {"_id": payment_id, "status": PaymentStatus.PAID.value},
            {"$push": {"duplicate_refunds": {"note": note[:500], "by": admin_id, "at": now}},
             "$set": {"needs_payment_review": False, "reviewed_by": admin_id, "reviewed_at": now,
                      "updated_at": now}})
        await _notify(payment["payer_id"], NotificationType.PAYMENT_REFUNDED, "Extra charge refunded",
                      f"You were charged twice for PKR {payment['amount']:,.0f}; the extra charge was "
                      "refunded by support. The payment itself stands.",
                      {"payment_id": payment_id, "case_id": payment.get("case_id")})
        return await admin_get_payment(payment_id)
    res = await get_payments_col().update_one(
        {"_id": payment_id, "status": PaymentStatus.PAID.value},
        {"$set": {"status": PaymentStatus.REFUNDED.value, "updated_at": now,
                  "refund": {"note": note[:500], "by": admin_id, "at": now}}},
    )
    if res.modified_count != 1:
        raise ConflictError("This payment has just changed; refresh and try again")
    if payment.get("kind") == PaymentKind.SUBSCRIPTION.value:
        # The plan time this payment bought ends (2026-12-09): a refunded plan
        # stayed active to the end of its period.
        from app.services import subscription_service
        await subscription_service.revoke_for_refund(payment)
    for who in (payment["payer_id"], payment.get("payee_id")):
        if who:
            await _notify(
                who, NotificationType.PAYMENT_REFUNDED, "Payment refunded",
                f"The payment of PKR {payment['amount']:,.0f}"
                + (f" for \"{(payment.get('case_snapshot') or {}).get('title')}\"" if (payment.get('case_snapshot') or {}).get('title') else "")
                + " was refunded by support.",
                {"payment_id": payment_id, "case_id": payment.get("case_id")},
            )
    return await admin_get_payment(payment_id)


async def admin_clear_review(payment_id: str, admin_id: str) -> dict:
    """Support has looked at a flagged payment."""
    res = await get_payments_col().update_one(
        {"_id": payment_id, "needs_payment_review": True},
        {"$set": {"needs_payment_review": False, "reviewed_by": admin_id, "reviewed_at": _now()}},
    )
    if res.matched_count != 1:
        if not await get_payments_col().find_one({"_id": payment_id}, {"_id": 1}):
            raise NotFoundError("Payment")
    return await admin_get_payment(payment_id)
