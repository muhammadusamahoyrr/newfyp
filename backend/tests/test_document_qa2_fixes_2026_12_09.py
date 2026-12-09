"""Document QA, second pass (2026-12-09), the server's side.

B1 every route that makes a document from a built-in meets its "Shown to"
   (generate_owned_document); B2 a lawyer's edit becomes current only while
   the document is still submitted to them; #5 an ended case's lawyer does not
   block its documents; #6 a document a lawyer returned in a quick review can
   be sent back to them, reopening that request.
"""
from __future__ import annotations

from datetime import datetime, timezone

import pytest

import app.api.v1.routes.documents_v2 as v2api
from app.core.exceptions import NotFoundError
from app.db.collections import get_documents_col
from app.db.mongodb import get_database
from tests.test_document_qa_fixes_2026_12_09 import (  # noqa: F401
    ADMIN, CLIENT, FIELDS, LAWYER, _submitted, _world, enabled, key)

pytestmark = pytest.mark.integration


async def test_hidden_builtin_refused_on_the_writer_path():
    from app.services import document_writer, template_access
    await template_access.set_audience(ADMIN, "inheritance_demand", "hidden")
    try:
        with pytest.raises(NotFoundError):
            await document_writer.generate_owned_document(
                CLIENT["_id"], "inheritance_demand", {"x": 1}, idempotency_key=key())
    finally:
        await template_access.set_audience(ADMIN, "inheritance_demand", "clients")


async def test_lawyer_edit_repoints_only_while_still_theirs():
    from app.repositories import revision_repo
    doc_id, rev, _ = await _submitted()
    doc = await get_documents_col().find_one({"_id": doc_id})
    ahead = doc["current_version"] + 5
    assert await revision_repo.repoint_document(doc_id, "nope", ahead, under_review_by="someone-else") is False
    await get_documents_col().update_one({"_id": doc_id}, {"$set": {"review_status": "none", "submitted_to": None}})
    assert await revision_repo.repoint_document(doc_id, "nope", ahead, under_review_by=LAWYER["_id"]) is False
    still = await get_documents_col().find_one({"_id": doc_id})
    assert still["current_revision_id"] == doc["current_revision_id"]


async def test_returned_quick_review_can_be_sent_back():
    doc = await v2api.create_document_v2(v2api.CreateBody(template_type="legal_notice", title="QR doc"),
                                         idempotency_key=key(), current_user=CLIENT)
    rev = await v2api.generate_revision_v2(doc["id"], v2api.GenerateBody(template_type="legal_notice", fields=FIELDS),
                                           idempotency_key=key(), current_user=CLIENT)
    await get_documents_col().update_one({"_id": doc["id"]}, {"$set": {"review_status": "returned"}})
    col = get_database()["quick_review_requests"]
    req_id = f"qr-{key()}"
    await col.insert_one({"_id": req_id, "doc_id": doc["id"], "client_id": CLIENT["_id"],
                          "lawyer_id": LAWYER["_id"], "status": "completed", "turnaround_hours": 24,
                          "closed_at": datetime.now(timezone.utc), "created_at": datetime.now(timezone.utc)})
    try:
        await v2api.submit_document(doc["id"], v2api.SubmitBody(expected_version=rev["version"],
                                                                expected_pdf_sha256=rev["pdf_sha256"],
                                                                lawyer_id=LAWYER["_id"]),
                                    idempotency_key=key(), current_user=CLIENT)
        now_doc = await get_documents_col().find_one({"_id": doc["id"]})
        assert now_doc["review_status"] == "submitted" and now_doc["submitted_to"] == LAWYER["_id"]
        assert (await col.find_one({"_id": req_id}))["status"] == "accepted"
    finally:
        await col.delete_many({"doc_id": doc["id"]})


async def test_no_resend_without_a_returned_quick_review():
    from fastapi import HTTPException
    from app.core.exceptions import ForbiddenError
    doc = await v2api.create_document_v2(v2api.CreateBody(template_type="legal_notice", title="QR doc 2"),
                                         idempotency_key=key(), current_user=CLIENT)
    rev = await v2api.generate_revision_v2(doc["id"], v2api.GenerateBody(template_type="legal_notice", fields=FIELDS),
                                           idempotency_key=key(), current_user=CLIENT)
    await get_documents_col().update_one({"_id": doc["id"]}, {"$set": {"review_status": "returned"}})
    with pytest.raises((ForbiddenError, HTTPException)):
        await v2api.submit_document(doc["id"], v2api.SubmitBody(expected_version=rev["version"],
                                                                expected_pdf_sha256=rev["pdf_sha256"],
                                                                lawyer_id=LAWYER["_id"]),
                                    idempotency_key=key(), current_user=CLIENT)
