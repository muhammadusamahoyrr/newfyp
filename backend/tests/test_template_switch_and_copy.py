"""Switching a template to the other side, and Copy (2026-12-09)."""
from __future__ import annotations

import secrets

import pytest

from app.core.exceptions import AppValidationError, NotFoundError
from app.services import lawyer_library as lib
from app.services import template_access
from app.services import uploaded_templates as up

ADMIN = {"_id": "sw-admin", "role": "admin", "full_name": "Demo Admin"}
CLIENT = {"_id": "sw-client", "role": "client"}
LAWYER = {"_id": "sw-lawyer", "role": "lawyer"}


@pytest.fixture
async def world(mongo, monkeypatch, tmp_path):
    from app.core.config import settings
    from app.db.collections import get_document_revisions_col, get_documents_col
    from app.db.mongodb import get_database
    from app.services import artifact_store as store
    monkeypatch.setattr(settings, "documents_v2", True)
    monkeypatch.setattr(settings, "upload_root", str(tmp_path))
    store.ensure_dirs()
    db = get_database()

    async def wipe():
        await db["uploaded_templates"].delete_many({"created_by": ADMIN["_id"]})
        await db["template_flags"].delete_many({"updated_by": ADMIN["_id"]})
        async for d in get_documents_col().find({"client_id": CLIENT["_id"]}):
            await get_document_revisions_col().delete_many({"document_id": d["_id"]})
        await get_documents_col().delete_many({"client_id": CLIENT["_id"]})
    await wipe()
    template_access._aud_cache.update(at=0.0, aud=None)
    template_access._cache.update(at=0.0, plans=None)
    yield
    await wipe()
    template_access._aud_cache.update(at=0.0, aud=None)


async def test_a_lawyer_template_switched_to_clients_is_drafted_by_a_client(world):
    import app.api.v1.routes.documents_v2 as v2api
    from app.api.v1.routes import documents as droutes
    assert not any(i["template_type"] == "lib_1" for i in await droutes.list_templates(current_user=CLIENT))
    await lib.set_flag(ADMIN, "lib_1", audience="clients")
    row = next(i for i in await droutes.list_templates(current_user=CLIENT) if i["template_type"] == "lib_1")
    assert row["uploaded"] is True and row["fields"], "listed for clients with its [Fields]"
    assert "lawyers' templates" in row["description"]
    assert "[[" in (await droutes.template_text("lib_1", current_user=CLIENT))["text_html"]
    assert 1 not in {o["id"] for o in await lib.for_lawyer(LAWYER)}, "clients only: gone from lawyers"
    doc = await v2api.draft_from_uploaded_template("lib_1", v2api.UploadedDraftBody(),
                                                   idempotency_key=secrets.token_urlsafe(12), current_user=CLIENT)
    assert doc["template_type"] == "uploaded_document"
    await lib.set_flag(ADMIN, "lib_1", audience="both")
    assert 1 in {o["id"] for o in await lib.for_lawyer(LAWYER)}, "both: back for lawyers too"


async def test_a_client_template_switched_to_lawyers_reaches_legal_drafting(world):
    from app.api.v1.routes import documents as droutes
    await template_access.set_audience(ADMIN, "legal_notice", "lawyers")
    items = (await droutes.list_uploaded_templates(current_user=LAWYER))["items"]
    row = next(i for i in items if i["id"] == "reg_legal_notice")
    assert row["source"] == "built-in" and "[Sender name]" in row["body_html"]
    clients = {i["template_type"] for i in await droutes.list_templates(current_user=CLIENT)}
    assert "legal_notice" not in clients, "lawyers only: gone from clients"
    await template_access.set_audience(ADMIN, "legal_notice", "both")
    clients = {i["template_type"] for i in await droutes.list_templates(current_user=CLIENT)}
    assert "legal_notice" in clients
    with pytest.raises(NotFoundError):
        await up.get_visible(CLIENT, "reg_legal_notice")


async def test_a_pdf_only_template_cannot_go_to_lawyers_or_be_copied(world):
    with pytest.raises(AppValidationError, match="only as a PDF"):
        await template_access.set_audience(ADMIN, "wasiyyat_nama", "both")
    with pytest.raises(AppValidationError, match="no text to copy"):
        await up.copy_from(ADMIN, "wasiyyat_nama")
    rows = {r["template_type"]: r for r in await template_access.admin_list()}
    assert rows["wasiyyat_nama"]["allowed"] == ["clients", "hidden"] and rows["wasiyyat_nama"]["copyable"] is False
    assert rows["legal_notice"]["copyable"] is True and "lawyers" in rows["legal_notice"]["allowed"]
    assert rows["lib_1"]["allowed"] == ["clients", "lawyers", "both", "hidden"]


@pytest.mark.parametrize("source", ["legal_notice", "lib_1"])
async def test_copy_makes_a_hidden_uploaded_copy(world, source):
    c = await up.copy_from(ADMIN, source)
    assert c["template_type"].startswith("up_") and c["label"].startswith("Copy of ")
    assert c["audience"] == "hidden" and c["fields"], "same text, same fields, hidden"
    again = await up.copy_from(ADMIN, c["template_type"])
    assert again["label"].startswith("Copy of Copy of")
