"""Document QA fixes (2026-12-09), the server's side.

#1 ending an engagement withdraws the client's open submissions to that lawyer;
#5 a past reviewer's access lasts 30 days from the decision; #8 the lawyer's
edit reservation needs the document still under review by them; #3 a built-in's
"Shown to" and plan hold for lawyers on the bare text route; #6 clients can't
use a built-in hidden from them; #7 Urdu labels are fields; #16 trashing a
document turns off its share links.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

import app.api.v1.routes.documents_v2 as v2api
from app.core.config import settings
from app.core.exceptions import NotFoundError
from app.db.collections import (get_deleted_documents_col, get_document_revisions_col, get_documents_col,
                                get_notifications_col, get_users_col)
from app.services import artifact_store as store
from tests._engagement_support import disengage, engage

pytestmark = pytest.mark.integration

CLIENT = {"_id": "dq9-client", "role": "client", "full_name": "DQ Client"}
LAWYER = {"_id": "dq9-lawyer", "role": "lawyer", "full_name": "Adv DQ"}
ADMIN = {"_id": "dq9-admin", "role": "admin", "full_name": "DQ Admin"}
PEOPLE = [CLIENT["_id"], LAWYER["_id"], ADMIN["_id"]]
FIELDS = {"sender_name": "A", "recipient_name": "B", "demand": "first"}


def key() -> str:
    return secrets.token_urlsafe(12)


@pytest.fixture(autouse=True)
def enabled(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "documents_v2", True)
    monkeypatch.setattr(settings, "upload_root", str(tmp_path))
    store.ensure_dirs()


@pytest.fixture(autouse=True)
async def _world(mongo):
    async def wipe():
        for col in (get_documents_col(), get_deleted_documents_col()):
            async for doc in col.find({"client_id": CLIENT["_id"]}):
                await get_document_revisions_col().delete_many({"document_id": doc["_id"]})
            await col.delete_many({"client_id": CLIENT["_id"]})
        await get_notifications_col().delete_many({"user_id": {"$in": PEOPLE}})
        await get_users_col().delete_many({"_id": {"$in": PEOPLE}})
        await disengage(*PEOPLE)
    await wipe()
    await get_users_col().insert_many([
        {**CLIENT, "email": "dq9-client@test.invalid", "is_active": True},
        {**LAWYER, "email": "dq9-lawyer@test.invalid", "is_active": True,
         "lawyer_profile": {"kyc_verified": True, "bar_number": "PBA-DQ9", "specializations": ["civil"]}},
        {**ADMIN, "email": "dq9-admin@test.invalid", "is_active": True}])
    yield
    await wipe()


async def _submitted():
    doc = await v2api.create_document_v2(v2api.CreateBody(template_type="legal_notice", title="A notice"),
                                         idempotency_key=key(), current_user=CLIENT)
    rev = await v2api.generate_revision_v2(doc["id"], v2api.GenerateBody(template_type="legal_notice", fields=FIELDS),
                                           idempotency_key=key(), current_user=CLIENT)
    engagement_id = await engage(CLIENT["_id"], LAWYER["_id"])
    await v2api.submit_document(doc["id"], v2api.SubmitBody(expected_version=rev["version"],
                                                            expected_pdf_sha256=rev["pdf_sha256"],
                                                            lawyer_id=LAWYER["_id"]),
                                idempotency_key=key(), current_user=CLIENT)
    return doc["id"], rev, engagement_id


# ---- #1 ----------------------------------------------------------------------

async def test_ending_the_engagement_takes_the_document_back(mongo):
    from app.db.collections import get_engagements_col
    from app.services import document_transitions as tx
    doc_id, rev, eng = await _submitted()
    await get_engagements_col().update_one({"_id": eng}, {"$set": {"status": "terminated"}})
    done = await tx.end_reviews_for_engagement(client_id=CLIENT["_id"], lawyer_id=LAWYER["_id"],
                                               case_id=None, engagement_id=eng)
    assert done == 1
    doc = await get_documents_col().find_one({"_id": doc_id})
    assert doc["review_status"] != "submitted" and doc.get("submitted_to") is None
    assert v2api._access(doc, LAWYER) is None, "the removed lawyer still reaches it"
    with pytest.raises(Exception):
        await v2api.review_document(doc_id, v2api.ReviewBody(action="approve", expected_version=rev["version"],
                                                             expected_pdf_sha256=rev["pdf_sha256"], note="ok"),
                                    idempotency_key=key(), current_user=LAWYER)


# ---- #5 ----------------------------------------------------------------------

async def test_a_past_reviewers_access_ends_after_thirty_days(mongo):
    doc_id, rev, _ = await _submitted()
    await v2api.review_document(doc_id, v2api.ReviewBody(action="approve", expected_version=rev["version"],
                                                         expected_pdf_sha256=rev["pdf_sha256"], note="ok"),
                                idempotency_key=key(), current_user=LAWYER)
    doc = await get_documents_col().find_one({"_id": doc_id})
    assert v2api._access(doc, LAWYER) is not None, "a recent decision keeps access"
    old = datetime.now(timezone.utc) - timedelta(days=40)
    await get_documents_col().update_one({"_id": doc_id}, {"$set": {"review_cycles.$[].decided_at": old,
                                                                    "reviewed_at": old, "updated_at": old}})
    doc = await get_documents_col().find_one({"_id": doc_id})
    assert v2api._access(doc, LAWYER) is None


# ---- #8 ----------------------------------------------------------------------

async def test_the_lawyers_edit_needs_the_review_still_theirs(mongo):
    from app.repositories import revision_repo
    doc_id, rev, _ = await _submitted()
    await v2api.withdraw_document(doc_id, idempotency_key=key(), current_user=CLIENT)
    doc = await get_documents_col().find_one({"_id": doc_id})
    reserved = await revision_repo.reserve_version_if_current(
        doc_id, expected_revision_id=doc["current_revision_id"], expected_version=doc["current_version"],
        expected_content_epoch=doc.get("content_epoch", 0), under_review_by=LAWYER["_id"])
    assert reserved is None, "an edit was reserved on a document no longer with the lawyer"


# ---- #3 #6 -------------------------------------------------------------------

async def test_built_in_shown_to_holds_for_lawyers_and_clients(mongo):
    from app.api.v1.routes import documents as droutes
    from app.services import template_access as ta
    try:
        # Default "clients": both read it (a lawyer reviews client documents
        # of this type); a lawyer's own types are not on the audience list.
        assert (await droutes.template_text("legal_notice", current_user=CLIENT))["template_type"] == "legal_notice"
        assert await ta.builtin_visible(LAWYER, "legal_notice") is True
        assert await ta.builtin_visible(LAWYER, "lawyer_draft") is True
        # Hidden from clients: nobody reaches it, and a client can't generate it.
        await ta.set_audience(ADMIN, "legal_notice", "hidden")
        assert await ta.builtin_visible(CLIENT, "legal_notice") is False
        assert await ta.builtin_visible(LAWYER, "legal_notice") is False
        with pytest.raises(NotFoundError):
            await ta.assert_visible(CLIENT, "legal_notice")
        with pytest.raises(NotFoundError):    # the bare text route too
            await droutes.template_text("legal_notice", current_user=LAWYER)
        # Shown to both: a lawyer sees it.
        await ta.set_audience(ADMIN, "legal_notice", "both")
        assert await ta.builtin_visible(LAWYER, "legal_notice") is True
    finally:
        await ta.set_audience(ADMIN, "legal_notice", "clients")


# ---- #7 #16 ------------------------------------------------------------------

def test_urdu_labels_are_fields():
    from app.services.uploaded_templates import fields_in, token_html
    html = "<p>[نام] son of [ولدیت], [Father Name], again [نام]</p>"
    fields = fields_in(html)
    assert [f["key"] for f in fields] == ["field_1", "field_2", "father_name"]
    assert token_html(html, fields).count("[[FIELD_1]]") == 2


async def test_trashing_a_document_turns_off_its_share_links(mongo):
    from app.services import share_links, vault_deletion
    doc = await v2api.create_document_v2(v2api.CreateBody(template_type="legal_notice", title="Share me"),
                                         idempotency_key=key(), current_user=CLIENT)
    rev = await v2api.generate_revision_v2(doc["id"], v2api.GenerateBody(template_type="legal_notice", fields=FIELDS),
                                           idempotency_key=key(), current_user=CLIENT)
    revision = await get_document_revisions_col().find_one({"_id": rev["revision_id"]})
    await share_links.create(CLIENT["_id"], doc["id"], revision)
    assert len(await share_links.list_active(CLIENT["_id"], doc["id"])) == 1
    await vault_deletion.delete_document(client_id=CLIENT["_id"], document_id=doc["id"])
    await vault_deletion.restore_document(client_id=CLIENT["_id"], document_id=doc["id"])
    assert await share_links.list_active(CLIENT["_id"], doc["id"]) == [], "a restore revived the link"
