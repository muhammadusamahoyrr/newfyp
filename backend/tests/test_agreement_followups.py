"""Request changes and amendments (2026-12-08).

Signed text is never edited. A party who wants different wording asks for
changes on a PENDING agreement (it ends, with the list kept for the author) or
asks for an amendment of an EXECUTED one (nothing moves). Only the author
writes the new agreement, which links back to its source.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timezone

import pytest

from app.core.constants import AgreementStatus
from app.core.exceptions import AppValidationError, ForbiddenError

pytestmark = pytest.mark.integration


@pytest.fixture
async def world(mongo_transactional, monkeypatch):
    from app.core.config import settings
    from app.db.collections import get_agreements_col, get_event_outbox_col, get_users_col, get_notifications_col

    monkeypatch.setattr(settings, "agreements_diy_builder_enabled", True)
    monkeypatch.setattr(settings, "smtp_user", "")
    tag = secrets.token_hex(4)
    client, lawyer, stranger = f"FU-C-{tag}", f"FU-L-{tag}", f"FU-S-{tag}"
    await get_users_col().insert_many([
        {"_id": client, "full_name": "Zeeshan Client", "role": "client", "email": f"c-{tag}@fu.pk", "is_active": True},
        {"_id": lawyer, "full_name": "Adv Imran", "role": "lawyer", "email": f"l-{tag}@fu.pk", "is_active": True,
         "lawyer_profile": {"kyc_verified": True, "specializations": ["civil"]}},
        {"_id": stranger, "full_name": "Someone Else", "role": "client", "email": f"s-{tag}@fu.pk", "is_active": True},
    ])
    yield {"client": client, "lawyer": lawyer, "stranger": stranger}
    ids = [client, lawyer, stranger]
    await get_users_col().delete_many({"_id": {"$in": ids}})
    await get_agreements_col().delete_many({"created_by": {"$in": ids}})
    await get_event_outbox_col().delete_many({"payload.recipient_id": {"$in": ids}})
    await get_notifications_col().delete_many({"user_id": {"$in": ids}})


async def _sent(world, **over):
    from app.services import agreement_service
    args = dict(title="Fee agreement", body_html="1. Fee: PKR 40,000.\n2. Either side may end it.",
                parties=[{"user_id": world["lawyer"]}], creator_id=world["client"],
                method="typed", signature_data="Zeeshan Client", consent=True,
                idempotency_key=secrets.token_urlsafe(12))
    args.update(over)
    return await agreement_service.create_and_send_agreement(**args)


async def _executed(world):
    from app.services import agreement_service
    doc = await _sent(world)
    await agreement_service.submit_signature(
        agreement_id=doc["_id"], user_id=world["lawyer"], method="typed",
        signature_data="Adv Imran", consent=True, ip_address=None)
    return await agreement_service.get_agreement(doc["_id"], world["lawyer"])


CHANGES = [{"clause": "Clause 1", "request": "Fee should be PKR 35,000."}]


# ── request changes on a pending agreement ──────────────────────────────────

async def test_request_changes_ends_the_agreement_and_keeps_the_list(world):
    from app.services import agreement_service
    doc = await _sent(world)
    out = await agreement_service.decline_agreement(
        doc["_id"], world["lawyer"], "Otherwise fine.", None, changes=CHANGES)
    assert out["status"] == AgreementStatus.CANCELLED.value
    seen = await agreement_service.get_agreement(doc["_id"], world["client"])
    assert seen["declined"]["kind"] == "changes_requested"
    assert seen["declined"]["changes"][0]["request"] == "Fee should be PKR 35,000."
    assert seen["body_html"] == doc["body_html"], "the declined text must not change"


async def test_a_plain_decline_still_reads_as_a_decline(world):
    from app.services import agreement_service
    doc = await _sent(world)
    await agreement_service.decline_agreement(doc["_id"], world["lawyer"], "No.", None)
    seen = await agreement_service.get_agreement(doc["_id"], world["client"])
    assert seen["declined"]["kind"] == "declined" and seen["declined"]["changes"] == []


async def test_the_author_is_told_what_to_change(world):
    from app.db.collections import get_event_outbox_col
    from app.services import agreement_service
    doc = await _sent(world)
    await agreement_service.decline_agreement(doc["_id"], world["lawyer"], None, None, changes=CHANGES)
    row = await get_event_outbox_col().find_one({"payload.recipient_id": world["client"],
                                                 "payload.title": "Changes requested"})
    assert row and "PKR 35,000" in row["payload"]["body"]


# ── the author revises and sends again ──────────────────────────────────────

async def test_only_the_author_can_revise_and_it_links_back(world):
    from app.services import agreement_service
    doc = await _sent(world)
    await agreement_service.decline_agreement(doc["_id"], world["lawyer"], None, None, changes=CHANGES)
    pre = await agreement_service.prefill_followup(agreement_id=doc["_id"], user_id=world["client"], mode="revise")
    assert pre["body_html"] == doc["body_html"] and pre["changes"][0]["clause"] == "Clause 1"
    assert pre["parties"] == [{"user_id": world["lawyer"], "full_name": "Adv Imran"}]
    with pytest.raises(ForbiddenError):
        await agreement_service.prefill_followup(agreement_id=doc["_id"], user_id=world["lawyer"], mode="revise")
    new = await _sent(world, body_html="1. Fee: PKR 35,000.\n2. Either side may end it.",
                      derived_from={"agreement_id": doc["_id"], "kind": "revise"})
    assert new["derived_from"]["agreement_id"] == doc["_id"]
    src = await agreement_service.get_agreement(doc["_id"], world["client"])
    assert src["followups"][0]["agreement_id"] == new["_id"]
    assert src["status"] == AgreementStatus.CANCELLED.value


async def test_a_pending_agreement_cannot_be_revised(world):
    from app.services import agreement_service
    doc = await _sent(world)
    with pytest.raises(AppValidationError, match="declined"):
        await _sent(world, derived_from={"agreement_id": doc["_id"], "kind": "revise"})


# ── amendments of an executed agreement ─────────────────────────────────────

async def test_a_party_requests_an_amendment_and_nothing_moves(world):
    from app.services import agreement_service
    ex = await _executed(world)
    assert ex["status"] == AgreementStatus.EXECUTED.value
    out = await agreement_service.request_amendment(
        agreement_id=ex["_id"], user_id=world["lawyer"], changes=CHANGES, note="From next month.")
    assert out["status"] == AgreementStatus.EXECUTED.value and out["body_html"] == ex["body_html"]
    req = out["amendment_requests"][0]
    assert req["status"] == "open" and req["by_name"] == "Adv Imran" and req["note"] == "From next month."


async def test_amendment_requests_are_refused_where_they_do_not_belong(world):
    from app.services import agreement_service
    pending = await _sent(world)
    with pytest.raises(AppValidationError, match="fully signed"):
        await agreement_service.request_amendment(agreement_id=pending["_id"], user_id=world["lawyer"],
                                                  changes=CHANGES, note=None)
    ex = await _executed(world)
    with pytest.raises(ForbiddenError):
        await agreement_service.request_amendment(agreement_id=ex["_id"], user_id=world["stranger"],
                                                  changes=CHANGES, note=None)
    with pytest.raises(AppValidationError, match="yourself"):
        await agreement_service.request_amendment(agreement_id=ex["_id"], user_id=world["client"],
                                                  changes=CHANGES, note=None)


async def test_the_amendment_links_back_and_answers_the_request(world):
    from app.services import agreement_service
    ex = await _executed(world)
    await agreement_service.request_amendment(agreement_id=ex["_id"], user_id=world["lawyer"],
                                              changes=CHANGES, note=None)
    pre = await agreement_service.prefill_followup(agreement_id=ex["_id"], user_id=world["client"], mode="amend")
    assert pre["title"].startswith("Amendment to ") and pre["body_html"].startswith("This agreement amends")
    assert pre["changes"][0]["request"] == "Fee should be PKR 35,000."
    amend = await _sent(world, title=pre["title"], body_html=pre["body_html"],
                        derived_from={"agreement_id": ex["_id"], "kind": "amend"})
    src = await agreement_service.get_agreement(ex["_id"], world["client"])
    assert src["status"] == AgreementStatus.EXECUTED.value
    assert src["followups"][0] == {**src["followups"][0], "agreement_id": amend["_id"], "kind": "amend"}
    assert src["amendment_requests"][0]["status"] == "answered"
    assert src["amendment_requests"][0]["answered_by"] == amend["_id"]


async def test_a_stranger_cannot_derive_from_someone_elses_agreement(world):
    from app.services import agreement_service
    ex = await _executed(world)
    with pytest.raises(ForbiddenError):
        await agreement_service.prefill_followup(agreement_id=ex["_id"], user_id=world["stranger"], mode="amend")
