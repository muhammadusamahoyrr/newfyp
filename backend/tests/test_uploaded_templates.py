"""Admin-uploaded templates and template visibility (2026-12-08)."""
from __future__ import annotations

import io
import secrets
import zipfile

import pytest
from fastapi import HTTPException

from app.core.exceptions import AppValidationError, NotFoundError
from app.services import uploaded_templates as up


def _docx(paragraphs, *, table=None) -> bytes:
    """A real .docx made with python-docx. paragraphs: list of
    (text_runs, align) where text_runs is a list of (text, bold)."""
    import docx
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    d = docx.Document()
    for runs, align in paragraphs:
        p = d.add_paragraph()
        for text, bold in runs:
            r = p.add_run(text)
            r.bold = bold
        if align == "center":
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    if table:
        t = d.add_table(rows=len(table), cols=len(table[0]))
        for i, row in enumerate(table):
            for j, cell in enumerate(row):
                t.cell(i, j).text = cell
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


LEASE = _docx([
    ([("SHOP LEASE AGREEMENT", True)], "center"),
    ([("This agreement is made at Lahore on [Date] between [Landlord name] and ", False),
      ("[Tenant", True), (" name]", False), (".", False)], None),
    ([("The monthly rent is Rs [Monthly rent], see PLD [2019] SC 12.", False)], None),
], table=[["Party", "Signature"], ["[Tenant name]", ""]])


# ── reading a Word file ──────────────────────────────────────────────────────

def test_a_docx_is_read_into_clean_html_with_its_fields():
    html = up.parse_docx(LEASE)
    assert '<p style="text-align:center"><strong>SHOP LEASE AGREEMENT</strong></p>' in html
    assert "[Tenant name]" in html, "a field split across runs stays one piece"
    assert "<table>" in html and "<td>" in html
    keys = [f["key"] for f in up.fields_in(html)]
    assert keys == ["date", "landlord_name", "tenant_name", "monthly_rent"], keys
    assert "2019" not in " ".join(keys), "[2019] is a citation, not a field"


@pytest.mark.parametrize("data, msg", [
    (b"", "empty"),
    (b"not a zip at all", "not a Word"),
    (b"x" * (up.MAX_FILE_BYTES + 1), "larger than 5 MB"),
], ids=["empty", "not-zip", "too-big"])
def test_junk_is_refused(data, msg):
    with pytest.raises(AppValidationError, match=msg):
        up.parse_docx(data)


def test_a_zip_that_is_not_a_word_file_is_refused():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("hello.txt", "hi")
    with pytest.raises(AppValidationError, match="not a Word"):
        up.parse_docx(buf.getvalue())


def test_script_in_the_text_is_neutralised():
    html = up.clean_html('<p onclick="x()">Hi <script>alert(1)</script><img src=x onerror=y></p>')
    assert "script" not in html and "onclick" not in html and "onerror" not in html and "<img" not in html


def test_tokens_round_trip_and_fill():
    html = up.parse_docx(LEASE)
    fields = up.fields_in(html)
    tok = up.token_html(html, fields)
    assert "[[TENANT_NAME]]" in tok and "[[MONTHLY_RENT]]" in tok and "[2019]" in tok
    filled = up.fill_tokens(tok, {"tenant_name": "Bilal <b>Raza</b>", "monthly_rent": ""}, fields)
    assert "Bilal &lt;b&gt;Raza&lt;/b&gt;" in filled, "values are escaped"
    assert "[[MONTHLY_RENT]]" in filled, "an empty value stays a placeholder the workspace fills"


def test_role_sees():
    assert up.role_sees("client", "clients") and not up.role_sees("lawyer", "clients")
    assert up.role_sees("lawyer", "lawyers") and not up.role_sees("client", "lawyers")
    assert up.role_sees("client", "both") and up.role_sees("lawyer", "both")
    assert not up.role_sees("client", "hidden") and not up.role_sees("lawyer", "hidden")
    assert not up.role_sees("admin", "both")


# ── records, visibility and drafting (integration) ───────────────────────────

ADMIN = {"_id": "ut-admin", "role": "admin", "full_name": "Demo Admin"}
CLIENT = {"_id": "ut-client", "role": "client", "full_name": "Ut Client"}
LAWYER = {"_id": "ut-lawyer", "role": "lawyer", "full_name": "Ut Lawyer"}


