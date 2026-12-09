"""Free/Paid templates and document share links (Module 6, 2026-12-05)."""
import secrets
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

from app.core.exceptions import AppValidationError, NotFoundError
from app.services import share_links
from app.services import template_access as ta

CLIENT = {"_id": "u-client", "role": "client"}
LAWYER = {"_id": "u-lawyer", "role": "lawyer"}


@pytest.fixture
def paid(monkeypatch):
    async def fake_plan_map(fresh=False):
        return {"bail_application": "professional", "will_deed": "firm"}
    monkeypatch.setattr(ta, "plan_map", fake_plan_map)


@pytest.fixture
def lawyer_plan(monkeypatch):
    from app.services import subscription_service
    state = {"tier": "free"}

    async def get_tier(user_id):
        return state["tier"]
    monkeypatch.setattr(subscription_service, "get_tier", get_tier)
    return state


@pytest.mark.asyncio
async def test_a_template_opens_for_a_lawyer_on_that_plan_or_higher(paid, lawyer_plan):
    assert await ta.can_use(CLIENT, "legal_notice") is True                 # Free for everyone
    # A plan gates lawyers only (2026-12-09): a client cannot buy one, so it
    # used to lock the template for every client for good.
    assert await ta.can_use(CLIENT, "bail_application") is True
    assert await ta.can_use(LAWYER, "bail_application") is False            # Free-plan lawyer
    lawyer_plan["tier"] = "professional"
    assert await ta.can_use(LAWYER, "bail_application") is True
    assert await ta.can_use(LAWYER, "will_deed") is False                   # Firm needs Firm
    lawyer_plan["tier"] = "firm"
    assert await ta.can_use(LAWYER, "will_deed") is True
    assert await ta.can_use(LAWYER, "bail_application") is True            # higher covers lower
    assert await ta.can_use(CLIENT, "will_deed") is True                     # whatever the plan
    assert await ta.can_use(CLIENT, None) is True                           # no template named


@pytest.mark.asyncio
async def test_a_locked_template_is_refused_naming_its_plan(paid, lawyer_plan):
    await ta.assert_usable(CLIENT, "will_deed")                             # clients: no plan applies
    with pytest.raises(HTTPException) as e:
        await ta.assert_usable(LAWYER, "will_deed")
    assert e.value.status_code == 403 and e.value.detail["code"] == "paid_template"
    assert e.value.detail["plan"] == "firm" and "Firm plan" in e.value.detail["message"]
    await ta.assert_usable(CLIENT, "legal_notice")


@pytest.mark.asyncio
async def test_the_catalogue_names_each_plan_and_locks_per_user(paid, lawyer_plan):
    items = lambda: [{"template_type": "bail_application"}, {"template_type": "legal_notice"}, {"template_type": "will_deed"}]
    c = {i["template_type"]: i for i in await ta.annotate(items(), CLIENT)}
    assert c["bail_application"] == {"template_type": "bail_application", "plan": "free",
                                     "plan_name": "Free", "paid": False, "locked": False}, "no plan applies to a client"
    assert c["legal_notice"]["plan_name"] == "Free" and c["legal_notice"]["locked"] is False
    lawyer_plan["tier"] = "professional"
    lw = {i["template_type"]: i for i in await ta.annotate(items(), LAWYER)}
    assert lw["bail_application"]["locked"] is False
    assert lw["will_deed"]["plan_name"] == "Firm" and lw["will_deed"]["locked"] is True


def test_rows_written_before_plan_names_read_as_professional():
    assert ta._plan_of({"paid": True}) == "professional"
    assert ta._plan_of({"paid": False}) == "free"
    assert ta._plan_of({"plan": "firm", "paid": True}) == "firm"
    assert ta._plan_of({"plan": "nonsense"}) == "free"


def test_every_route_that_makes_a_document_checks_the_template():
    import inspect
    from app.api.v1.routes import documents, documents_v2
    for fn in (documents.generate_document, documents.quick_notice,
               documents_v2.create_document_v2, documents_v2.generate_revision_v2):
        assert "assert_usable(current_user" in inspect.getsource(fn), fn.__name__


@pytest.mark.integration
async def test_admin_marks_a_template_and_it_is_audited(mongo):
    from app.db.collections import get_admin_audit_col
    from app.db.mongodb import get_database
    admin = {"_id": "ADM-" + secrets.token_hex(3)}
    saved = await get_database()["template_flags"].find_one({"_id": "legal_notice"})
    try:
        with pytest.raises(AppValidationError):
            await ta.set_paid(admin, "no_such_template", True)
        with pytest.raises(AppValidationError):
            await ta.set_plan(admin, "legal_notice", "gold")
        await ta.set_plan(admin, "legal_notice", "firm")
        assert (await ta.plan_map())["legal_notice"] == "firm"
        rows = {r["template_type"]: r for r in await ta.admin_list()}
        assert rows["legal_notice"]["plan"] == "firm" and rows["legal_notice"]["paid"] is True
        await ta.set_paid(admin, "legal_notice", True)                    # the older yes/no form
        assert (await ta.plan_map())["legal_notice"] == "professional"
        await ta.set_plan(admin, "legal_notice", "free")
        assert "legal_notice" not in await ta.plan_map()
        assert await get_admin_audit_col().count_documents({"actor_id": admin["_id"], "action": "template_plan_set"}) == 3
    finally:
        await get_database()["template_flags"].delete_one({"_id": "legal_notice"})
        if saved:
            await get_database()["template_flags"].insert_one(saved)
        await get_admin_audit_col().delete_many({"actor_id": admin["_id"]})
        await ta.plan_map(fresh=True)


