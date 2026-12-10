"""A 6-digit code is emailed with the confirmation link (2026-12-10).

At a demo the link points at localhost, so someone reading the email on their
own phone cannot open it. The code confirms the same address from the sign-in
page instead. It is stored keyed (never plain), used once, ends with the link,
and five wrong codes end it.
"""
from datetime import datetime, timedelta, timezone

import pytest

from app.core.config import settings
from app.core.exceptions import AppValidationError


class _Users:
    def __init__(self):
        self.docs = {"u1": {"_id": "u1", "email": "sana@example.com", "email_verified": False}}

    async def find_by_email(self, email):
        return next((u for u in self.docs.values() if u["email"] == email.lower()), None)

    async def update_one(self, query, update):
        u = self.docs.get(query["_id"])
        if u and all(u.get(k) == v for k, v in query.items()):
            u.update(update.get("$set", {}))


class _Rows:
    def __init__(self):
        self.rows = []

    @staticmethod
    def _match(row, query):
        return all(row.get(k) == v for k, v in query.items())

    async def replace_one(self, query, doc, upsert=False):
        self.rows = [r for r in self.rows if r["user_id"] != query["user_id"]]
        self.rows.append({"_id": f"r{len(self.rows)}-{doc['user_id']}", **doc})

    async def find_one(self, query):
        return next((dict(r) for r in self.rows if self._match(r, query)), None)

    async def find_one_and_update(self, query, update, return_document=False):
        row = next((r for r in self.rows if self._match(r, query)), None)
        if row:
            for k, v in update.get("$inc", {}).items():
                row[k] = row.get(k, 0) + v
        return dict(row) if row else None

    async def delete_one(self, query):
        self.rows = [r for r in self.rows if not self._match(r, query)]

    async def find_one_and_delete(self, query):
        row = next((r for r in self.rows if self._match(r, query)), None)
        if row:
            self.rows.remove(row)
        return row


@pytest.fixture
def env(monkeypatch):
    from app.services import auth_service

    users, rows, sent = _Users(), _Rows(), []

    async def fake_send(email, token, code=None):
        sent.append({"email": email, "token": token, "code": code})
        return True

    monkeypatch.setattr(auth_service, "user_repo", users)
    monkeypatch.setattr(auth_service, "get_email_verification_col", lambda: rows)
    monkeypatch.setattr(auth_service, "send_verification_email", fake_send)
    monkeypatch.setattr(settings, "email_verification_required", True)
    monkeypatch.setattr(settings, "smtp_user", "configured")
    return auth_service, users, rows, sent


@pytest.mark.asyncio
async def test_the_email_carries_a_six_digit_code_stored_keyed(env):
    svc, _, rows, sent = env
    await svc.send_email_verification("sana@example.com")
    code = sent[-1]["code"]
    assert code.isdigit() and len(code) == 6
    stored = rows.rows[0]["code"]
    assert code not in stored and len(stored) == 64


@pytest.mark.asyncio
async def test_the_code_confirms_the_account_once_and_ends_the_link(env):
    svc, users, rows, sent = env
    await svc.send_email_verification("sana@example.com")
    await svc.verify_email_code("Sana@Example.com", sent[-1]["code"])
    assert users.docs["u1"]["email_verified"] is True
    assert rows.rows == []
    with pytest.raises(AppValidationError):
        await svc.verify_email(sent[-1]["token"])


@pytest.mark.asyncio
async def test_five_wrong_codes_end_it(env):
    svc, users, rows, sent = env
    await svc.send_email_verification("sana@example.com")
    right = sent[-1]["code"]
    wrong = "000000" if right != "000000" else "111111"
    for _ in range(4):
        with pytest.raises(AppValidationError, match="wrong or has expired"):
            await svc.verify_email_code("sana@example.com", wrong)
    with pytest.raises(AppValidationError, match="Too many wrong codes"):
        await svc.verify_email_code("sana@example.com", wrong)
    with pytest.raises(AppValidationError):
        await svc.verify_email_code("sana@example.com", right)
    assert users.docs["u1"]["email_verified"] is False


@pytest.mark.asyncio
async def test_an_old_code_stops_working_after_a_resend_or_24_hours(env):
    svc, users, rows, sent = env
    await svc.send_email_verification("sana@example.com")
    old = sent[-1]["code"]
    await svc.send_email_verification("sana@example.com")
    new = sent[-1]["code"]
    if old != new:
        with pytest.raises(AppValidationError):
            await svc.verify_email_code("sana@example.com", old)
    rows.rows[0]["created_at"] = datetime.now(timezone.utc) - timedelta(hours=25)
    with pytest.raises(AppValidationError):
        await svc.verify_email_code("sana@example.com", new)
    assert users.docs["u1"]["email_verified"] is False


@pytest.mark.asyncio
async def test_unknown_address_or_malformed_code_gives_the_same_answer(env):
    svc, *_ = env
    for email, code in [("nobody@example.com", "123456"), ("sana@example.com", "12ab56"),
                        ("sana@example.com", "123")]:
        with pytest.raises(AppValidationError, match="wrong or has expired"):
            await svc.verify_email_code(email, code)
