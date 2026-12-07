"""An invited signer can decline, and the withdrawn notice cannot be signed
even with its marker line removed (2026-12-07).

The signer's page had only "Sign": someone who disagreed could sign anyway or
let the link expire, and the sender never learned why. And the guard against
the withdrawn template looked only for the marker line, so a sender who
replaced it ("Example") sent -- and one party executed -- the notice itself.
"""
import secrets
from datetime import datetime, timezone

import pytest

from app.core.constants import AgreementStatus, CaseStatus
from app.core.exceptions import AppValidationError
from app.services.agreement_service import is_unreviewed_template

GUEST = "decline.signer@example.pk"

NOTICE_WITHOUT_MARKER = (
    "<p>Example&nbsp;</p><p>Employment Contract</p>"
    "<p>This template has been withdrawn pending review by a qualified Pakistani lawyer.</p>"
    "<p>Replace this notice entirely with the agreement you actually want, or ask your</p>"
    "<p>lawyer for the wording. An agreement that still contains this notice cannot be</p>"
    "<p>sent for signature.</p>")


# ── the guard ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("body", [
    NOTICE_WITHOUT_MARKER,
    "<h3>[UNREVIEWED SAMPLE - NOT EGAL CONTENT]</h3><p>Non-Disclosure Agreement</p>",   # retyped marker
    "This template has been\nwithdrawn   pending <b>review</b> by a qualified lawyer.",  # broken across lines/tags
    "Terms...\n\nAn agreement that still contains this notice cannot be sent for signature.",
])
def test_the_notice_is_caught_without_its_marker(body):
    assert is_unreviewed_template(body) is True


@pytest.mark.parametrize("body", [
    "This Agreement is made between Ali and Bilal on 1 January 2026.",
    "<p>The template was reviewed by our lawyer and approved.</p>",
    "The parties agree that any notice under this agreement shall be in writing.",
])
def test_real_wording_is_not_caught(body):
    assert is_unreviewed_template(body) is False


# ── declining by invitation ─────────────────────────────────────────────────

@pytest.fixture
async def world(mongo_transactional, monkeypatch):
    from app.core.config import settings
    from app.db.collections import get_agreements_col, get_cases_col, get_event_outbox_col, get_users_col

    monkeypatch.setattr(settings, "agreements_diy_builder_enabled", True)
    tag = secrets.token_hex(4)
    lawyer, client = f"ID-L-{tag}", f"ID-C-{tag}"
    now = datetime.now(timezone.utc)
    await get_users_col().insert_many([
        {"_id": lawyer, "full_name": "Adv Sender", "role": "lawyer", "email": f"l-{tag}@id.pk", "is_active": True,
         "lawyer_profile": {"kyc_verified": True, "specializations": ["civil"]}},
        {"_id": client, "full_name": "The Client", "role": "client", "email": f"c-{tag}@id.pk", "is_active": True},
    ])
    case_id = f"ID-CASE-{tag}"
    await get_cases_col().insert_one({
        "_id": case_id, "client_id": client, "lawyer_id": lawyer, "title": "A matter", "case_number": f"ID-{tag}",
        "status": CaseStatus.IN_PROGRESS.value, "milestones": [], "created_at": now, "updated_at": now})
    yield {"lawyer": lawyer, "client": client, "case_id": case_id}
    ids = [lawyer, client]
    await get_users_col().delete_many({"_id": {"$in": ids}})
    await get_cases_col().delete_many({"_id": case_id})
    await get_agreements_col().delete_many({"created_by": {"$in": ids}})
    await get_event_outbox_col().delete_many({"payload.recipient_id": {"$in": ids}})


@pytest.fixture(autouse=True)
def _no_mail(monkeypatch):
    async def _fake(msg, **kwargs):
        return None
    monkeypatch.setattr("aiosmtplib.send", _fake)


async def _sent(world):
    from app.services import agreement_service
    doc = await agreement_service.create_and_send_agreement(
        title="Retainer", body_html="Fees are 40% of recovery.",
        parties=[{"user_id": world["client"]}, {"email": GUEST, "full_name": "A Guest"}],
        creator_id=world["lawyer"], method="typed", signature_data="Adv Sender",
        consent=True, idempotency_key=secrets.token_urlsafe(12), case_id=world["case_id"])
    (_party_id, token), = doc["invitation_tokens_do_not_store"].items()
    return doc, token