@pytest.fixture
async def world(mongo, monkeypatch, tmp_path):
    from app.core.config import settings
    from app.db.collections import get_document_revisions_col, get_documents_col
    from app.db.mongodb import get_database
    from app.services import artifact_store as store
    from app.services import template_access
    monkeypatch.setattr(settings, "documents_v2", True)
    monkeypatch.setattr(settings, "upload_root", str(tmp_path))
    store.ensure_dirs()
    db = get_database()

    async def wipe():
        await db["uploaded_templates"].delete_many({"created_by": ADMIN["_id"]})
        await db["template_flags"].delete_many({"updated_by": ADMIN["_id"]})
        async for d in get_documents_col().find({"client_id": {"$in": [CLIENT["_id"], LAWYER["_id"]]}}):
            await get_document_revisions_col().delete_many({"document_id": d["_id"]})
        await get_documents_col().delete_many({"client_id": {"$in": [CLIENT["_id"], LAWYER["_id"]]}})
    await wipe()
    template_access._aud_cache.update(at=0.0, aud=None)
    yield
    await wipe()
    template_access._aud_cache.update(at=0.0, aud=None)


async def _make(audience="clients", plan="free"):
    return await up.create(ADMIN, label="Shop lease agreement (Lahore)", category="Property",
                           audience=audience, plan=plan, body_html=up.parse_docx(LEASE), filename="lease.docx")


async def test_create_validates_and_starts_where_asked(world):
    with pytest.raises(AppValidationError, match="name"):
        await up.create(ADMIN, label="ab", category="Property", audience="hidden", plan="free", body_html="<p>x</p>")
    with pytest.raises(AppValidationError, match="Shown to"):
        await up.create(ADMIN, label="Lease", category="Property", audience="everyone", plan="free", body_html="<p>x</p>")
    with pytest.raises(AppValidationError, match="category"):
        await up.create(ADMIN, label="Lease", category="Space", audience="hidden", plan="free", body_html="<p>x</p>")
    t = await _make("hidden")
    assert t["template_type"].startswith("up_") and t["audience"] == "hidden"
    assert [f["key"] for f in t["fields"]] == ["date", "landlord_name", "tenant_name", "monthly_rent"]


async def test_who_sees_an_uploaded_template(world):
    t = await _make("hidden")
    tid = t["template_type"]
    assert await up.visible_for(CLIENT) == [] and await up.visible_for(LAWYER) == []
    for aud, c, l in (("clients", True, False), ("lawyers", False, True), ("both", True, True)):
        await up.update(ADMIN, tid, {"audience": aud})
        assert any(x["template_type"] == tid for x in await up.visible_for(CLIENT)) is c, aud
        assert any(x["template_type"] == tid for x in await up.visible_for(LAWYER)) is l, aud
    await up.remove(ADMIN, tid)
    assert await up.visible_for(CLIENT) == []
    with pytest.raises(NotFoundError):
        await up.get_visible(CLIENT, tid)


async def test_the_client_catalogue_lists_it_and_its_text_has_tokens(world):
    from app.api.v1.routes import documents as droutes
    t = await _make("clients")
    items = await droutes.list_templates(current_user=CLIENT)
    row = next(i for i in items if i["template_type"] == t["template_type"])
    assert row["uploaded"] is True and row["fields"] == ["date", "landlord_name", "tenant_name", "monthly_rent"]
    text = await droutes.template_text(t["template_type"], current_user=CLIENT)
    assert "[[TENANT_NAME]]" in text["text_html"]
    with pytest.raises(NotFoundError):
        await droutes.template_text(t["template_type"], current_user=LAWYER)


