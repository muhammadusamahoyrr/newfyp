"""/auth/refresh is limited PER REFRESH TOKEN, not per IP (2026-12-02).

The decorator's key falls back to the IP when the access token does not decode
(an expired one, the normal reason to refresh), and every browser request comes
through the Next proxy as 127.0.0.1: "20/minute" was one bucket for all users.
The service is a stand-in, so no database is needed.
"""
import secrets

import httpx
import pytest

from app.main import app
from app.services import auth_service

API = "/api/v1/auth/refresh"


@pytest.fixture
async def client(monkeypatch):
    async def fake_refresh(token, _bearer=None):
        return {"access_token": "a" * 24, "refresh_token": token}

    monkeypatch.setattr(auth_service, "refresh", fake_refresh)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def _refresh(client, token):
    client.cookies.set("refresh_token", token)
    try:
        return (await client.post(API)).status_code
    finally:
        client.cookies.clear()


async def test_one_session_is_limited_to_twenty_refreshes_a_minute(client):
    token = secrets.token_urlsafe(32)
    codes = [await _refresh(client, token) for _ in range(21)]
    assert codes[:20] == [200] * 20
    assert codes[20] == 429


async def test_one_busy_session_does_not_sign_everyone_else_out(client):
    busy = secrets.token_urlsafe(32)
    for _ in range(21):
        await _refresh(client, busy)
    assert await _refresh(client, secrets.token_urlsafe(32)) == 200
