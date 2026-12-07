"""Admin system settings (Module 9, 2026-12-05): each one is enforced."""
import secrets

import pytest

from app.core.exceptions import AppValidationError
from app.services import platform_settings as ps


@pytest.fixture
async def clean_settings(mongo):
    from app.db.mongodb import get_database
    col = get_database()["platform_settings"]
    saved = await col.find_one({"_id": "global"})
    await col.delete_one({"_id": "global"})
    ps._cache.update(at=0.0, value=None)
    yield
    await col.delete_one({"_id": "global"})
    if saved:
        await col.insert_one(saved)
    ps._cache.update(at=0.0, value=None)


@pytest.mark.parametrize("bad", [
    {"nope": 1}, {"client_signups_open": "yes"}, {"announcement": "x" * 301},
    {"free_chat_daily_limit": 0}, {"free_chat_daily_limit": 501}, {"free_chat_daily_limit": True},
    {"free_chat_daily_limit": "5"}, {"lawyer_auto_approve": "on"},
])
def test_a_bad_value_is_refused(bad):
    with pytest.raises(AppValidationError):
        ps._validate(bad)


def test_auto_approve_cannot_be_switched_on_in_production(monkeypatch):
    monkeypatch.setattr(ps.settings, "app_env", "production")
    with pytest.raises(AppValidationError):
        ps._validate({"lawyer_auto_approve": True})
    assert ps._validate({"lawyer_auto_approve": False}) == {"lawyer_auto_approve": False}


@pytest.mark.integration
async def test_a_change_is_applied_at_once_and_audited(clean_settings):
    from app.db.collections import get_admin_audit_col
    admin = {"_id": "ADM-" + secrets.token_hex(3), "email": "a@x.test"}
    out = await ps.update(admin, {"announcement": "  Maintenance at 10 pm  ", "client_signups_open": False})
    assert out["announcement"] == "Maintenance at 10 pm" and out["client_signups_open"] is False
    assert (await ps.public_view()) == {"announcement": "Maintenance at 10 pm", "client_signups_open": False,
                                        "lawyer_signups_open": True}
    row = await get_admin_audit_col().find_one({"actor_id": admin["_id"], "action": "platform_settings_updated"})
    try:
        assert row["detail"]["before"]["client_signups_open"] is True
        assert row["detail"]["after"]["client_signups_open"] is False
    finally:
        await get_admin_audit_col().delete_many({"actor_id": admin["_id"]})


@pytest.mark.integration
async def test_paused_signups_refuse_that_role_only(clean_settings):
    await ps.update({"_id": "a"}, {"lawyer_signups_open": False})
    await ps.assert_signups_open("client")
    with pytest.raises(AppValidationError, match="lawyer sign-ups are paused"):
        await ps.assert_signups_open("lawyer")


@pytest.mark.integration
async def test_registration_checks_the_setting_before_anything_else(clean_settings):
    from app.schemas.auth import RegisterRequest
    from app.services import auth_service
    await ps.update({"_id": "a"}, {"client_signups_open": False})
    req = RegisterRequest(full_name="New Person", email=f"new-{secrets.token_hex(3)}@example.com",
                          password="Str0ngPassw0rd!", role="client", accepted_terms=True)
    with pytest.raises(AppValidationError, match="client sign-ups are paused"):
        await auth_service.register(req)


@pytest.mark.integration
async def test_the_admin_override_decides_a_new_lawyers_kyc_state(clean_settings, monkeypatch):
    from app.services.auth_service import initial_kyc_fields
    monkeypatch.setattr(ps.settings, "lawyer_auto_approve", True)
    await ps.update({"_id": "a"}, {"lawyer_auto_approve": False})
    assert initial_kyc_fields()["kyc_verified"] is False
    await ps.update({"_id": "a"}, {"lawyer_auto_approve": None})          # back to the .env value
    assert initial_kyc_fields()["kyc_verified"] is True
    assert (await ps.admin_view())["lawyer_auto_approve_effective"] is True


@pytest.mark.integration
async def test_the_daily_chat_limit_counts_free_users_only(clean_settings, monkeypatch):
    from app.db.mongodb import get_database
    from app.services import subscription_service
    uid, paid_uid = "CHAT-" + secrets.token_hex(3), "PAID-" + secrets.token_hex(3)

    async def is_paid(user_id):
        return user_id == paid_uid
    monkeypatch.setattr(subscription_service, "is_paid", is_paid)
    try:
        assert await ps.take_chat_question(uid) is None                   # no limit set
        await ps.update({"_id": "a"}, {"free_chat_daily_limit": 2})
        assert await ps.take_chat_question(uid) is None
        assert await ps.take_chat_question(uid) is None
        refusal = await ps.take_chat_question(uid)
        assert refusal and "today's 2 free AI questions" in refusal
        assert await ps.take_chat_question(uid) is not None                # still refused, not reset
        for _ in range(4):
            assert await ps.take_chat_question(paid_uid) is None           # a paid plan is not counted
    finally:
        await get_database()["chat_daily_usage"].delete_many({"_id": {"$regex": f"^({uid}|{paid_uid}):"}})


