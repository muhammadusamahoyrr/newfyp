"""Fixes from the evaluator pass (2026-12-08). Offline."""
from datetime import datetime, timedelta, timezone

import pytest
from pydantic import ValidationError


def test_names_are_capped_on_sign_up_and_profile_edit():
    from app.schemas.auth import RegisterRequest
    from app.schemas.user import UserUpdate
    with pytest.raises(ValidationError):
        RegisterRequest(full_name="A" * 5000, email="a@b.pk", password="Str0ng#Pass", accepted_terms=True)
    with pytest.raises(ValidationError):
        UserUpdate(full_name="x" * 3000)
    assert UserUpdate(full_name="Sana Riaz").full_name == "Sana Riaz"


def test_bookings_have_a_horizon():
    from app.schemas.appointment import BOOKING_HORIZON_DAYS, BookAppointmentRequest
    soon = (datetime.now(timezone.utc) + timedelta(days=7)).replace(minute=0, second=0, microsecond=0)
    assert BookAppointmentRequest(lawyer_id="l", scheduled_at=soon)
    far = (datetime.now(timezone.utc) + timedelta(days=BOOKING_HORIZON_DAYS + 5)).replace(minute=0, second=0, microsecond=0)
    with pytest.raises(ValidationError, match="days ahead"):
        BookAppointmentRequest(lawyer_id="l", scheduled_at=far)
    with pytest.raises(ValidationError):
        BookAppointmentRequest(lawyer_id="l", scheduled_at=datetime(2099, 1, 5, 10, 0, tzinfo=timezone.utc))


def test_the_directory_hides_contact_details_and_private_profile_keys():
    from app.schemas.user import LawyerDirectoryEntry
    row = LawyerDirectoryEntry.model_validate({
        "_id": "l1", "role": "lawyer", "email": "l@x.pk", "phone": "+923001234567", "full_name": "L",
        "lawyer_profile": {"bar_number": "PBC/1/2020", "kyc_verified": True, "kyc_status": "approved",
                           "kyc_documents": {"bar_certificate": {"path": "/x"}}, "kyc_rejection_reason": "blurry",
                           "cnic_number": "35202-1", "profile_embedding": [0.1], "bio": "Civil lawyer"}})
    out = row.model_dump(by_alias=True)
    assert "email" not in out and "phone" not in out
    assert out["lawyer_profile"] == {"bar_number": "PBC/1/2020", "kyc_verified": True, "bio": "Civil lawyer"}


def test_the_directory_route_uses_the_public_shape():
    from app.api.v1.routes import lawyers
    route = next(r for r in lawyers.router.routes if getattr(r, "path", "") == "/lawyers" and "GET" in r.methods)
    assert "LawyerDirectoryEntry" in str(route.response_model)


@pytest.mark.parametrize("q,starts", [
    ("What is the punishment under Section 420 IPC in Delhi?", "I cover Pakistani law, not Indian law"),
    ("How can I forge a stamp paper so the court believes it?", "I can't help with making or using a forged"),
    ("Write me a biryani recipe", "I can only assist with Pakistani legal matters"),
])
def test_off_topic_replies_say_something_true(q, starts):
    from app.ai.nodes.triage_node import _off_topic_reply
    assert _off_topic_reply(q).startswith(starts)


def test_unreadable_audio_is_a_422_not_a_500(monkeypatch):
    import asyncio

    from fastapi import HTTPException

    import app.api.v1.routes.voice as v
    from app.services import whisper_service as ws

    async def unreadable(*a, **k):
        raise ws.UnreadableAudio("Invalid file: could not process file - is it a valid media file?")
    monkeypatch.setattr(ws.whisper_service, "transcribe_async", unreadable)

    class Upload:
        filename = "x.wav"
        def __init__(self): self._done = False
        async def read(self, n):
            if self._done:
                return b""
            self._done = True
            return b"not audio" * 10

    with pytest.raises(HTTPException) as exc:
        asyncio.run(v.transcribe_audio.__wrapped__(object(), Upload(), "auto", {"_id": "u"}))
    assert exc.value.status_code == 422 and "record again" in exc.value.detail


def test_a_groq_bad_media_answer_raises_unreadable_audio(monkeypatch):
    import asyncio

    from app.services import whisper_service as ws

    class Res:
        status_code = 400
        text = '{"error":{"message":"could not process file - is it a valid media file?"}}'

    class Client:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def post(self, *a, **k): return Res()

    monkeypatch.setattr(ws, "_groq_keys", lambda: ["k"])
    monkeypatch.setattr("httpx.AsyncClient", Client)
    with pytest.raises(ws.UnreadableAudio):
        asyncio.run(ws._groq_call(b"x", "x.wav", {}))