async def test_a_built_in_hidden_by_the_admin_is_not_listed_or_drafted(world):
    import app.api.v1.routes.documents_v2 as v2api
    from app.api.v1.routes import documents as droutes
    from app.services import template_access
    await template_access.set_audience(ADMIN, "legal_notice", "hidden")
    items = await droutes.list_templates(current_user=CLIENT)
    assert "legal_notice" not in {i["template_type"] for i in items}
    with pytest.raises(NotFoundError):
        await droutes.template_text("legal_notice", current_user=CLIENT)
    with pytest.raises(HTTPException) as e:
        await v2api.create_document_v2(v2api.CreateBody(template_type="legal_notice", title="x"),
                                       idempotency_key=secrets.token_urlsafe(12), current_user=CLIENT)
    assert e.value.status_code == 404
    with pytest.raises(AppValidationError, match="only as a PDF"):
        await template_access.set_audience(ADMIN, "wasiyyat_nama", "lawyers")
    await template_access.set_audience(ADMIN, "legal_notice", "clients")
    items = await droutes.list_templates(current_user=CLIENT)
    assert "legal_notice" in {i["template_type"] for i in items}


async def test_drafting_from_it_makes_an_uploaded_document_with_the_details(world):
    import app.api.v1.routes.documents_v2 as v2api
    from app.db.collections import get_document_revisions_col
    t = await _make("clients")
    k = secrets.token_urlsafe(12)
    body = v2api.UploadedDraftBody(fields={"tenant_name": "Bilal Raza", "monthly_rent": "45,000", "nope": "x"})
    doc = await v2api.draft_from_uploaded_template(t["template_type"], body, idempotency_key=k, current_user=CLIENT)
    assert doc["template_type"] == "uploaded_document"
    rev = await get_document_revisions_col().find_one({"document_id": doc["id"]})
    assert rev["status"] == "generated"
    assert "Bilal Raza" in rev["fields"]["body_html"] and "45,000" in rev["fields"]["body_html"]
    assert "[[LANDLORD_NAME]]" in rev["fields"]["body_html"], "an unfilled field stays a placeholder"
    assert rev["fields"]["source_template"] == t["template_type"]
    again = await v2api.draft_from_uploaded_template(t["template_type"], body, idempotency_key=k, current_user=CLIENT)
    assert again["id"] == doc["id"], "a retry with the same key is the same document"


async def test_a_role_not_shown_it_cannot_draft_and_the_plan_applies(world):
    import app.api.v1.routes.documents_v2 as v2api
    t = await _make("lawyers")
    with pytest.raises(NotFoundError):
        await v2api.draft_from_uploaded_template(t["template_type"], v2api.UploadedDraftBody(),
                                                 idempotency_key=secrets.token_urlsafe(12), current_user=CLIENT)
    await up.update(ADMIN, t["template_type"], {"audience": "both", "plan": "firm"})
    # A plan gates lawyers only (2026-12-09): the client still drafts it.
    doc = await v2api.draft_from_uploaded_template(t["template_type"], v2api.UploadedDraftBody(),
                                                   idempotency_key=secrets.token_urlsafe(12), current_user=CLIENT)
    assert doc["template_type"] == "uploaded_document"
    from app.api.v1.routes import documents as droutes
    assert (await droutes.template_text(t["template_type"], current_user=CLIENT))["text_html"]
    # ... and a Free-plan lawyer does not: neither the draft nor the text.
    with pytest.raises(HTTPException) as e:
        await droutes.template_text(t["template_type"], current_user=LAWYER)
    assert e.value.status_code == 403, "a locked template's text is not handed out"


async def test_lawyers_list_returns_the_text_unless_locked(world):
    from app.api.v1.routes import documents as droutes
    t = await _make("lawyers")
    out = await droutes.list_uploaded_templates(current_user=LAWYER)
    row = next(i for i in out["items"] if i["id"] == t["template_type"])
    assert "[Tenant name]" in row["body_html"] and row["locked"] is False
    await up.update(ADMIN, t["template_type"], {"plan": "firm"})
    row = next(i for i in (await droutes.list_uploaded_templates(current_user=LAWYER))["items"] if i["id"] == t["template_type"])
    assert row["locked"] is True and row["body_html"] is None


async def test_admin_list_shows_uploaded_first_then_built_ins(world):
    from app.services import template_access
    t = await _make("hidden")
    rows = await template_access.admin_list()
    assert rows[0]["template_type"] == t["template_type"] and rows[0]["source"] == "uploaded"
    built = [r for r in rows if r["source"] == "built-in"]
    assert len(built) == 20 and all(r["audience"] in ("clients", "hidden") for r in built)
