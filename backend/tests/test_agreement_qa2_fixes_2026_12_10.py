"""Agreement QA, second pass (2026-12-09/10).

B1 only clients use the builder route, and lawyer drafting is off on the
   server; B2 a typed email that matches an account shows as the email until
   they sign; B3 completing the engagement, support ending the case and a
   lawyer being switched off cancel the pending agreements (and tell people);
   B5 a party who signed cannot decline; B6 one cancelled by the relationship
   ending is not revised back to the removed lawyer; #12 the sender withdraws,
   and an expired one can be sent again.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

from app.core.exceptions import AppValidationError, ForbiddenError
from tests.test_agreement_qa_fixes_2026_12_09 import _sent, _sign, world  # noqa: F401

pytestmark = pytest.mark.integration


async def test_builder_route_is_for_clients_and_lawyer_drafts_are_off(world):
    from app.api.v1.routes import agreements as r
    with pytest.raises(HTTPException) as e:
        route = getattr(r.create_agreement, "__wrapped__", r.create_agreement)   # past the rate limiter
        await route(body=None, request=None, current_user={"_id": world["lawyer"], "role": "lawyer"},
                    idempotency_key="k" * 16)
    assert e.value.status_code == 403
    with pytest.raises(HTTPException) as e2:
        r._require_lawyer_authoring()
    assert e2.value.status_code == 403


async def test_typed_email_party_shows_the_email_not_the_name(world):
    from app.db.collections import get_users_col
    other = await get_users_col().find_one({"_id": world["other"]})
    doc = await _sent(world, parties=[{"email": other["email"]}])
    shown = next(p for p in doc["parties"] if p.get("user_id") == world["other"])
    assert shown["full_name"] == other["email"]
    assert "Someone Else" not in str(doc["parties"])


async def test_completion_cancels_pending_agreements_and_tells_both(world):
    from app.db.collections import get_agreements_col, get_event_outbox_col
    from app.services import engagement_service
    doc = await _sent(world, case_id=world["case"])
    await engagement_service._end_relationship_extras(
        {"_id": "ENG-X", "case_id": world["case"], "client_id": world["client"], "lawyer_id": world["lawyer"]},
        code="engagement_completed", body="Done.", close_files=False)
    row = await get_agreements_col().find_one({"_id": doc["_id"]})
    assert row["status"] == "cancelled" and row["cancellation_source"] == "engagement_completed"
    told = {e["payload"]["recipient_id"] async for e in get_event_outbox_col().find(
        {"payload.data.agreement_id": doc["_id"]})}
    assert told == {world["client"], world["lawyer"]}


async def test_deactivated_lawyer_pending_agreements_are_cancelled(world):
    from app.db.collections import get_agreements_col
    from app.services import agreement_service
    doc = await _sent(world)          # no case behind it
    await agreement_service.cancel_pending_for_user(world["lawyer"], reason="Gone.", source="account_deactivated")
    assert (await get_agreements_col().find_one({"_id": doc["_id"]}))["status"] == "cancelled"


async def test_a_signer_cannot_decline(world):
    from app.services import agreement_service
    doc = await _sent(world)
    with pytest.raises(AppValidationError, match="already signed"):
        await agreement_service.decline_agreement(doc["_id"], world["client"], "no", None)


async def test_withdraw_then_revise_but_not_after_relationship_end(world):
    from app.db.collections import get_agreements_col
    from app.services import agreement_service
    doc = await _sent(world)
    with pytest.raises(ForbiddenError):
        await agreement_service.withdraw_agreement(doc["_id"], world["lawyer"])
    out = await agreement_service.withdraw_agreement(doc["_id"], world["client"], "Wrong fee")
    assert out["status"] == "cancelled" and out["declined"]["kind"] == "withdrawn"
    pre = await agreement_service.prefill_followup(agreement_id=doc["_id"], user_id=world["client"], mode="revise")
    assert pre
    # Cancelled because the engagement ended: not revisable.
    doc2 = await _sent(world)
    await get_agreements_col().update_one({"_id": doc2["_id"]}, {"$set": {
        "status": "cancelled", "cancellation_source": "engagement_terminated"}})
    with pytest.raises(AppValidationError, match="engagement or case ended"):
        await agreement_service.prefill_followup(agreement_id=doc2["_id"], user_id=world["client"], mode="revise")


async def test_expired_one_can_be_sent_again(world):
    from app.db.collections import get_agreements_col
    from app.services import agreement_service
    doc = await _sent(world)
    await get_agreements_col().update_one({"_id": doc["_id"]}, {"$set": {
        "expires_at": datetime.now(timezone.utc) - timedelta(days=1)}})
    pre = await agreement_service.prefill_followup(agreement_id=doc["_id"], user_id=world["client"], mode="revise")
    assert pre
