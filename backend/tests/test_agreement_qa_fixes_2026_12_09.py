"""Agreement QA fixes (2026-12-09).

#2 an agreement on a case is not signable once its lawyer left or the case
closed, and ending the hire cancels the pending ones; #3 a follow-up goes to
the original parties only; #4 an unverified lawyer neither signs nor is asked
to; #5 an invited signer who signed keeps reading and downloading after the
link's signing window; #7 a draft-sent agreement expires; #8/#23 expiry is
said and an expired one is not declined; #21 the certificate's wording;
#25 sign returns the derived counts.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

import pytest

from app.core.constants import AgreementStatus
from app.core.exceptions import AppValidationError, ForbiddenError

pytestmark = pytest.mark.integration


@pytest.fixture
async def world(mongo_transactional, monkeypatch):
    from app.core.config import settings
    from app.db.collections import (get_agreements_col, get_cases_col, get_event_outbox_col,
                                    get_notifications_col, get_users_col)

    monkeypatch.setattr(settings, "agreements_diy_builder_enabled", True)
    monkeypatch.setattr(settings, "smtp_user", "")
    tag = secrets.token_hex(4)
    client, lawyer, other = f"AQ-C-{tag}", f"AQ-L-{tag}", f"AQ-O-{tag}"
    await get_users_col().insert_many([
        {"_id": client, "full_name": "Sana Client", "role": "client", "email": f"c-{tag}@aq.pk", "is_active": True},
        {"_id": lawyer, "full_name": "Adv Imran", "role": "lawyer", "email": f"l-{tag}@aq.pk", "is_active": True,
         "lawyer_profile": {"kyc_verified": True, "specializations": ["civil"]}},
        {"_id": other, "full_name": "Someone Else", "role": "client", "email": f"o-{tag}@aq.pk", "is_active": True},
    ])
    case_id = f"AQ-CASE-{tag}"
    await get_cases_col().insert_one({"_id": case_id, "title": "Rent dispute", "client_id": client,
                                      "lawyer_id": lawyer, "status": "in_progress"})
    yield {"client": client, "lawyer": lawyer, "other": other, "case": case_id}
    ids = [client, lawyer, other]
    await get_users_col().delete_many({"_id": {"$in": ids}})
    await get_cases_col().delete_many({"_id": case_id})
    await get_agreements_col().delete_many({"created_by": {"$in": ids}})
    await get_event_outbox_col().delete_many({"payload.recipient_id": {"$in": ids}})
    await get_notifications_col().delete_many({"user_id": {"$in": ids}})


async def _sent(world, **over):
    from app.services import agreement_service
    args = dict(title="Retainer", body_html="1. Fee: PKR 40,000.\n2. Either side may end it.",
                parties=[{"user_id": world["lawyer"]}], creator_id=world["client"],
                method="typed", signature_data="Sana Client", consent=True,
                idempotency_key=secrets.token_urlsafe(12))
    args.update(over)
    return await agreement_service.create_and_send_agreement(**args)


async def _sign(world, doc, who="lawyer"):
    from app.services import agreement_service
    return await agreement_service.submit_signature(
        agreement_id=doc["_id"], user_id=world[who], method="typed",
        signature_data="Adv Imran", consent=True, ip_address=None)


# ---- #2 ----------------------------------------------------------------------

async def test_not_signable_after_the_lawyer_left_the_case(world):
    from app.db.collections import get_cases_col
    doc = await _sent(world, case_id=world["case"])
    await get_cases_col().update_one({"_id": world["case"]}, {"$set": {"lawyer_id": None, "status": "open"}})
    with pytest.raises(AppValidationError, match="no longer on its case"):
        await _sign(world, doc)


async def test_not_signable_or_sendable_on_a_closed_case(world):
    from app.db.collections import get_cases_col
    doc = await _sent(world, case_id=world["case"])
    await get_cases_col().update_one({"_id": world["case"]}, {"$set": {"status": "closed"}})
    with pytest.raises(AppValidationError, match="case is closed"):
        await _sign(world, doc)
    with pytest.raises(AppValidationError, match="case is closed"):
        await _sent(world, case_id=world["case"])


async def test_ending_the_hire_cancels_the_pending_ones_and_keeps_executed(world):
    from app.services import agreement_service as svc
    pending = await _sent(world, case_id=world["case"])
    done = await _sent(world, case_id=world["case"], title="Signed one")
    await _sign(world, done)

    async def _txn(session):
        return await svc.cancel_pending_for_relationship(
            session, case_id=world["case"], client_id=world["client"], lawyer_id=world["lawyer"],
            actor_id=world["client"], reason="Moving on", source="engagement_terminated",
            now=datetime.now(timezone.utc))
    assert await svc._run_in_transaction(_txn) == 1
    assert (await svc.get_agreement(pending["_id"], world["client"]))["status"] == AgreementStatus.CANCELLED.value
    assert (await svc.get_agreement(done["_id"], world["client"]))["status"] == AgreementStatus.EXECUTED.value


# ---- #3 ----------------------------------------------------------------------

async def test_a_follow_up_goes_to_the_original_parties_only(world):
    from app.services import agreement_service as svc
    doc = await _sent(world)
    await _sign(world, doc)
    with pytest.raises(AppValidationError, match="same people"):
        await _sent(world, creator_id=world["lawyer"], signature_data="Adv Imran",
                    parties=[{"user_id": world["other"]}],
                    derived_from={"agreement_id": doc["_id"], "kind": "amend"})
    # the same people is fine, and only then are the requests answered
    out = await _sent(world, creator_id=world["lawyer"], signature_data="Adv Imran",
                      parties=[{"user_id": world["client"]}],
                      derived_from={"agreement_id": doc["_id"], "kind": "amend"})
    assert out["derived_from"]["kind"] == "amend"
    pre = await svc.prefill_followup(agreement_id=doc["_id"], user_id=world["client"], mode="amend")
    assert pre["title"].startswith("Amendment to")


async def test_a_party_may_revise_a_lawyers_agreement_but_not_a_clients(world):
    from app.services import agreement_service as svc
    # client's agreement, declined by the lawyer: only the client revises
    doc = await _sent(world)
    await svc.decline_agreement(doc["_id"], world["lawyer"], "No", None)
    with pytest.raises(ForbiddenError):
        await svc.prefill_followup(agreement_id=doc["_id"], user_id=world["lawyer"], mode="revise")
    assert (await svc.prefill_followup(agreement_id=doc["_id"], user_id=world["client"], mode="revise"))["mode"] == "revise"
    # a lawyer-written one: the client may revise it
    lawyer_doc = await _sent(world, creator_id=world["lawyer"], signature_data="Adv Imran",
                             parties=[{"user_id": world["client"]}])
    await svc.decline_agreement(lawyer_doc["_id"], world["client"], None, None,
                                changes=[{"clause": "1", "request": "Lower the fee please."}])
    assert (await svc.get_agreement(lawyer_doc["_id"], world["client"]))["author_is_lawyer"] is True
    assert (await svc.prefill_followup(agreement_id=lawyer_doc["_id"], user_id=world["client"], mode="revise"))["mode"] == "revise"


# ---- #4 ----------------------------------------------------------------------

async def test_an_unverified_lawyer_neither_signs_nor_is_asked_to(world):
    from app.db.collections import get_users_col
    doc = await _sent(world)
    await get_users_col().update_one({"_id": world["lawyer"]}, {"$set": {"lawyer_profile.kyc_verified": False}})
    with pytest.raises(ForbiddenError, match="not verified"):
        await _sign(world, doc)
    with pytest.raises(AppValidationError, match="not verified"):
        await _sent(world)


# ---- #5 ----------------------------------------------------------------------

async def test_an_invited_signer_keeps_their_signed_copy(world):
    from app.db.collections import get_agreements_col
    from app.services import agreement_service as svc
    doc = await _sent(world, parties=[{"user_id": world["lawyer"]},
                                      {"email": f"guest-{secrets.token_hex(3)}@aq.pk", "full_name": "A Guest"}])
    token = next(iter(doc["invitation_tokens_do_not_store"].values()))
    await svc.sign_by_invitation(token=token, method="typed", signature_data="A Guest", consent=True)
    await _sign(world, doc)
    # the signing window passes
    await get_agreements_col().update_one(
        {"_id": doc["_id"], "parties.external": True},
        {"$set": {"parties.$.invite.expires_at": datetime.now(timezone.utc) - timedelta(days=1)}})
    seen = await svc.agreement_by_invitation(token)
    assert seen["status"] == AgreementStatus.EXECUTED.value and seen["can_download"] is True
    pdf, name = await svc.executed_pdf_by_invitation(token)
    assert pdf[:4] == b"%PDF" and name.endswith(".pdf")
    with pytest.raises(ForbiddenError):     # signing powers stay gone
        await svc.decline_by_invitation(token=token, reason="Changed my mind")


# ---- #7 #8 #23 #25 -----------------------------------------------------------

async def test_expiry_is_said_and_an_expired_one_is_not_declined(world):
    from app.db.collections import get_agreements_col
    from app.services import agreement_service as svc
    doc = await _sent(world)
    await get_agreements_col().update_one(
        {"_id": doc["_id"]}, {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(minutes=1)}})
    page = await svc.list_agreements(world["lawyer"])
    row = next(r for r in page["items"] if r["id"] == doc["_id"])
    assert row["expired"] is True and row["expires_at"] is not None
    with pytest.raises(AppValidationError, match="expired"):
        await svc.decline_agreement(doc["_id"], world["lawyer"], "late", None)
    with pytest.raises(AppValidationError, match="expired"):
        await _sign(world, doc)


async def test_sign_returns_the_counts(world):
    doc = await _sent(world)
    out = await _sign(world, doc)
    assert out["signed_count"] == 2 and out["total_parties"] == 2


# ---- #21 ---------------------------------------------------------------------

def test_the_certificate_names_drawn_and_uploaded_signatures():
    from app.services import agreement_pdf
    assert agreement_pdf._method_wording("canvas") == "drew a signature"
    assert agreement_pdf._method_wording("image_upload") == "uploaded a signature image"
    ips = agreement_pdf.signing_ips({"audit_log": [
        {"action": "signed", "actor_id": None, "party_id": "p1", "ip_address": "203.0.113.7"}]})
    assert ips == {"party:p1": "203.0.113.7"}
