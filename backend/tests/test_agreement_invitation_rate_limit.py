"""The invitation routes are limited PER INVITATION, not per IP (2026-11-30).

Every browser request reaches the API through the Next proxy as 127.0.0.1, so
the old IP-keyed "20/hour" was one bucket shared by every invited signer: one
busy signer (or one script) locked all of them out. The real limit is now keyed
on the token's hash. The service is a stand-in, so no database is needed.
"""
import secrets

import httpx
import pytest

from app.main import app
from app.services import agreement_service

API = "/api/v1/agreements"


@pytest.fixture
async def client(monkeypatch):
    async def fake_view(token):
        return {"id": "a1", "token_seen": len(token)}

    monkeypatch.setattr(agreement_service, "agreement_by_invitation", fake_view)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


def _token() -> str:
    return secrets.token_urlsafe(32)


async def test_one_invitation_is_limited_to_twenty_views_an_hour(client):
    token = _token()
    codes = [(await client.post(f"{API}/invitation/view", json={"token": token})).status_code
             for _ in range(21)]
    assert codes[:20] == [200] * 20
    assert codes[20] == 429


async def test_one_busy_invitation_does_not_lock_out_another(client):
    """The point of the change: with an IP-keyed limit the 21st request from
    ANY signer was refused, because everyone shares 127.0.0.1."""
    busy = _token()
    for _ in range(21):
        await client.post(f"{API}/invitation/view", json={"token": busy})

    other = await client.post(f"{API}/invitation/view", json={"token": _token()})
    assert other.status_code == 200