@pytest.mark.integration
async def test_a_guest_declines_with_a_reason_and_the_account_holders_are_told(world):
    from app.db.collections import get_agreements_col, get_event_outbox_col
    from app.services import agreement_service
    doc, token = await _sent(world)

    out = await agreement_service.decline_by_invitation(token=token, reason="Clause 2 has the wrong fee. Please fix it.")
    assert out["status"] == AgreementStatus.CANCELLED.value
    assert out["declined"]["by_name"] == "A Guest"
    assert out["declined"]["reason"] == "Clause 2 has the wrong fee. Please fix it."
    assert "ip" not in repr(out["declined"]).lower()

    row = await get_agreements_col().find_one({"_id": doc["_id"]})
    entry = row["audit_log"][-1]
    assert entry["action"] == "declined" and entry["actor_id"] is None and entry["party_id"]
    assert entry["reason"] == "Clause 2 has the wrong fee. Please fix it."

    told = {r["payload"]["recipient_id"] async for r in get_event_outbox_col().find(
        {"payload.ntype": "agreement_declined", "payload.recipient_id": {"$in": [world["lawyer"], world["client"]]}})}
    assert told == {world["lawyer"], world["client"]}

    # The sender's own view says who declined and why.
    mine = agreement_service.with_derived(row)
    assert mine["declined"]["by_name"] == "A Guest"

    with pytest.raises(AppValidationError, match="already been declined"):
        await agreement_service.decline_by_invitation(token=token, reason="Again, still wrong.")
    with pytest.raises(AppValidationError):
        await agreement_service.sign_by_invitation(token=token, method="typed", signature_data="A Guest", consent=True)


@pytest.mark.integration
async def test_a_reason_is_required_and_nothing_changes_without_one(world):
    from app.services import agreement_service
    _doc, token = await _sent(world)
    with pytest.raises(AppValidationError, match="why"):
        await agreement_service.decline_by_invitation(token=token, reason="  no ")
    view = await agreement_service.agreement_by_invitation(token)
    assert view["status"] == AgreementStatus.PENDING.value and view["declined"] is None


@pytest.mark.integration
async def test_a_guest_who_signed_cannot_take_it_back_by_declining(world):
    from app.services import agreement_service
    _doc, token = await _sent(world)
    await agreement_service.sign_by_invitation(token=token, method="typed", signature_data="A Guest", consent=True)
    with pytest.raises(AppValidationError, match="already signed"):
        await agreement_service.decline_by_invitation(token=token, reason="Changed my mind about it.")


@pytest.mark.integration
async def test_the_notice_without_its_marker_is_flagged_to_the_signer_and_cannot_be_signed(world):
    from app.db.collections import get_agreements_col
    from app.services import agreement_service
    doc, token = await _sent(world)
    # As found in a real database: sent with the marker line replaced.
    await get_agreements_col().update_one({"_id": doc["_id"]}, {"$set": {"body_html": NOTICE_WITHOUT_MARKER, "body_sha256": None}})

    view = await agreement_service.agreement_by_invitation(token)
    assert view["cannot_sign_reason"] and "Decline" in view["cannot_sign_reason"]
    with pytest.raises(AppValidationError):
        await agreement_service.sign_by_invitation(token=token, method="typed", signature_data="A Guest", consent=True)
    # Declining is still possible -- it is the way out.
    out = await agreement_service.decline_by_invitation(token=token, reason="This is only a sample notice.")
    assert out["status"] == AgreementStatus.CANCELLED.value


def test_the_route_is_not_shadowed_by_the_account_decline_route():
    """`/{agreement_id}/decline` would swallow `/invitation/decline` if it were
    registered first, with agreement_id="invitation"."""
    from app.api.v1.routes import agreements as r
    paths = [getattr(x, "path", "") for x in r.router.routes]
    mine = next(i for i, p in enumerate(paths) if p.endswith("/invitation/decline"))
    theirs = next(i for i, p in enumerate(paths) if p.endswith("/{agreement_id}/decline"))
    assert mine < theirs
