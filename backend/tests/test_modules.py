"""Sidebar modules the admin turns on/off (2026-12-06)."""
import inspect
import secrets

import pytest
from fastapi import HTTPException

from app.core.exceptions import AppValidationError
from app.services import modules as m
from app.services import platform_settings as ps


@pytest.fixture
async def clean(mongo):
    from app.db.mongodb import get_database
    col = get_database()["platform_settings"]
    saved = await col.find_one({"_id": "global"})
    await col.update_one({"_id": "global"}, {"$unset": {"modules": ""}}, upsert=True)
    ps._mod_cache.update(at=0.0, value=None)
    yield
    await col.delete_one({"_id": "global"})
    if saved:
        await col.insert_one(saved)
    ps._mod_cache.update(at=0.0, value=None)


def test_effective_value_is_override_then_role_default():
    defaults = {"client": {k: True for k in m.KEYS["client"]}, "lawyer": {k: True for k in m.KEYS["lawyer"]}}
    defaults["client"]["chatbot"] = False
    eff = m._effective("client", defaults, {"agreements": False, "chatbot": True, "junk": False})
    assert eff["chatbot"] is True            # the user's override beats the role default
    assert eff["agreements"] is False        # an override can turn one off for one user
    assert eff["intake"] is True
    assert "junk" not in eff
    assert m._effective("admin", defaults, {}) == {}


@pytest.mark.integration
async def test_role_defaults_and_user_overrides_end_to_end(clean):
    from app.db.collections import get_admin_audit_col, get_users_col
    admin = {"_id": "ADM-" + secrets.token_hex(3)}
    c1, c2 = "MODC-" + secrets.token_hex(3), "MODD-" + secrets.token_hex(3)
    lw = "MODL-" + secrets.token_hex(3)
    await get_users_col().insert_many([{"_id": u, "role": r, "email": f"{u.lower()}@example.com"} for u, r in ((c1, "client"), (c2, "client"), (lw, "lawyer"))])
    try:
        assert all((await m.for_user({"role": "client"})).values())          # everything on by default
        with pytest.raises(AppValidationError):
            await m.set_role_default(admin, "client", "nope", False)
        with pytest.raises(AppValidationError):
            await m.set_role_default(admin, "client", "chatbot", "off")
        view = await m.set_role_default(admin, "client", "chatbot", False)
        assert next(x for x in view["client"] if x["key"] == "chatbot")["on"] is False
        assert next(x for x in view["lawyer"] if x["key"] == "ai-legal")["on"] is True   # lawyers untouched

        c1doc = await get_users_col().find_one({"_id": c1})
        assert await m.is_on(c1doc, "chatbot") is False
        # One client gets it back, the other stays off.
        out = await m.set_user_override(admin, c1, "chatbot", True)
        assert next(x for x in out["modules"] if x["key"] == "chatbot") == {
            "key": "chatbot", "label": "AI Chat", "default": False, "override": True, "on": True}
        assert await m.is_on(await get_users_col().find_one({"_id": c1}), "chatbot") is True
        assert await m.is_on(await get_users_col().find_one({"_id": c2}), "chatbot") is False
        # null = follow the default again
        await m.set_user_override(admin, c1, "chatbot", None)
        assert await m.is_on(await get_users_col().find_one({"_id": c1}), "chatbot") is False
        with pytest.raises(AppValidationError):
            await m.set_user_override(admin, lw, "chatbot", False)          # not a lawyer module
        assert await m.is_on(await get_users_col().find_one({"_id": lw}), "intake") is True  # not theirs: never blocked
        assert await get_admin_audit_col().count_documents({"actor_id": admin["_id"]}) == 3
    finally:
        await get_users_col().delete_many({"_id": {"$in": [c1, c2, lw]}})
        await get_admin_audit_col().delete_many({"actor_id": admin["_id"]})


