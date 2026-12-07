"""Profile date of birth and gender (Module 1, 2026-12-05).

They are personal: the signed-in user sees and edits their own, and nothing
else that returns a profile (the public lawyer directory, admin lists)
carries them.
"""
from datetime import date, datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

from app.schemas.user import MyProfileResponse, UserProfileResponse, UserUpdate


def test_a_real_birth_date_and_a_listed_gender_are_accepted():
    u = UserUpdate(date_of_birth="1990-05-17", gender="female")
    assert u.date_of_birth == date(1990, 5, 17)
    assert u.gender == "female"
    for g in ("male", "female", "other", "prefer_not_to_say"):
        assert UserUpdate(gender=g).gender == g


@pytest.mark.parametrize("bad", [
    (datetime.now(timezone.utc).date() + timedelta(days=1)).isoformat(),   # tomorrow
    "1899-12-31",
    "1990-02-30",
    "not a date",
])
def test_an_impossible_birth_date_is_refused(bad):
    with pytest.raises(ValidationError):
        UserUpdate(date_of_birth=bad)


def test_an_unlisted_gender_is_refused():
    with pytest.raises(ValidationError):
        UserUpdate(gender="unknown")


def test_only_the_owners_profile_model_carries_them():
    user = {"_id": "u1", "role": "lawyer", "full_name": "A", "date_of_birth": "1990-05-17", "gender": "male"}
    public = UserProfileResponse.model_validate(user).model_dump()
    assert "date_of_birth" not in public and "gender" not in public
    mine = MyProfileResponse.model_validate(user).model_dump()
    assert mine["date_of_birth"] == "1990-05-17" and mine["gender"] == "male"


def test_the_me_routes_use_the_owner_model_and_the_directory_does_not():
    from app.api.v1.routes import lawyers, users
    me = {r.path + ":" + ",".join(sorted(r.methods)): r.response_model for r in users.router.routes if r.path.endswith("/me")}
    assert set(me.values()) == {MyProfileResponse}, me
    directory = next(r for r in lawyers.router.routes if r.path in ("/lawyers", "") and "GET" in r.methods)
    assert "MyProfileResponse" not in str(directory.response_model)


@pytest.mark.asyncio
async def test_the_birth_date_is_stored_as_plain_text(monkeypatch):
    from app.api.v1.routes import users
    seen = {}

    async def fake_update(user_id, updates):
        seen.update(updates)
        return {"_id": user_id, "role": "client", **updates}
    monkeypatch.setattr(users.user_service, "update_profile", fake_update)
    out = await users.update_me(UserUpdate(date_of_birth="2001-01-09", gender="other"), current_user={"_id": "u1"})
    assert seen["date_of_birth"] == "2001-01-09"      # text, not a date object Mongo cannot store
    assert seen["gender"] == "other"
    assert out["date_of_birth"] == "2001-01-09"


def test_a_validator_error_answers_422_with_its_reason_not_500():
    """The global handler returned pydantic's ctx (a ValueError object) and
    failed to serialise it: every field_validator failure became a 500."""
    from fastapi import FastAPI
    from fastapi.exceptions import RequestValidationError
    from fastapi.testclient import TestClient
    from app.core.exceptions import validation_exception_handler
    app = FastAPI()
    app.add_exception_handler(RequestValidationError, validation_exception_handler)

    @app.patch("/me")
    async def me(body: UserUpdate):
        return {"ok": True}
    r = TestClient(app).patch("/me", json={"date_of_birth": "2999-01-01"})
    assert r.status_code == 422
    assert "cannot be in the future" in r.text


@pytest.mark.integration
async def test_closing_an_account_erases_dob_gender_and_stops_reminders_and_links(mongo):
    import secrets
    from datetime import datetime, timedelta, timezone
    from app.db.collections import get_users_col
    from app.db.mongodb import get_database
    from app.services import user_service
    uid = "CLS-" + secrets.token_hex(3)
    await get_users_col().insert_one({"_id": uid, "role": "client", "email": f"{uid}@example.com", "full_name": "To Close",
                                      "is_active": True, "date_of_birth": "1990-01-01", "gender": "female",
                                      "notification_prefs": {"muted": ["payment"]}, "password_hash": "x"})
    db = get_database()
    soon = datetime.now(timezone.utc) + timedelta(days=1)
    await db["reminders"].insert_one({"_id": uid + "-r", "user_id": uid, "title": "t", "remind_at": soon, "status": "pending"})
    await db["document_share_links"].insert_one({"_id": uid + "-l", "owner_id": uid, "doc_id": "d", "token_hash": uid,
                                                 "revoked_at": None, "expires_at": soon, "created_at": soon, "revision_id": "r"})
    try:
        await user_service._close_account_record(await get_users_col().find_one({"_id": uid}), reason="test")
        u = await get_users_col().find_one({"_id": uid})
        assert "date_of_birth" not in u and "gender" not in u and "notification_prefs" not in u
        assert (await db["reminders"].find_one({"_id": uid + "-r"}))["status"] == "cancelled"
        assert (await db["document_share_links"].find_one({"_id": uid + "-l"}))["revoked_at"] is not None
    finally:
        await get_users_col().delete_many({"_id": uid})
        await db["reminders"].delete_many({"user_id": uid})
        await db["document_share_links"].delete_many({"owner_id": uid})
