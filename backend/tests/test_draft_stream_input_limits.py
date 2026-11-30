"""/ai/draft/stream bounds what the lawyer sends (2026-11-30).

`document` and `selection` were already capped; the instruction was not, so a
multi-megabyte instruction reached retrieval and the model. It is now checked
with the same limit /ai/research uses, BEFORE anything is called.
"""
import httpx
import pytest

from app.dependencies import get_current_user, require_lawyer
from app.main import app
from app.services.conversation_limits import MAX_CONTENT_CHARS

API = "/api/v1"


@pytest.fixture
async def client():
    lawyer = {"_id": "l1", "role": "lawyer", "is_active": True}
    app.dependency_overrides[require_lawyer] = lambda: lawyer
    app.dependency_overrides[get_current_user] = lambda: lawyer
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()


async def test_an_oversized_instruction_is_refused_before_the_model(client, monkeypatch):
    def no_model(*_a, **_k):
        raise AssertionError("the model was reached with an oversized instruction")

    monkeypatch.setattr("app.ai.llm.get_llm", no_model)
    r = await client.post(f"{API}/ai/draft/stream", json={
        "instruction": "x" * (MAX_CONTENT_CHARS + 1), "case_type": "civil"})
    assert r.status_code in (400, 422), r.text
    assert "too long" in r.text