@pytest.mark.asyncio
async def test_the_guard_refuses_an_off_module_and_lets_signed_out_calls_through(monkeypatch):
    from app import dependencies
    from fastapi.security import HTTPAuthorizationCredentials

    async def fake_user(request, credentials):
        return {"_id": "u1", "role": "client", "module_overrides": {"agreements": False}}

    async def defaults():
        return {"client": {k: True for k in m.KEYS["client"]}, "lawyer": {k: True for k in m.KEYS["lawyer"]}}
    monkeypatch.setattr(dependencies, "get_current_user", fake_user)
    monkeypatch.setattr(m, "role_defaults", defaults)
    guard = m.module_guard("agreements")
    await guard(request=None, credentials=None)                               # signed out: route decides
    with pytest.raises(HTTPException) as e:
        await guard(request=None, credentials=HTTPAuthorizationCredentials(scheme="Bearer", credentials="t"))
    assert e.value.status_code == 403 and e.value.detail["code"] == "module_off"
    await m.module_guard("intake")(request=None, credentials=HTTPAuthorizationCredentials(scheme="Bearer", credentials="t"))


@pytest.mark.asyncio
async def test_unreadable_settings_keep_modules_on(monkeypatch):
    async def boom():
        raise RuntimeError("db down")
    monkeypatch.setattr(m, "role_defaults", boom)
    assert await m.is_on({"role": "client"}, "chatbot") is True


def test_the_server_refuses_the_modules_that_own_their_api():
    from app.api.v1.routes import agreements, ai, causelist, intake
    for router, key in ((intake.router, "intake"), (causelist.router, "causelist"), (agreements.router, "agreements")):
        names = [inspect.getclosurevars(d.dependency).nonlocals.get("key") for d in router.dependencies]
        assert key in names, f"{key} router is not guarded"
    research = next(r for r in ai.router.routes if getattr(r, "path", "").endswith("/research"))
    assert any(inspect.getclosurevars(d.call).nonlocals.get("key") == "ai-legal" for d in research.dependant.dependencies)
    from app.websockets import chat_socket
    # Read fresh per question (an admin may turn AI Chat off mid-session).
    assert 'if not await _modules.is_on(_fresh, "chatbot"):' in inspect.getsource(chat_socket)


@pytest.mark.integration
async def test_admin_users_list_carries_each_users_modules_off(clean):
    """The Users table's Sidebar column (2026-12-06) shows, per row, which
    modules that client or lawyer cannot open: role default, then override."""
    from app.db.collections import get_users_col
    from app.services import admin_service
    tag = "SIDECOL" + secrets.token_hex(3)
    admin = {"_id": "ADM-" + secrets.token_hex(3)}
    c1, c2, lw, ad = (f"{tag}-{x}" for x in ("c1", "c2", "lw", "ad"))
    await get_users_col().insert_many([
        {"_id": c1, "role": "client", "full_name": tag + " one", "email": f"{c1.lower()}@example.com"},
        {"_id": c2, "role": "client", "full_name": tag + " two", "email": f"{c2.lower()}@example.com", "module_overrides": {"agreements": False}},
        {"_id": lw, "role": "lawyer", "full_name": tag + " law", "email": f"{lw.lower()}@example.com", "module_overrides": {"vault": False}},
        {"_id": ad, "role": "admin", "full_name": tag + " adm", "email": f"{ad.lower()}@example.com"},
    ])
    try:
        await m.set_role_default(admin, "client", "chatbot", False)
        rows = {u["_id"]: u for u in (await admin_service.list_users(1, 50, None, tag))["items"]}
        assert rows[c1]["modules_off"] == ["chatbot"]
        assert rows[c2]["modules_off"] == ["chatbot", "agreements"]       # in the sidebar's order
        assert rows[lw]["modules_off"] == ["vault"]                       # the client default does not reach lawyers
        assert "modules_off" not in rows[ad]                              # admins have no modules
        from app.api.v1.routes.admin import AdminUserListItem
        assert AdminUserListItem.model_validate({**rows[c2], "id": c2}).modules_off == ["chatbot", "agreements"]
    finally:
        await get_users_col().delete_many({"_id": {"$in": [c1, c2, lw, ad]}})
        from app.db.collections import get_admin_audit_col
        await get_admin_audit_col().delete_many({"actor_id": admin["_id"]})
