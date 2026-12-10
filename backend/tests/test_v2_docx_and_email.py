"""A Word copy and an email-to-self of one document revision (2026-12-10).

Owner only. The email goes to the owner's OWN registered address, never to an
address from the request, and says plainly when email is not set up.
"""
from __future__ import annotations

import io
import secrets

import pytest
from fastapi import HTTPException
from starlette.requests import Request

import app.api.v1.routes.documents_v2 as v2api
from app.core.config import settings
from app.core.rate_limit import limiter
from app.db.collections import get_document_revisions_col, get_documents_col
from app.services import artifact_store as store
from tests.test_v2_client_flow import _fake_render, enabled  # noqa: F401

pytestmark = pytest.mark.integration

CLIENT = {"_id": "v2docx-client", "role": "client", "email": "owner@test.invalid", "full_name": "Owner"}
OTHER = {"_id": "v2docx-other", "role": "client", "email": "other@test.invalid"}


@pytest.fixture(autouse=True)
async def _clean(mongo, monkeypatch):
    monkeypatch.setattr(limiter, "enabled", False)

    async def wipe():
        async for doc in get_documents_col().find({"client_id": CLIENT["_id"]}):
            await get_document_revisions_col().delete_many({"document_id": doc["_id"]})
        await get_documents_col().delete_many({"client_id": CLIENT["_id"]})
    await wipe()
    yield
    await wipe()


def _req():
    return Request({"type": "http", "method": "POST", "path": "/", "headers": [], "query_string": b"",
                    "client": ("127.0.0.1", 1)})


async def _generated(monkeypatch):
    await _fake_render(monkeypatch, b"%PDF-1.4 the notice")
    doc = await v2api.create_document_v2(
        v2api.CreateBody(template_type="legal_notice", title="A notice"),
        idempotency_key=secrets.token_urlsafe(12), current_user=CLIENT)
    rev = await v2api.generate_revision_v2(
        doc["id"], v2api.GenerateBody(fields={"notice_body": "Pay the rent of Rs 50,000 within 15 days."}),
        idempotency_key=secrets.token_urlsafe(12), current_user=CLIENT)
    return doc, rev


async def test_the_owner_gets_a_word_copy_of_the_revision_text(enabled, monkeypatch):  # noqa: F811
    import docx
    doc, rev = await _generated(monkeypatch)
    res = await v2api.revision_docx_v2(doc["id"], rev["revision_id"], current_user=CLIENT)
    assert res.media_type.endswith("wordprocessingml.document")
    assert "attachment" in res.headers["content-disposition"]
    text = "\n".join(p.text for p in docx.Document(io.BytesIO(res.body)).paragraphs)
    assert text.strip(), "the Word copy is empty"


async def test_nobody_else_gets_the_word_copy_or_the_email(enabled, monkeypatch):  # noqa: F811
    doc, rev = await _generated(monkeypatch)
    for call in (v2api.revision_docx_v2(doc["id"], rev["revision_id"], current_user=OTHER),
                 v2api.email_revision_v2(_req(), doc["id"], rev["revision_id"], current_user=OTHER)):
        with pytest.raises(HTTPException) as e:
            await call
        assert e.value.status_code in (403, 404)


async def test_the_email_goes_to_the_owners_own_address_with_the_pdf(enabled, monkeypatch):  # noqa: F811
    doc, rev = await _generated(monkeypatch)
    sent = {}

    async def _send(to, **kw):
        sent.update(to=to, **kw)
        return True
    import app.utils.email as email_mod
    monkeypatch.setattr(email_mod, "send_document_pdf_email", _send)
    out = await v2api.email_revision_v2(_req(), doc["id"], rev["revision_id"], current_user=CLIENT)
    assert sent["to"] == "owner@test.invalid"
    assert sent["pdf"] == b"%PDF-1.4 the notice"
    assert sent["filename"].endswith(".pdf")
    assert out["sent"] is True and out["to"] == "o***@test.invalid"


async def test_no_smtp_is_a_plain_503(enabled, monkeypatch):  # noqa: F811
    doc, rev = await _generated(monkeypatch)
    monkeypatch.setattr(settings, "smtp_user", "")
    with pytest.raises(HTTPException) as e:
        await v2api.email_revision_v2(_req(), doc["id"], rev["revision_id"], current_user=CLIENT)
    assert e.value.status_code == 503
    assert e.value.detail["code"] == "email_not_configured"
