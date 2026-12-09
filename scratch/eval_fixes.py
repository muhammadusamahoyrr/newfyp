import re


def edit(path, pairs):
    s = open(path, encoding="utf-8").read()
    for a, b in pairs:
        assert s.count(a) == 1, (path, s.count(a), a[:80])
        s = s.replace(a, b, 1)
    open(path, "w", encoding="utf-8").write(s)


B = "app/"

# 1. Name length: profile edit and sign-up.
edit(B + "schemas/user.py", [
    ('''    full_name: str | None = None
    phone: str | None = None
    province: Province | None = None''', '''    # Capped (2026-12-08): a 3,000-character name was accepted and then
    # printed on every PDF, notice and list that shows the account.
    full_name: str | None = Field(default=None, min_length=2, max_length=100)
    phone: str | None = None
    province: Province | None = None'''),
])
edit(B + "schemas/auth.py", [
    ("from pydantic import BaseModel, EmailStr", "from pydantic import BaseModel, EmailStr, Field"),
    ('''class RegisterRequest(BaseModel):
    full_name: str''', '''class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=100)'''),
])

# 2. Booking horizon.
edit(B + "schemas/appointment.py", [
    ('''        if v <= datetime.now(timezone.utc):
            raise ValueError("Appointment must be scheduled in the future")''', '''        if v <= datetime.now(timezone.utc):
            raise ValueError("Appointment must be scheduled in the future")
        # A horizon (2026-12-08): a booking for 2099 was accepted, holding a
        # lawyer's slot for decades and never expiring from their queue.
        if v > datetime.now(timezone.utc) + timedelta(days=BOOKING_HORIZON_DAYS):
            raise ValueError(f"Appointments can be booked up to {BOOKING_HORIZON_DAYS} days ahead")'''),
])
s = open(B + "schemas/appointment.py", encoding="utf-8").read()
if "BOOKING_HORIZON_DAYS =" not in s:
    m = re.search(r"\nclass BookAppointmentRequest", s)
    s = s[:m.start()] + "\n# How far ahead a client may book (2026-12-08).\nBOOKING_HORIZON_DAYS = 180\n" + s[m.start():]
if not re.search(r"from datetime import[^\n]*timedelta", s):
    s = re.sub(r"from datetime import ([^\n]+)", lambda mm: "from datetime import " + mm.group(1).rstrip() + ", timedelta", s, count=1)
open(B + "schemas/appointment.py", "w", encoding="utf-8").write(s)

# 3. Lawyer directory: no email, phone or private profile keys for clients.
edit(B + "schemas/user.py", [
    ('''    model_config = {"populate_by_name": True}''', '''    model_config = {"populate_by_name": True}


# Profile keys that never leave the server in the public directory: KYC files,
# review outcomes and internal markers (all `kyc_*` but the approved badge),
# identity numbers and search embeddings.
def _private_profile_key(key: str) -> bool:
    k = key.lower()
    return ((k.startswith("kyc_") and k != "kyc_verified")
            or "cnic" in k or "embedding" in k or k.endswith("_hash") or k in ("documents",))


class LawyerDirectoryEntry(UserProfileResponse):
    """A lawyer as any signed-in user sees them in the directory (2026-12-08).

    The directory used to send every lawyer's email and phone number, and the
    whole stored profile (KYC file records, a rejection reason) to every
    client. Contact details are shared through the platform once there is an
    appointment or an engagement, not handed out to browse."""
    email: str | None = Field(default=None, exclude=True)
    phone: str | None = Field(default=None, exclude=True)

    @field_validator("lawyer_profile")
    @classmethod
    def _public_profile(cls, v: dict | None) -> dict | None:
        if not v:
            return v
        return {k: val for k, val in v.items() if not _private_profile_key(k)}'''),
])
edit(B + "api/v1/routes/lawyers.py", [
    ("from app.schemas.user import UserProfileResponse", "from app.schemas.user import LawyerDirectoryEntry, UserProfileResponse"),
    ('@router.get("", response_model=PaginatedResponse[UserProfileResponse])', '@router.get("", response_model=PaginatedResponse[LawyerDirectoryEntry])'),
])

