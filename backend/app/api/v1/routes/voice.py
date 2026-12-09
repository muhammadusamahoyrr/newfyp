from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field

from app.core.rate_limit import limiter
from app.dependencies import get_current_user
from app.services.whisper_service import UnreadableAudio, whisper_service

router = APIRouter(prefix="/voice", tags=["voice"])

MAX_BYTES = 10 * 1024 * 1024  # 10 MB — matches frontend WAV limit for 2-min recording


class TranscriptionResult(BaseModel):
    transcript: str
    language: str
    language_name: str
    # Detection confidence; null when the client chose the language.
    language_probability: float | None = None


@router.post("/transcribe", response_model=TranscriptionResult)
@limiter.limit("10/minute")
async def transcribe_audio(
    request: Request,
    audio: UploadFile = File(...),
    # "ur" / "en" = the client's choice; "auto" = Urdu vs English detection.
    language: Literal["ur", "en", "auto"] = Form("auto"),
    current_user: dict = Depends(get_current_user),
):
    # Bounded read: `await audio.read()` buffered the whole body before the
    # size check, so a huge upload was held in memory just to be refused.
    chunks, total = [], 0
    while True:
        chunk = await audio.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_BYTES:
            raise HTTPException(status_code=413, detail="Audio too large. Maximum 10 MB.")
        chunks.append(chunk)
    content = b"".join(chunks)
    if not content:
        raise HTTPException(status_code=400, detail="Empty audio file.")
    if len(content) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Audio too large. Maximum 10 MB.")

    try:
        # Queued: _alock in the service serialises CPU inference across concurrent requests
        result = await whisper_service.transcribe_async(content, audio.filename or "audio.wav", language)
    except UnreadableAudio:
        raise HTTPException(status_code=422, detail="This recording could not be read. Please record again.")
    except Exception:
        raise HTTPException(status_code=500, detail="Transcription failed. Please try again.")

    return result


class RomanizeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)


class RomanizeResult(BaseModel):
    text: str
    changed: bool


@router.post("/romanize", response_model=RomanizeResult)
@limiter.limit("20/minute")
async def romanize_text(
    request: Request,
    body: RomanizeRequest,
    current_user: dict = Depends(get_current_user),
):
    """Write an Urdu-script transcript in Roman Urdu (letters only; see
    services/romanize.py). A failure says so; the caller keeps the Urdu."""
    from app.services import romanize
    if not romanize.has_urdu_script(body.text):
        return {"text": body.text, "changed": False}
    try:
        out = await romanize.to_roman(body.text)
    except Exception:
        raise HTTPException(status_code=503, detail="Could not write this in Roman Urdu right now. The Urdu text is kept.")
    return {"text": out, "changed": out != body.text}