def test_the_routes_admin_only_and_public_read():
    from app.api.v1.routes.admin import router
    from app.api.v1.routes.public_settings import router as public
    from app.dependencies import require_admin
    for r in router.routes:
        if getattr(r, "path", "").endswith("/settings"):
            assert any(d.call is require_admin for d in r.dependant.dependencies)
    assert any(getattr(r, "path", "").endswith("/settings/public") for r in public.routes)


@pytest.mark.asyncio
async def test_an_unreadable_limit_lets_the_question_through(monkeypatch):
    async def boom(fresh=False):
        raise RuntimeError("MongoDB client not initialized")
    monkeypatch.setattr(ps, "get", boom)
    assert await ps.take_chat_question("u1") is None


def test_the_limit_resets_at_the_next_pakistan_midnight():
    from datetime import datetime, timezone
    # 20:30 UTC = 01:30 PKT the next day -> resets at 19:00 UTC that day.
    assert ps.next_pkt_midnight(datetime(2026, 12, 6, 20, 30, tzinfo=timezone.utc)) == datetime(2026, 12, 7, 19, 0, tzinfo=timezone.utc)
    # 10:00 UTC = 15:00 PKT -> resets at 19:00 UTC the same day.
    assert ps.next_pkt_midnight(datetime(2026, 12, 6, 10, 0, tzinfo=timezone.utc)) == datetime(2026, 12, 6, 19, 0, tzinfo=timezone.utc)


@pytest.mark.integration
async def test_usage_reports_what_is_left_and_nothing_for_paid_or_unlimited(clean_settings, monkeypatch):
    from app.db.mongodb import get_database
    from app.services import subscription_service
    uid = "USE-" + secrets.token_hex(3)

    async def not_paid(user_id):
        return False
    monkeypatch.setattr(subscription_service, "is_paid", not_paid)
    try:
        assert (await ps.chat_usage(uid))["limit"] is None                 # no limit set
        await ps.update({"_id": "a"}, {"free_chat_daily_limit": 3})
        u = await ps.chat_usage(uid)
        assert (u["limit"], u["used"], u["remaining"]) == (3, 0, 3)
        await ps.take_chat_question(uid)
        await ps.take_chat_question(uid)
        assert (await ps.chat_usage(uid))["remaining"] == 1
        await ps.take_chat_question(uid)
        await ps.take_chat_question(uid)                                     # refused, not counted
        u = await ps.chat_usage(uid)
        assert (u["used"], u["remaining"]) == (3, 0)

        async def paid(user_id):
            return True
        monkeypatch.setattr(subscription_service, "is_paid", paid)
        assert (await ps.chat_usage(uid))["limit"] is None                 # a paid plan is not counted
    finally:
        await get_database()["chat_daily_usage"].delete_many({"_id": {"$regex": f"^{uid}:"}})


@pytest.mark.integration
async def test_a_refused_busy_question_is_given_back_and_rows_expire(clean_settings, monkeypatch):
    from app.db.mongodb import get_database
    from app.services import subscription_service

    async def not_paid(user_id):
        return False
    monkeypatch.setattr(subscription_service, "is_paid", not_paid)
    uid = "GB-" + secrets.token_hex(3)
    try:
        await ps.update({"_id": "a"}, {"free_chat_daily_limit": 1})
        assert await ps.take_chat_question(uid) is None
        assert (await ps.chat_usage(uid))["remaining"] == 0
        await ps.give_back_chat_question(uid)                      # that question was refused as busy
        assert (await ps.chat_usage(uid))["remaining"] == 1
        await ps.give_back_chat_question(uid)                      # never below zero
        assert (await ps.chat_usage(uid))["used"] == 0
        await ps.take_chat_question(uid)
        row = await get_database()["chat_daily_usage"].find_one({"_id": {"$regex": f"^{uid}:"}})
        assert row["expires_at"] > ps.next_pkt_midnight().replace(tzinfo=None) if row["expires_at"].tzinfo is None else row["expires_at"] > ps.next_pkt_midnight()
    finally:
        await get_database()["chat_daily_usage"].delete_many({"_id": {"$regex": f"^{uid}:"}})


def test_the_socket_gives_back_refused_questions_and_reads_modules_fresh():
    import inspect
    from app.websockets import chat_socket
    src = inspect.getsource(chat_socket)
    assert src.count("await platform_settings.give_back_chat_question(str(user_id))") == 2
    assert '_fresh = await get_users_col().find_one({"_id": user["_id"]}) or user' in src
    assert 'if not await _modules.is_on(_fresh, "chatbot"):' in src