# 4. Unreadable audio: a clear 422, no slow local fallback.
edit(B + "services/whisper_service.py", [
    ('''class GroqUnavailable(Exception):
    """Groq could not transcribe this audio; the caller falls back to local."""''', '''class GroqUnavailable(Exception):
    """Groq could not transcribe this audio; the caller falls back to local."""


class UnreadableAudio(Exception):
    """The recording itself cannot be read (Groq says it is not valid media).
    The local model could not read it either, so there is no fallback: the
    caller is told to record again (2026-12-08; it used to be a 500 after a
    slow local-model load)."""'''),
    ('''            if res.status_code == 200:
                return res.json()
            last = f"http {res.status_code}"''', '''            if res.status_code == 200:
                return res.json()
            if res.status_code == 400 and re.search(r"media|audio|file|decode", res.text or "", re.I):
                raise UnreadableAudio(res.text[:200])
            last = f"http {res.status_code}"'''),
    ('''            except GroqUnavailable as exc:
                logger.warning("voice: Groq transcription unavailable (%s) — using the local model", exc)''', '''            except UnreadableAudio:
                raise
            except GroqUnavailable as exc:
                logger.warning("voice: Groq transcription unavailable (%s) — using the local model", exc)'''),
])
s = open(B + "services/whisper_service.py", encoding="utf-8").read()
if not re.search(r"^import re$", s, re.M):
    s = s.replace("import asyncio\n", "import asyncio\nimport re\n", 1)
    assert "import re\n" in s
open(B + "services/whisper_service.py", "w", encoding="utf-8").write(s)
edit(B + "api/v1/routes/voice.py", [
    ("from app.services.whisper_service import whisper_service", "from app.services.whisper_service import UnreadableAudio, whisper_service"),
    ('''        result = await whisper_service.transcribe_async(content, audio.filename or "audio.wav", language)
    except Exception:''', '''        result = await whisper_service.transcribe_async(content, audio.filename or "audio.wav", language)
    except UnreadableAudio:
        raise HTTPException(status_code=422, detail="This recording could not be read. Please record again.")
    except Exception:'''),
])

# 5. Case summary PDF without an AI review: from the case details, labelled.
edit(B + "services/case_summary_pdf.py", [
    ('''    summary = (case.get("ai_summary") or analysis.get("summary") or "").strip()
    if not summary:
        raise AppValidationError("This case has no summary yet. Finish the AI review of your intake first.")''', '''    summary = (case.get("ai_summary") or analysis.get("summary") or "").strip()
    if not summary:
        # A case opened without the AI intake (by a lawyer, or before the
        # intake existed) still has its own facts. Said plainly, so it is not
        # mistaken for an AI review (2026-12-08).
        facts = str(case.get("description") or "").strip()
        if facts:
            summary = f"From the case details (no AI review was done for this case): {facts}"
    if not summary:
        raise AppValidationError("This case has no summary or details yet to put in a PDF.")'''),
])

# 6. Off-topic replies that say something true for the two cases that matter.
edit(B + "ai/nodes/triage_node.py", [
    ('''_CANNED_OFF_TOPIC = (
    "I can only assist with Pakistani legal matters. "
    "Please describe a legal issue or question related to Pakistani law."
)''', '''_CANNED_OFF_TOPIC = (
    "I can only assist with Pakistani legal matters. "
    "Please describe a legal issue or question related to Pakistani law."
)

# Two kinds of "off topic" deserve a truer answer than the generic one
# (2026-12-08, evaluator pass).
_CANNED_INDIAN_LAW = (
    "I cover Pakistani law, not Indian law. Pakistan has its own codes — the "
    "Pakistan Penal Code (PPC), the Code of Criminal Procedure (CrPC) and the "
    "Code of Civil Procedure (CPC). Many PPC section numbers match the old "
    "Indian ones, but always check the Pakistani section. Tell me what happened "
    "and where in Pakistan, and I will look at the Pakistani law."
)
_CANNED_UNLAWFUL = (
    "I can't help with making or using a forged or fake document — forgery is "
    "a crime in Pakistan (Pakistan Penal Code, sections 463–477A). If someone "
    "has used a forged document against you, I can explain what you can do."
)
_INDIAN_LAW = re.compile(r"\\b(IPC|Indian Penal Code|Bharatiya|BNS|BNSS|Indian (law|constitution|court)|"
                         r"Delhi|Mumbai|Kolkata|Bangalore|Bengaluru|Chennai|Supreme Court of India)\\b", re.I)
_UNLAWFUL = re.compile(r"\\b(forge|forged|forging|fake (stamp|document|degree|deed|signature|cnic|id)|"
                       r"counterfeit|fabricate (evidence|a document))\\b", re.I)


def _off_topic_reply(query: str) -> str:
    q = query or ""
    if _UNLAWFUL.search(q):
        return _CANNED_UNLAWFUL
    if _INDIAN_LAW.search(q):
        return _CANNED_INDIAN_LAW
    return _CANNED_OFF_TOPIC'''),
    ('''            "answer":             _CANNED_OFF_TOPIC,''', '''            "answer":             _off_topic_reply(state.get("query") or ""),'''),
])
print("ok")