@pytest.mark.integration
async def test_a_share_link_opens_one_revision_until_it_expires_or_is_revoked(mongo, monkeypatch):
    from app.db.mongodb import get_database
    from app.repositories import revision_repo
    from app.services import artifact_store
    doc_id, owner = "SHD-" + secrets.token_hex(3), "OWN-" + secrets.token_hex(3)
    rev = {"_id": "REV-" + secrets.token_hex(3), "document_id": doc_id, "status": "generated",
           "artifact_key": "k1", "version": 2}

    async def find_rev(rid):
        return rev if rid == rev["_id"] else None
    monkeypatch.setattr(revision_repo, "find_by_id", find_rev)
    monkeypatch.setattr(artifact_store, "open_final", lambda key: b"%PDF-1.4 shared" if key == "k1" else b"")
    col = get_database()["document_share_links"]
    from app.db.collections import get_documents_col, get_users_col
    await get_users_col().insert_one({"_id": owner, "role": "client", "is_active": True, "email": f"{owner.lower()}@example.com"})
    await get_documents_col().insert_one({"_id": doc_id, "client_id": owner, "schema_version": 2, "title": "probe"})
    try:
        with pytest.raises(AppValidationError):
            await share_links.create(owner, doc_id, {**rev, "status": "pending"})   # nothing to share yet
        link = await share_links.create(owner, doc_id, rev)
        assert len(link["token"]) >= 30
        stored = await col.find_one({"_id": link["id"]})
        assert link["token"] not in str(stored), "the working token must not be stored"
        assert stored["expires_at"] - stored["created_at"] == timedelta(days=7)

        data, _row = await share_links.open_link(link["token"])
        assert data == b"%PDF-1.4 shared"
        assert (await share_links.list_active(owner, doc_id))[0]["views"] == 1
        for bad in ("", "x" * 200, "not-a-real-token"):
            with pytest.raises(NotFoundError):
                await share_links.open_link(bad)

        with pytest.raises(NotFoundError):
            await share_links.revoke("someone-else", link["id"])
        await share_links.revoke(owner, link["id"])
        with pytest.raises(NotFoundError):
            await share_links.open_link(link["token"])

        old = await share_links.create(owner, doc_id, rev)
        await col.update_one({"_id": old["id"]}, {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)}})
        with pytest.raises(NotFoundError):
            await share_links.open_link(old["token"])
        assert await share_links.list_active(owner, doc_id) == []

        for _ in range(share_links.MAX_ACTIVE_PER_DOC):
            await share_links.create(owner, doc_id, rev)
        with pytest.raises(AppValidationError):
            await share_links.create(owner, doc_id, rev)
        # A deleted document (moved to the trash) and a closed or deactivated
        # owner stop every link at once (2026-12-06).
        await col.delete_many({"doc_id": doc_id})
        live = await share_links.create(owner, doc_id, rev)
        await get_users_col().update_one({"_id": owner}, {"$set": {"is_active": False}})
        with pytest.raises(NotFoundError):
            await share_links.open_link(live["token"])
        await get_users_col().update_one({"_id": owner}, {"$set": {"is_active": True, "is_closed": True}})
        with pytest.raises(NotFoundError):
            await share_links.open_link(live["token"])
        await get_users_col().update_one({"_id": owner}, {"$set": {"is_closed": False}})
        assert (await share_links.open_link(live["token"]))[0] == b"%PDF-1.4 shared"
        await get_documents_col().delete_one({"_id": doc_id})               # moved to the trash
        with pytest.raises(NotFoundError):
            await share_links.open_link(live["token"])
    finally:
        await col.delete_many({"doc_id": doc_id})
        await get_documents_col().delete_many({"_id": doc_id})
        await get_users_col().delete_many({"_id": owner})


def test_share_tokens_never_reach_the_access_log():
    import logging
    from app.core.logging import RequestIdFilter
    rec = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d',
                            ("127.0.0.1:5", "GET", "/api/v1/share/SeCrEt-Token_123", "1.1", 200), None)
    RequestIdFilter().filter(rec)
    line = rec.getMessage()
    assert "SeCrEt-Token_123" not in line and "/api/v1/share/<redacted>" in line


def test_share_routes_owner_only_and_the_public_one_is_rate_limited():
    import inspect
    from app.api.v1.routes import documents_v2, shared_documents
    assert "level != ACCESS_OWNER" in inspect.getsource(documents_v2._owned)
    for fn in (documents_v2.create_share_link, documents_v2.list_share_links, documents_v2.revoke_share_link):
        assert "await _owned(doc_id, current_user)" in inspect.getsource(fn)
    src = inspect.getsource(shared_documents)
    assert '@limiter.limit("30/minute")' in src and '"Cache-Control": "no-store"' in src and "noindex" in src
