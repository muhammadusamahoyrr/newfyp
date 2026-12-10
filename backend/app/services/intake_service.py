import asyncio
import json
import logging
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from app.core.config import settings
from pydantic import ValidationError as PydanticValidationError

from app.core.constants import CaseStatus, TERMINAL_CASE_STATUSES
from app.core.exceptions import AppValidationError, ConflictError, NotFoundError
from app.repositories.intake_repo import IntakeRepository
from app.services import intake_forms
from app.repositories.case_repo import CaseRepository
from app.services.case_service import create_case
from app.schemas.intake import (
    IntakeStep1,
    IntakeStep2,
    IntakeStep3,
    IntakeStep4,
    IntakeStep5,
)
from app.ai.intake_understanding import (
    analysis_context as _understanding_context,  # noqa: F401 -- re-exported for callers
    build_understanding,
    ledger_sections,
    retrieval_text as _understanding_retrieval_text,
)
from app.services.evidence_coverage import (
    STORAGE_ONLY_MIMES,
    derive_analysis_support,
    snapshot_from_statuses,
)
from app.utils.file_handler import detect_mime, ext_for_mime

logger = logging.getLogger(__name__)

intake_repo = IntakeRepository()
case_repo   = CaseRepository()

_MAX_CLARIFY_ROUNDS = 4


# Seconds the whole intake analysis may take (2026-12-09). Generous for the
# local CPU model; a stalled provider ends here and the failure is recorded.
INTAKE_ANALYSIS_DEADLINE = 420


async def _save_clarification_or_conflict(token: str, qa_list: list) -> None:
    if not await intake_repo.save_clarification_qa(token, qa_list):
        raise ConflictError(
            "This intake changed or started converting. Reload before answering."
        )

STEP_REQUIRED_FIELDS = {
    1: ["province"],
    2: [],  # case_type is AI-detected; urgency is optional (defaults to "medium")
    3: ["incident_description"],
    4: [],
    5: ["desired_outcome"],
}

# The step contract. Validation used to be STEP_REQUIRED_FIELDS alone — a
# non-empty check on a couple of names — while five Pydantic models describing
# these exact payloads sat in schemas/intake.py imported by nothing.
STEP_SCHEMAS = {
    1: IntakeStep1,
    2: IntakeStep2,
    3: IntakeStep3,
    4: IntakeStep4,
    5: IntakeStep5,
}

# Domain-specific missing-fact templates (mirrors fact_gap_node.py)
# Facts a CLIENT can answer from their own life. Never a legal conclusion:
# which right, article, law, court or authority applies is the lawyer's call,
# and the constitutional list used to ask the client exactly that ("Which
# fundamental right ... is violated?"), which a client cannot answer.
_CLARIFY_TEMPLATES = {
    "criminal": (
        "Criminal case key facts:\n"
        "1. Has an FIR been registered? At which police station?\n"
        "2. Was anyone hurt, and was a medical examination done?\n"
        "3. Did anyone see it happen?\n"
        "4. On what date and where did it happen?"
    ),
    "family": (
        "Family law key facts:\n"
        "1. Was the nikah registered, and do they have the nikahnama?\n"
        "2. Are there children? How old are they and who do they live with?\n"
        "3. What Mehr was written in the nikahnama, and has it been paid?\n"
        "4. What do they want now (divorce, custody, maintenance, a share of inheritance)?"
    ),
    "civil": (
        "Civil case key facts:\n"
        "1. On what dates did the key events happen (agreement, sale, payment, notice)?\n"
        "2. Which papers do they hold (agreement, sale deed, fard, mutation/intiqal, receipts)?\n"
        "3. What amount or property value is involved, and who is in possession now?\n"
        "4. What have they already done (spoken to the other side, sent a notice, gone to an office or court), and what was the reply?"
    ),
    "constitutional": (
        "Matter against a government office - key facts:\n"
        "1. Which government office or official is involved, and what did they do or refuse to do?\n"
        "2. When did this happen, and how does it affect them?\n"
        "3. Have they already applied or complained to that office, and what reply did they get?\n"
        "4. Which orders, letters or documents do they hold?"
    ),
}

# A "constitutional" case type with no government office in the story is a
# misclassification (2026-10-19: "my right of pre-emption" in a land sale was
# typed constitutional by the browser's keyword guess because of "right"), and
# its list asks about government offices. The general civil list is used then.
_STATE_ACTOR = re.compile(
    r"\b(government|govt|authority|department|ministry|official|officer|police|"
    r"municipal|corporation|board|nadra|fbr|wapda|lda|cda|court|writ|fundamental|"
    r"article\s*\d+|constitution|sarkar|sarkari|mehkma)\b"
    r"|حکومت|سرکار|محکمہ|ادارہ|پولیس|عدالت|آئین",
    re.IGNORECASE)

_CLARIFY_SYSTEM = """\
You are a Pakistani legal intake specialist. The user has described their legal issue.

INSTRUCTIONS:
1. Review what the user has ALREADY provided in their description and prior answers below.
2. Identify the ONE most critical fact still missing that would significantly improve legal analysis for THIS specific situation.
3. If all key facts for this situation are present, respond with exactly: DONE
4. NEVER ask again about something already asked below — not even in different words.
5. If the user answered "I don't know" / "Not sure" (or similar) to a question, do not ask about that topic again; move to a different missing fact, or respond DONE.
6. If the description does not describe any actual event or problem (a single word, a greeting, or only a request for help), ignore the domain key facts: your ONE question must ask the user to describe what happened — who did what, when and where.
7. Ask only about FACTS this person knows from their own life: what happened, when, where, who was involved, what was said, signed or paid, which papers they hold, and what they have already done. NEVER ask them to name or decide a law, section, article, fundamental right, legal doctrine, court, forum or authority, or whether something is legally valid. Working that out is the lawyer's job, not the client's.
8. Do not build a legal assumption into the question (for example, asking whether a document "grants" them a right the law may give anyway). Ask what happened or whether they have the document.
9. Use plain words a person with no legal training understands.

Your question MUST be specific to what THIS user described — reference details from their description.
{language_rule} No explanations — just the question.
After the question, on a NEW line, write FACT_KEY: followed by a short snake_case name for the one fact the question asks about (for example FACT_KEY: written_agreement_exists). Write FACT_KEY in English even when the question is in Urdu.

GOOD example: "You mentioned your landlord beat you — did you sustain injuries that required medical attention?"
BAD example: "What is the nature and severity of harm?" (too generic, ignores what user said)
BAD example: "Which fundamental right do you allege is being violated?" (asks the client for a legal conclusion)"""

# WHICH LANGUAGE THE QUESTIONS ARE IN IS DECIDED HERE, NOT BY THE MODEL.
#
# The prompt used to say "ask in the same language the user used" and leave it
# at that. Every round re-decided from mixed evidence — English domain
# templates, English earlier questions, Romanised Urdu descriptions, answers
# like "222222" that carry no language — so one intake got its first question
# in English and its second in Urdu, and another got all four in Urdu for an
# English description.
# NO REPEATS, NO DEAD ENDS (2026-10-12). Measured: one intake asked
# "what is the core dispute?" as Q1 and again, reworded, as Q4, after four
# "I don't know" answers. The prompt now forbids both, and these two checks
# make it hold whatever the model does.
_NON_ANSWERS = {
    "i dont know", "dont know", "not sure", "no idea", "idk", "unknown", "na", "n/a",
    "pata nahi", "nahi pata", "maloom nahi", "malum nahi", "معلوم نہیں", "یقین نہیں",
    "پتا نہیں", "پتہ نہیں", "نہیں معلوم",
}
_REPEAT_OVERLAP = 0.6
_REPEAT_CONTAINED = 0.8
_REPEAT_AFTER_NON_ANSWER = 0.6
_STOP_WORDS = {
    "a", "an", "the", "is", "are", "was", "were", "be", "been", "do", "does", "did", "you", "your",
    "he", "she", "it", "they", "them", "his", "her", "their", "of", "to", "in", "on", "at", "for",
    "by", "with", "or", "and", "any", "that", "this", "what", "which", "who", "when", "where", "how",
    "e", "i", "ie", "mr", "mrs", "ms", "has", "have", "had", "from", "as", "there", "if", "not",
}


def _norm_words(text: str) -> set[str]:
    cleaned = re.sub(r"[^\w\s]", " ", (text or "").lower().replace("'", ""))
    return {w for w in cleaned.split() if w}


def _is_non_answer(answer: str | None) -> bool:
    text = " ".join(sorted(_norm_words(answer or "")))
    plain = re.sub(r"[^\w\s]", "", (answer or "").lower().replace("'", "")).strip()
    return not plain or plain in _NON_ANSWERS or text in {" ".join(sorted(_norm_words(n))) for n in _NON_ANSWERS}


# A question that asks the CLIENT for a legal conclusion (2026-10-19, measured:
# "Which fundamental right ... do you allege is being violated?", "Which
# government authority would you approach to enforce your claimed right?",
# "Is there a clause ... that expressly grants you a right of pre-emption?").
# The prompt forbids these; this check makes it hold whatever the model does.
_LEGAL_CONCLUSION = re.compile(
    r"fundamental\s+right"
    r"|\bwhich\s+(?:specific\s+)?(?:law|laws|section|sections|article|act|ordinance|provision|statute|legal)\b"
    # A court or office is a fact when it already happened ("which court did
    # they file in?") and a legal conclusion when the client must choose one.
    r"|\bwhich\s+(?:\w+\s+){0,2}(?:court|forum|tribunal|authority|office)\b[^?]*\b(?:should|would|could|can)\s+you\b"
    r"|\bunder\s+which\b"
    # "... classified as agricultural land under the Punjab Land Revenue Act?"
    r"|\bunder\s+(?:the\s+)?(?:[\w-]+\s+){0,6}(?:act|ordinance|code|constitution|rules)\b"
    r"|\bwhat\s+(?:legal|statutory)\s+(?:basis|ground|grounds|remedy|provision|right)\b"
    r"|\bwould\s+you\s+approach\b"
    r"|\b(?:allege|contend)\b"
    r"|\bcause\s+of\s+action\b"
    r"|\blegally\s+(?:valid|entitled|binding)\b"
    r"|\b(?:grants?|granted|gives?|gave|given|confers?|conferred)\s+you\s+(?:a|an|the|any)?\s*(?:legal\s+)?right\b"
    r"|\bjurisdiction\b"
    # "... a document confirming your right of pre-emption?" -- whether a right
    # exists is the legal question; a document does not create a statutory one.
    r"|\b(?:confirm\w*|prov(?:e|es|ing)|show\w*|establish\w*|grant\w*|gave|giv\w+|confer\w*)\b[^?]{0,25}?\b(?:your|you\s+(?:have|hold)\s+(?:a|an|the|any))\s+(?:legal\s+)?right\b"
    r"|\b(?:document|paper|papers|agreement|letter|evidence|proof|record|deed)\b[^?]{0,60}?\b(?:your|you\s+(?:have|hold)\s+(?:a|an|the|any))\s+(?:legal\s+)?right\b"
    # "... evidence that confirms you have a right of pre-emption ...?"
    r"|\b(?:confirms?|proves?|shows?|establish(?:es)?)\s+(?:that\s+)?you\s+(?:have|hold|are\s+entitled\s+to)\s+(?:a|an|the|any)?\s*(?:legal\s+)?right\b"
    r"|بنیادی\s*حق|کون\s*سی\s*دفعہ|کس\s*قانون|کس\s*عدالت|کون\s*سا\s*آرٹیکل",
    re.IGNORECASE)


def _asks_for_legal_conclusion(question: str) -> bool:
    return bool(_LEGAL_CONCLUSION.search(question or ""))


def _repeats_a_question(question: str, qa_list: list) -> bool:
    """True when `question` mostly re-asks one already asked (word overlap)."""
    new = _norm_words(question)
    if not new:
        return False
    new_content = new - _STOP_WORDS
    for qa in qa_list:
        old = _norm_words(qa.get("q") or "")
        if old and len(new & old) / len(new | old) >= _REPEAT_OVERLAP:
            return True
        # A shorter restatement (2026-10-19, measured: "Is Mr. Tariq Javed a
        # farmer/agriculturist?" right after a longer question asking exactly
        # that scored 0.52 above): nearly all of its content words are in the
        # earlier question.
        old_content = old - _STOP_WORDS
        small, big = sorted((new_content, old_content), key=len)
        # Only a clearly SHORTER restatement: two questions about the same long
        # object ("the sale deed Rashid signed ...") differ by one word -- copy
        # vs date -- and are different questions.
        if (len(small) >= 5 and len(small) <= 0.75 * len(big)
                and len(new_content & old_content) / len(small) >= _REPEAT_CONTAINED):
            return True
        # The client already said they do not know (prompt rule 5): the same
        # topic in other words is a repeat at a lower bar (2026-10-19, measured:
        # "a copy of the sale deed ..." asked again right after "I don't know").
        if (_is_non_answer(qa.get("a")) and qa.get("a") is not None and len(small) >= 5
                and len(new_content & old_content) / len(small) >= _REPEAT_AFTER_NON_ANSWER):
            return True
    return False


# SAME QUESTION, DIFFERENT WORDS. Word overlap misses a rephrasing ("How much
# money did your landlord receive…" / "What is the approximate amount you
# paid…": overlap 0.36). The retrieval embedder does not: measured, re-asks
# scored 0.96-0.98 and genuinely different questions at most 0.92 (EN + UR).
_SAME_QUESTION = 0.95


def _question_vectors(texts: list[str]):
    """Embeddings for `texts`, or None when the embedder is not loaded yet.

    Never loads it: that is ~1 GB and tens of seconds, and it must not happen
    inside a clarification call. Startup warmup loads it (main.py).
    """
    from app.ai.pipelines.retriever import _embeddings
    info = getattr(_embeddings, "cache_info", None)
    if info is None or info().currsize == 0:
        return None
    model = _embeddings()
    return [model.embed_query(t) for t in texts]


async def _means_the_same(question: str, qa_list: list) -> bool:
    """True when `question` re-asks an earlier one in other words. Fails open."""
    previous = [qa.get("q") for qa in qa_list if qa.get("q")]
    if not previous:
        return False
    try:
        vectors = await asyncio.to_thread(_question_vectors, [question, *previous])
    except Exception:  # noqa: BLE001 -- a check that cannot run must not block the client
        logger.warning("intake clarification: similarity check unavailable", exc_info=True)
        return False
    if not vectors:
        return False

    def unit(v):
        norm = sum(x * x for x in v) ** 0.5 or 1.0
        return [x / norm for x in v]
    new = unit(vectors[0])
    return any(sum(a * b for a, b in zip(new, unit(v))) >= _SAME_QUESTION for v in vectors[1:])


_FACT_KEY_LINE = re.compile(r"^\s*FACT[_ ]KEY\s*:\s*(.+?)\s*$", re.IGNORECASE | re.MULTILINE)


def _split_fact_key(text: str) -> "tuple[str, str | None]":
    """(question, validated fact key or None). The key line is model output:
    trusted only if it is a plain snake_case identifier."""
    from app.ai.intake_understanding import valid_fact_key
    m = _FACT_KEY_LINE.search(text or "")
    if not m:
        return (text or "").strip(), None
    question = _FACT_KEY_LINE.sub("", text).strip()
    return question, valid_fact_key(m.group(1))


_LANGUAGE_RULES = {
    "en": "Write the question in English only.",
    "ur": ("Write the question in Urdu only, in Urdu script (not Roman Urdu). Use plain, "
           "standard Urdu words; do not copy the user's misspellings or garbled "
           "transcription (e.g. write مالک مکان for a landlord)."),
}

# A case's title is the client's own words, but not their greeting or their
# name (2026-12-03: a case was titled "My name is Imran Ali and I live in
# Lahore. Last…"). Leading sentences that only introduce the client are
# skipped; the first one that says something becomes the title, cut at a word.
_TITLE_SENTENCE = re.compile(r"[^.!?\n۔؟]+[.!?۔؟]*")
_TITLE_LEAD = re.compile(
    r"^\s*(?:hello|hi|dear\s+sir|aoa|(?:as+alam\w*|salam\w*)(?:\s*[ou]?\s*a?alaikum\w*)?)\b"
    r"(?:[\s,]+(?:sir|ji|jee)\b)?[\s,!.]*",
    re.IGNORECASE)
# "I am Imran Ali", "This is Imran", "I'm Sara Khan from Lahore" -- a name, not
# "I am being harassed" or "This is about my shop".
_TITLE_NAMED = re.compile(
    r"(?i:i\s+am|i'm|this\s+is)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*"
    r"\s*(?:[,.!]|$|\s+(?:and|from|s/o|d/o|w/o|son|daughter|wife|aged?|resident)\b)")


def _is_intro(sentence: str) -> bool:
    body = _TITLE_LEAD.sub("", sentence).strip()
    if not body:
        return True                                  # a greeting alone
    if body.lower().startswith(("my name is", "mera naam")):
        return True
    return bool(_TITLE_NAMED.match(body))


def _case_title(story: str, limit: int = 80) -> str:
    text = re.sub(r"\s+", " ", story or "").strip()
    rest = [m.group(0).strip() for m in _TITLE_SENTENCE.finditer(text) if m.group(0).strip()]
    while len(rest) > 1 and _is_intro(rest[0]):
        rest.pop(0)
    # "My name is Imran Ali and my tenant has not paid rent": the intro runs
    # into the matter in one sentence; keep what follows the first "and".
    if rest and _is_intro(rest[0]):
        tail = re.split(r"\s+and\s+", rest[0], maxsplit=1, flags=re.IGNORECASE)
        if len(tail) == 2 and len(tail[1].split()) >= 3:
            rest[0] = tail[1]
    title = " ".join(rest) if rest else text
    title = title[:1].upper() + title[1:]
    if len(title) <= limit:
        return title
    cut = title[: limit - 1]
    if " " in cut[limit // 2:]:
        cut = cut[: cut.rfind(" ")]
    return cut.rstrip(" ,;:-") + "…"


_URDU_SCRIPT = re.compile(r"[؀-ۿ]")
_LATIN = re.compile(r"[A-Za-z]")


def _script_of(text: str) -> str | None:
    """'ur' or 'en' by which script dominates; None when there are no letters."""
    urdu, latin = len(_URDU_SCRIPT.findall(text or "")), len(_LATIN.findall(text or ""))
    if not urdu and not latin:
        return None
    return "ur" if urdu > latin else "en"


def _clarify_language(qa_list: list, description: str, requested: str | None) -> str:
    """The one language every question of this intake is asked in.

    Pinned by the FIRST question once one exists, so a later round cannot flip
    it (the app language can be toggled mid-intake). Before that: Urdu when the
    client wrote in Urdu script or runs the app in Urdu, otherwise English.
    """
    if qa_list:
        pinned = _script_of(qa_list[0].get("q") or "")
        if pinned:
            return pinned
    if _script_of(description) == "ur" or requested == "ur":
        return "ur"
    return "en"


_FALLBACK_QUESTIONS = {
    "criminal": "Can you describe what happened, including the date and location of the incident?",
    "family": "Can you describe the family dispute and who is involved?",
    "civil": "Can you describe the dispute, including what property or amount is involved?",
    "constitutional": "Which government authority or institution is involved in your matter?",
}


async def start_intake(client_id: str) -> dict:
    token = secrets.token_urlsafe(24)
    doc = {
        "_id":               secrets.token_urlsafe(16),
        "session_token":     token,
        "client_id":         client_id,
        "current_step":      1,
        "completed":         False,
        "step1":             None,
        "step2":             None,
        "step3":             None,
        "step4":             None,
        "step5":             None,
        "case_id":           None,
        "clarification_qa":  [],   # [{q: str, a: str | None}]
        "ai_structured_case": {
            "summary":              "pending",
            "applicable_laws":      [],
            "recommended_actions":  [],
            "risk_level":           None,
            "grounded":             False,
            "grounding_status":     "unverified",
        },
        "created_at": datetime.now(timezone.utc),
        "updated_at": datetime.now(timezone.utc),
    }
    await intake_repo.insert(doc)
    return {"session_token": token, "message": "Intake session started"}


async def save_step(token: str, step: int, data: dict, client_id: str) -> dict:
    intake = await intake_repo.find_by_token(token)
    if not intake or intake.get("client_id") != client_id:
        raise NotFoundError("Intake session")
    if intake.get("completed"):
        raise AppValidationError("Intake already completed")

    cleaned = _validate_step(step, data)
    if step == 2:
        cleaned = _validate_step2_form(cleaned)
    elif step == 4 and cleaned.get("document_answers"):
        s2 = intake.get("step2") or {}
        try:
            cleaned["document_answers"] = intake_forms.clean_document_answers(
                s2.get("case_type"), s2.get("subtype"),
                (s2.get("form") or {}).get("answers"), cleaned["document_answers"])
        except intake_forms.FormError as exc:
            raise AppValidationError(str(exc)) from exc
    if not await intake_repo.update_step(token, step, cleaned):
        raise ConflictError(
            "This intake changed or started converting. Reload before editing it."
        )
    # Questions asked about the OLD story or category no longer apply
    # (2026-12-09): they were folded into the analysis and blocked new rounds.
    norm = lambda s: " ".join(str(s or "").split()).lower()  # noqa: E731
    changed = (
        (step == 3 and norm((intake.get("step3") or {}).get("incident_description"))
         and norm(cleaned.get("incident_description")) != norm((intake.get("step3") or {}).get("incident_description")))
        or (step == 2 and (intake.get("step2") or {}).get("case_type")
            and cleaned.get("case_type") != (intake.get("step2") or {}).get("case_type"))
    )
    if changed and intake.get("clarification_qa"):
        await intake_repo.save_clarification_qa(token, [])

    updated = await intake_repo.find_by_token(token)
    return {
        "session_token": token,
        "current_step":  updated.get("current_step", step),
        "completed":     False,
        "case_id":       None,
    }


# ─── P2: Multi-round clarification ───────────────────────────────────────────

async def get_clarification(
    token: str, client_id: str, answer: str | None, language: str | None = None,
) -> dict:
    """
    Multi-round AI clarification, up to _MAX_CLARIFY_ROUNDS (4).
    Call 1 (answer=None): get Q1 (most critical missing fact).
    Call N (answer=previous): save answer, get the next question or done.
    Returns: { question, done, round }
    """
    # Imported beside get_llm, in the function, matching how every other AI
    # dependency enters this module. It was missing entirely: the name was used
    # at the call site below and bound nowhere, so evaluating the argument
    # raised NameError before get_llm ran — and the `except Exception` around
    # it reported that as "the provider failed, let the user through". Every
    # intake since silently received zero clarifying questions.
    from app.ai.llm import get_llm
    from app.ai.provider_health import PURPOSE_INTAKE_EXTRACTION

    intake = await intake_repo.find_by_token(token)
    if not intake or intake.get("client_id") != client_id:
        raise NotFoundError("Intake session")
    # Refused BEFORE the model is called: the save below would refuse anyway,
    # so asking the provider first only paid for a question nobody can see.
    if (intake.get("completed") or "conversion_claim_owner" in intake
            or "conversion_claimed_at" in intake):
        raise ConflictError(
            "This intake changed or started converting. Reload before answering.")
    # A whitespace-only answer is no answer. Left as "  " it was truthy here
    # and stored as "", leaving a round that counted as neither open nor
    # answered.
    answer = (answer or "").strip() or None

    qa_list  = list(intake.get("clarification_qa") or [])
    step2    = intake.get("step2") or {}
    step3    = intake.get("step3") or {}
    province = (intake.get("step1") or {}).get("province", "federal")
    desc     = step3.get("incident_description", "")

    # Detect case type from description so we pick the right Q&A template.
    # The dropdown was removed from the UI, so step2.case_type is unreliable.
    if step2.get("category_source") == "user" and step2.get("case_type"):
        # The client chose the category (2026-12-08): ask within it.
        case_type = step2["case_type"]
    elif desc:
        from app.ai.nodes.classifier_node import _score_query
        scores = _score_query(desc)
        best_type, (best_score, _) = max(scores.items(), key=lambda x: x[1][0])
        case_type = best_type.value if best_score >= 0.20 else step2.get("case_type", "civil")
    else:
        case_type = step2.get("case_type", "civil")
    if (case_type == "constitutional" and step2.get("category_source") != "user"
            and not _STATE_ACTOR.search(desc or "")):
        case_type = "civil"
    # What the short form already answered -- never asked again. An unclear
    # or contradicted answer may still be clarified, by asking about it.
    form_lines = [
        f"- {ff['question']}: {ff['answer'] if ff['status'] == 'stated' else 'client does not know'}"
        for ff in intake_forms.form_facts(case_type, step2.get("subtype"),
                                          (step2.get("form") or {}).get("answers"))
    ]

    # AN ANSWER WITH NO QUESTION TO ANSWER IS A RE-SEND, NOT A NEW ROUND.
    #
    # The client re-sends its last answer before /convert, in case the call
    # that carried it was lost. When the model had already said DONE (fewer
    # than four rounds), that answer was stored long ago and nothing is
    # outstanding -- and this function used to carry on and ask the model for
    # another question. The intake then gained an unanswered question the
    # client never saw, and the analysis folded it in as "(no answer)".
    if answer and not (qa_list and qa_list[-1].get("a") is None):
        answered = sum(1 for qa in qa_list if qa.get("a"))
        return {"question": None, "done": True, "round": answered}

    # Save the answer to the last unanswered question
    if answer and qa_list and qa_list[-1].get("a") is None:
        qa_list[-1]["a"] = answer.strip()

    # A QUESTION ALREADY OUTSTANDING IS THE ANSWER TO THIS CALL.
    #
    # Idempotency, and it is the natural kind rather than a bolted-on token: if
    # the last question has no answer and this call supplied none, the client is
    # asking what to answer — and that is a question that already exists.
    #
    # Without this a retry after a dropped response generated ANOTHER question
    # and appended it, so the client saw a different question than the one they
    # were about to answer, the list grew a round they never completed, and an
    # LLM call was spent to make things worse. A double-submitted button did the
    # same thing.
    if qa_list and qa_list[-1].get("a") is None and not answer:
        outstanding = qa_list[-1].get("q") or ""
        if outstanding:
            answered = sum(1 for qa in qa_list if qa.get("a"))
            return {"question": outstanding, "done": False,
                    "round": min(answered + 1, _MAX_CLARIFY_ROUNDS)}

    # Round budget spent → force proceed (_MAX_CLARIFY_ROUNDS, currently 4)
    answered_rounds = sum(1 for qa in qa_list if qa.get("a"))
    if answered_rounds >= _MAX_CLARIFY_ROUNDS:
        await _save_clarification_or_conflict(token, qa_list)
        return {"question": None, "done": True, "round": answered_rounds}

    # Two "I don't know"s in a row: more questions will not help this client.
    answers = [qa.get("a") for qa in qa_list if qa.get("a")]
    if len(answers) >= 2 and all(_is_non_answer(a) for a in answers[-2:]):
        await _save_clarification_or_conflict(token, qa_list)
        return {"question": None, "done": True, "round": answered_rounds}

    # Build context for LLM
    prev_qa_text = "\n".join(
        f"Q{i+1}: {qa['q']}\nA{i+1}: {qa.get('a') or '(no answer)'}"
        for i, qa in enumerate(qa_list)
    )
    template = _CLARIFY_TEMPLATES.get(case_type, "")

    # Who is answering (2026-10-19, measured: a plaintiff in a pre-emption claim
    # was asked "Did you register the sale deed?" -- the BUYER registered it).
    party_role = (intake.get("step1") or {}).get("party_role")
    who = (f"The person answering is the {party_role}. Ask about what THEY did, saw or hold; "
           "never ask them about something another person in the story did as if they did it.\n"
           if party_role else "")
    user_msg = (
        f"{who}"
        f"Case type: {case_type}\n"
        f"Province: {province}\n"
        f"Description: {desc}\n"
        + (("Already answered in the intake form (do NOT ask about these again, unless an "
            "answer is unclear or contradicts the description):\n" + "\n".join(form_lines) + "\n")
           if form_lines else "")
        + f"Previous Q&A:\n{prev_qa_text or 'None yet'}\n\n"
        f"Domain key facts:\n{template}"
    )

    lang   = _clarify_language(qa_list, desc, language)
    system = _CLARIFY_SYSTEM.replace("{language_rule}", _LANGUAGE_RULES[lang])

    try:
        llm      = get_llm(purpose=PURPOSE_INTAKE_EXTRACTION)
        messages = [{"role": "system", "content": system},
                    {"role": "user",   "content": user_msg}]
        response = await asyncio.to_thread(llm.invoke, messages)
        text, fact_key = _split_fact_key(response.content.strip())
        # The rule is an instruction, and a model can still drift. One retry
        # with the rule restated; after that the question is used as it is,
        # because no question at all costs the client more than a mixed one.
        if not text.upper().startswith("DONE") and _script_of(text) not in (None, lang):
            response = await asyncio.to_thread(llm.invoke, messages + [
                {"role": "assistant", "content": text},
                {"role": "user", "content": _LANGUAGE_RULES[lang]
                 + " Rewrite the same question accordingly."},
            ])
            retry = response.content.strip()
            if _script_of(retry) == lang:
                text = retry
            else:
                logger.warning("intake clarification stayed off-language (%s)", lang)
    except Exception:
        # LLM failed — let user proceed rather than trapping them in a loop.
        #
        # Logged, not just swallowed. A bare `except Exception` here treated a
        # NameError in this very function as a provider outage and degraded
        # silently for the entire life of the feature. Letting the client
        # through is still right; doing it without a trace is not.
        logger.exception("Intake clarification failed — proceeding without a question")
        await _save_clarification_or_conflict(token, qa_list)
        return {"question": None, "done": True, "round": answered_rounds, "ai_unavailable": True}

    if not text:
        # An empty reply is not a question; stored, it became a blank Q the
        # next answer was bound to. Same outcome as a provider failure.
        logger.warning("Intake clarification returned an empty reply — proceeding without a question")
        await _save_clarification_or_conflict(token, qa_list)
        return {"question": None, "done": True, "round": answered_rounds, "ai_unavailable": True}

    if text.upper().startswith("DONE"):
        await _save_clarification_or_conflict(token, qa_list)
        return {"question": None, "done": True, "round": answered_rounds}

    async def _repeated(q: str) -> bool:
        return _repeats_a_question(q, qa_list) or await _means_the_same(q, qa_list)

    # Every candidate -- the first reply AND every rewrite -- passes both checks.
    # A question that asks the client for a legal conclusion gets up to two
    # rewrites (measured 2026-10-19: the model kept coming back to "a document
    # confirming your right of pre-emption"); a re-asked question gets one
    # (2026-10-12: stopping at the first repeat ended an intake after ONE
    # question). Neither kind is ever shown: no question beats an unanswerable
    # or repeated one, and the client goes on to the analysis.
    legal_left, repeat_left = 2, 1
    accepted = False
    while True:
        if not text or text.upper().startswith("DONE"):
            await _save_clarification_or_conflict(token, qa_list)
            return {"question": None, "done": True, "round": answered_rounds}
        if _asks_for_legal_conclusion(text):
            if not legal_left:
                break
            legal_left -= 1
            logger.info("intake clarification asked for a legal conclusion - asking for a fact instead")
            ask = ("That asks the person to name, prove or decide a law, right, court or authority, "
                   "which is the lawyer's job. Ask ONE plain question about a FACT they know from "
                   "their own life (what happened, when, who, what they paid, signed, sent or hold), "
                   "or reply exactly DONE. ")
        elif await _repeated(text):
            if not repeat_left:
                break
            repeat_left -= 1
            logger.info("intake clarification repeated an earlier question - asking for a different one")
            ask = ("That question was already asked, or means the same as one already asked. "
                   "Ask ONE question about a DIFFERENT missing fact, or reply exactly DONE. ")
        else:
            accepted = True
            break
        try:
            retry = await asyncio.to_thread(llm.invoke, messages + [
                {"role": "assistant", "content": text},
                {"role": "user", "content": ask + _LANGUAGE_RULES[lang]},
            ])
            text, retry_key = _split_fact_key((retry.content or "").strip())
            fact_key = retry_key or fact_key
        except Exception:  # noqa: BLE001 -- no new question: the client goes on
            logger.warning("intake clarification rewrite failed - finishing", exc_info=True)
            text = "DONE"
    if not accepted:
        await _save_clarification_or_conflict(token, qa_list)
        return {"question": None, "done": True, "round": answered_rounds}

    # New question, with a stable id and (when the model gave a valid one) the
    # fact it asks about -- so the answer can become a structured fact.
    text, retry_key = _split_fact_key(text)
    next_round = answered_rounds + 1
    entry = {"q": text, "a": None, "question_id": f"q{len(qa_list) + 1}",
             "fact_key": fact_key or retry_key}
    # Appended only onto the list this request read (2026-12-09): two first
    # loads each stored their own question, and the answer could attach to a
    # question the client never saw. The loser returns the winner's.
    append = getattr(intake_repo, "append_clarification", None)
    if append is None:          # a repository without it (test doubles): the full save
        qa_list.append(entry)
        await _save_clarification_or_conflict(token, qa_list)
        return {"question": text, "done": False, "round": next_round}
    if not await append(token, entry, len(qa_list)):
        fresh = await intake_repo.find_by_token(token)
        latest = (fresh or {}).get("clarification_qa") or []
        if latest and latest[-1].get("a") is None and latest[-1].get("q"):
            return {"question": latest[-1]["q"], "done": False,
                    "round": min(sum(1 for qa in latest if qa.get("a")) + 1, _MAX_CLARIFY_ROUNDS)}
        raise ConflictError("This intake changed or started converting. Reload before answering.")
    return {"question": text, "done": False, "round": next_round}


_VALID_CASE_TYPES = {"civil", "criminal", "family", "constitutional"}

_TYPE_CLASSIFY_SYSTEM = """\
You are a Pakistani legal intake specialist. Based on the case description, classify it into exactly one category:
- criminal: FIR, murder/قتل, theft/چوری, assault, robbery/ڈکیتی, rape/زنا, bail/بیل, arrest/گرفتاری, cybercrime, PECA, PPC offences
- family: divorce/طلاق, talaq, khula/خلع, custody/حضانت, maintenance/نفقہ, nikah/نکاح, inheritance/وراثت, dowry/جہیز, mehr/مہر, MFLO, shadi/شادی
- constitutional: fundamental rights, writ petition, government authority, Supreme/High Court, Article of Constitution
- civil: property dispute, contract, debt, tenancy, eviction, compensation, damages, CPC matters

The description may be in English, Urdu script, or Romanized Urdu — handle all three.
Return only the single word: criminal, family, constitutional, or civil. Nothing else."""


async def _ai_classify_case_type(description: str, user_selected: str) -> tuple[str, bool]:
    """
    Returns (final_case_type, was_corrected).
    Step 1: keyword classifier (fast, free).
    Step 2: LLM fallback when keyword confidence < 0.30 (ambiguous description).
    """
    from app.ai.nodes.classifier_node import _score_query

    scores = _score_query(description)
    best_type, (best_score, _) = max(scores.items(), key=lambda x: x[1][0])

    if best_score >= 0.30:
        ai_type = best_type.value
    else:
        # Low keyword signal — let the LLM decide
        try:
            from app.ai.llm import get_fast_llm
            from app.ai.provider_health import PURPOSE_INTAKE_EXTRACTION
            llm = get_fast_llm(purpose=PURPOSE_INTAKE_EXTRACTION)
            response = await asyncio.to_thread(llm.invoke, [
                {"role": "system", "content": _TYPE_CLASSIFY_SYSTEM},
                {"role": "user",   "content": description[:1200]},
            ])
            ai_type = response.content.strip().lower().split()[0]
            if ai_type not in _VALID_CASE_TYPES:
                ai_type = user_selected  # LLM gave unexpected output — trust user
        except Exception:
            # Same reasoning as get_clarification: falling back to the user's
            # own pick is the right behaviour, but it must leave evidence.
            logger.exception("Intake case-type classification failed — trusting the user's pick")
            ai_type = user_selected

    was_corrected = ai_type != user_selected
    return ai_type, was_corrected


_CATEGORY_CHECK_SYSTEM = """\
You check whether a Pakistani legal client's story fits the case category and sub-type THEY chose.
Categories: family, civil, criminal, constitutional.
Sub-types: {subtypes}

Reply with ONE line of JSON only:
{{"fits": true}}  -- when the story reasonably fits the chosen category (overlap is fine)
{{"fits": false, "category": "<category>", "subtype": "<sub-type id or null>"}}  -- only when the WHOLE story clearly belongs to a different category
A single word is never enough to say it does not fit. When unsure, reply {{"fits": true}}."""


async def check_category(token: str, client_id: str, story: str,
                         language: str | None = None) -> dict:
    """A soft "your story may be a different kind of case" check (2026-12-08).

    The client's choice always stands: this only returns a suggestion the UI
    can show with "Stay on <choice>" as the default. Keywords alone never
    produce a suggestion -- they only decide whether the model is asked at all
    (to save a call when nothing points elsewhere); the model must ALSO say the
    whole story belongs elsewhere. Any failure returns no suggestion.
    """
    intake = await intake_repo.find_by_token(token)
    if not intake or intake.get("client_id") != client_id:
        raise NotFoundError("Intake session")
    step2 = intake.get("step2") or {}
    chosen, chosen_sub = step2.get("case_type"), step2.get("subtype")
    if step2.get("category_source") != "user" or chosen not in _VALID_CASE_TYPES:
        return {"suggestion": None}
    story = (story or "").strip()
    if len(story) < 20:
        return {"suggestion": None}

    from app.ai.nodes.classifier_node import _score_query
    scores = _score_query(story)
    kw_type, (kw_score, _) = max(scores.items(), key=lambda x: x[1][0])
    kw_type = kw_type.value
    if kw_type == chosen or kw_score < 0.20:
        return {"suggestion": None}

    subtypes = "; ".join(
        f"{c['id']}: " + ", ".join(s["id"] for s in c["subtypes"]) for c in intake_forms.CATEGORIES)
    try:
        from app.ai.llm import get_fast_llm
        from app.ai.provider_health import PURPOSE_INTAKE_EXTRACTION
        llm = get_fast_llm(purpose=PURPOSE_INTAKE_EXTRACTION)
        response = await asyncio.to_thread(llm.invoke, [
            {"role": "system", "content": _CATEGORY_CHECK_SYSTEM.format(subtypes=subtypes)},
            {"role": "user", "content": f"Chosen: {chosen} / {chosen_sub or 'not given'}\nStory: {story[:2000]}"},
        ])
        raw = (response.content or "").strip()
        match = re.search(r"\{.*\}", raw, re.DOTALL)
        verdict = json.loads(match.group(0)) if match else {}
    except Exception:  # noqa: BLE001 -- no check: the client's choice stands
        logger.warning("intake category check failed - no suggestion", exc_info=True)
        return {"suggestion": None}

    if verdict.get("fits", True) is not False:
        return {"suggestion": None}
    cat = str(verdict.get("category") or "").lower()
    if cat not in _VALID_CASE_TYPES or cat == chosen:
        return {"suggestion": None}
    sub = str(verdict.get("subtype") or "").lower() or None
    if sub and not intake_forms.subtype_entry(cat, sub):
        sub = None
    confidence = "medium" if (cat == kw_type and kw_score >= 0.45) else "low"
    return {"suggestion": {"category": cat, "subtype": sub, "confidence": confidence,
                           "reason": None}}


# ─── Convert + P1 (embedding) + P5 (auto-match) ──────────────────────────────

# How long one conversion may hold its claim before another request may take it
# over. Sized for the slow path, not the happy one: the analysis runs an LLM,
# and on a CPU-only deployment that is minutes. Too short and a retry re-pays
# for an analysis still in flight; too long and a worker that died mid-convert
# locks the client out of their own intake.
_CONVERSION_CLAIM_TTL = timedelta(minutes=10)


async def _renew_conversion_claim(token: str, owner: str) -> None:
    """Keep a live conversion fenced for as long as its slow AI call runs."""
    interval = max(_CONVERSION_CLAIM_TTL.total_seconds() / 3, 1)
    while True:
        await asyncio.sleep(interval)
        if not await intake_repo.renew_conversion(
            token, owner, _CONVERSION_CLAIM_TTL
        ):
            return


def _conversion_result(token: str, intake: dict) -> dict:
    """The /convert payload, rebuilt from a converted intake.

    Lets a repeat call answer with what the first call decided. Intakes
    converted before the classification was stored fall back to what step 2
    holds, so an old record replays a truthful payload rather than a null one.
    """
    return {
        "session_token":      token,
        "current_step":       5,
        "completed":          True,
        "case_id":            intake.get("case_id"),
        "ai_case_type":       intake.get("ai_case_type"),
        "user_case_type":     intake.get("user_case_type")
                              or (intake.get("step2") or {}).get("case_type"),
        "type_was_corrected": bool(intake.get("type_was_corrected")),
    }


async def convert_to_case(
    token: str,
    client_id: str,
    language: str = "en",
    urgency: str | None = None,
) -> dict:
    """Turn a finished intake into a case. Safe to call more than once.

    One intake yields at most one case. The old flow read `completed`, then ran
    a classification, a case insert and a full AI analysis before writing
    `completed` back — a check-then-act window seconds to minutes wide. Two
    convert calls in that window (a double submit, a client retry after a
    timeout, two open tabs) both passed the check and both opened a case: the
    client saw one, the other was billed for, matched to lawyers, and left
    behind with no intake pointing at it.

    The guard is now an atomic claim taken before any work, and the case is
    pinned to the intake the moment it is created.
    """
    intake = await intake_repo.find_by_token(token)
    if not intake or intake.get("client_id") != client_id:
        raise NotFoundError("Intake session")

    # A second convert REPLAYS the first one's answer rather than failing. The
    # caller whose response was lost to a dropped connection has no way to tell
    # "already converted" from "never converted", and a 422 pushed it into
    # exactly the retry loop this guard exists to stop.
    if intake.get("completed"):
        return _conversion_result(token, intake)

    missing = [i for i in range(1, 6) if intake.get(f"step{i}") is None]
    if missing:
        raise AppValidationError(f"Steps not completed: {missing}")

    owner = secrets.token_urlsafe(16)
    conversion_epoch = await intake_repo.claim_conversion(
        token, _CONVERSION_CLAIM_TTL, owner
    )
    if conversion_epoch is None:
        # Someone else holds the claim. Re-read: if they finished while we were
        # asking, the client gets the case; otherwise say so plainly, and do
        # not start a second conversion beside theirs.
        current = await intake_repo.find_by_token(token) or intake
        if current.get("completed"):
            return _conversion_result(token, current)
        raise ConflictError("This intake is already being converted — please wait")

    # Re-read after claiming. A step/evidence write that committed between the
    # first read and the claim must be included in the conversion snapshot.
    intake = await intake_repo.find_by_token(token) or intake
    heartbeat = asyncio.create_task(_renew_conversion_claim(token, owner))
    result = None
    try:
        result = await _convert_claimed_intake(
            token, client_id, intake, language, urgency, owner,
            conversion_epoch,
        )
    except Exception:
        # Release on the way out so the client can retry. `case_id` is left
        # pinned on purpose: the retry resumes on the case that already exists.
        await intake_repo.release_conversion(token, owner)
        raise
    finally:
        heartbeat.cancel()
        try:
            await heartbeat
        except asyncio.CancelledError:
            pass
    if result and result.get("ocr_review_required"):
        await intake_repo.release_conversion(token, owner)
    return result


async def _convert_claimed_intake(
    token: str,
    client_id: str,
    intake: dict,
    language: str,
    urgency: str | None,
    conversion_owner: str,
    conversion_epoch: int,
) -> dict:
    """The conversion itself. Only ever runs under a held claim."""
    step1 = intake.get("step1") or {}
    step2 = intake.get("step2") or {}
    # The language pinned at step 2 is authoritative; the request's is the
    # fallback for intakes saved before it existed.
    language = step2.get("output_language") or language
    step3 = intake.get("step3") or {}
    step4 = intake.get("step4") or {}
    step5 = intake.get("step5") or {}

    # Evidence goes first. OCR review is a prerequisite to every AI call and
    # to case creation, not a pause after we have already spent a classifier
    # call and opened a draft. Retrying after confirmation repeats only the
    # bounded/idempotent extraction; then normal conversion begins.
    evidence_text, evidence_status = await _extract_intake_evidence(
        intake.get("evidence_files") or [],
        owner_id=client_id,
        session_id=token,
        # Disabling the engine must stop NEW OCR without abandoning a review
        # that was already durably created. Otherwise a client could confirm a
        # page, retry conversion, and have that confirmed text silently ignored
        # merely because an operator toggled the flag between the two calls.
        resume_ocr_state=list(intake.get("evidence_review_state") or []),
    )
    review_required = any(
        row.get("ocr_review_required") is True for row in evidence_status
    )
    if settings.english_ocr_enabled or intake.get("evidence_review_state"):
        if not await intake_repo.save_evidence_review_state(
            token, evidence_status, conversion_owner
        ):
            raise ConflictError("Intake conversion ownership was lost")
    if review_required:
        return {
            "session_token": token,
            "current_step": 5,
            "completed": False,
            "case_id": intake.get("case_id"),
            "ai_case_type": intake.get("ai_case_type"),
            "user_case_type": (intake.get("step2") or {}).get("case_type"),
            "type_was_corrected": bool(intake.get("type_was_corrected")),
            "ocr_review_required": True,
            "ocr_files": [
                {
                    "file_id": row.get("file_id"),
                    "revision_ids": list(row.get("ocr_revision_ids") or []),
                }
                for row in evidence_status
                if row.get("ocr_review_required") is True
            ],
        }

    # Classify on the base description ONLY — before Q&A is appended.
    # Appending clarification Q&A first would pollute keyword scores because the
    # questions themselves contain domain words (e.g. civil template asks about
    # "contract" and "property value"), which biases the classifier.
    base_description = step3.get("incident_description", "")
    user_case_type   = step2.get("case_type", "civil")
    ai_view, ai_disagrees = await _ai_classify_case_type(base_description, user_case_type)
    # THE CLIENT OWNS THE CATEGORY (2026-12-08). When the client picked a
    # category card, the classifier's view is kept as a note for the lawyer and
    # never replaces the choice: the short form, the documents list and the
    # matching all belong to the category the client chose. Intakes saved
    # before `category_source` existed, and "I'm not sure" intakes, keep the
    # old rule (the AI's classification is used).
    user_owns_category = step2.get("category_source") == "user"
    if user_owns_category:
        ai_case_type, type_corrected = user_case_type, False
    else:
        ai_case_type, type_corrected = ai_view, ai_disagrees
    subtype = step2.get("subtype")
    active_form = step2.get("form") or None
    form_answers = (active_form or {}).get("answers") or {}
    if subtype and ai_case_type != user_case_type:
        if (active_form or {}).get("form_id") == "general":
            # The three general questions fit every category.
            subtype = "other"
        else:
            # A specific sub-type and its answers belong to the category they
            # were filled for; under a different category they would mislead.
            subtype, active_form, form_answers = None, None, {}

    # STRUCTURED, NOT "Q: … / A: …" (Batch 2, 2026-10-12). The answers become
    # a fact ledger: confirmed, NEGATED and unknown kept apart, each tied to
    # its question. Raw Q/A text let "Q: Is there a written contract? A: No"
    # put contract vocabulary into retrieval and let the model read a question
    # as a fact; "I don't know" seeded an analysis about a contract the client
    # never mentioned.
    understanding = build_understanding(
        story=base_description,
        clarification_qa=intake.get("clarification_qa") or [],
        jurisdiction=step1.get("province") or "",
        desired_outcome=step5.get("desired_outcome") or "",
        party_role=step1.get("party_role") or "",
        language=language or "",
        evidence_files=intake.get("evidence_files") or [],
        form_facts=intake_forms.form_facts(ai_case_type, subtype, form_answers),
    )
    # Two texts from one ledger (2026-12-09): the case description people read
    # gets plain labels; the analysis keeps the model's instructions.
    people_ledger = ledger_sections(understanding, for_people=True)
    model_ledger = ledger_sections(understanding)
    sections = [base_description, *people_ledger]

    readiness = None
    # Only answers for documents on the CURRENT list: answers given for another
    # sub-type (the client switched after answering) must not be kept on this
    # case as if they belonged to it (found by hostile QA, 2026-12-08).
    current_docs = {d["id"] for d in intake_forms.documents_for(ai_case_type, subtype, form_answers)} if subtype else set()
    doc_answers = {k: v for k, v in (step4.get("document_answers") or {}).items() if k in current_docs}
    if subtype:
        readiness = intake_forms.papers_readiness(
            ai_case_type, subtype, form_answers, doc_answers)
        missing = readiness["missing"]
        if missing:
            labels = {d["id"]: d["label"]["en"] for d in
                      intake_forms.documents_for(ai_case_type, subtype, form_answers)}
            sections.append("Suggested documents the client says they do NOT have:\n"
                            + "\n".join(f"- {labels.get(m, m)}" for m in missing))

    # Steps 4 and 5 were collected, stored, and then read by nothing: the
    # analysis ran on step 3 alone. What the client wants out of the matter,
    # what they can prove, and which side of it they are on are exactly the
    # facts that shape a recommendation, so they belong in front of the model.
    desired_outcome = (step5.get("desired_outcome") or "").strip()
    if desired_outcome:
        sections.append(f"Desired outcome:\n{desired_outcome}")

    evidence_note  = (step4.get("evidence_description") or "").strip()
    evidence_count = len(intake.get("evidence_files") or [])
    evidence_bits  = []
    if step4.get("has_evidence"):
        evidence_bits.append("The client says they hold supporting evidence.")
    if evidence_count:
        evidence_bits.append(f"{evidence_count} file(s) were uploaded during intake.")
    if evidence_note:
        evidence_bits.append(evidence_note)
    if evidence_bits:
        sections.append("Evidence:\n" + " ".join(evidence_bits))

    opposing_party = (step4.get("opposing_party") or "").strip()
    if opposing_party:
        sections.append(f"Opposing party:\n{opposing_party}")

    party_role = step1.get("party_role")
    if party_role:
        sections.append(f"The client is the {party_role} in this matter.")

    notes = (step5.get("additional_notes") or "").strip()
    if notes:
        sections.append(f"Additional notes:\n{notes}")

    description = "\n\n".join(s for s in sections if s)
    analysis_input = "\n\n".join(
        s for s in [base_description, *model_ledger, *sections[1 + len(people_ledger):]] if s)

    case_data = {
        # The client's pick when they chose a category card; otherwise the
        # AI's classification (see `user_owns_category` above).
        "case_type":            ai_case_type,
        "user_selected_type":   user_case_type,        # keep original for audit
        "type_was_corrected":   type_corrected,
        "category_source":      "user" if user_owns_category else "ai",
        "user_selected_category": user_case_type if user_owns_category else None,
        "ai_suggested_category":  ai_view,
        "subtype":              subtype,
        "intake_form":          ({"form_id": active_form.get("form_id"),
                                  "form_version": active_form.get("form_version"),
                                  "answers": form_answers,
                                  "facts": intake_forms.form_facts(ai_case_type, subtype, form_answers)}
                                 if active_form else None),
        "document_answers":     (doc_answers or None) if subtype else None,
        "papers_readiness":     readiness,
        "client_city":          step2.get("city"),
        "province":             step1.get("province"),
        # The TITLE stays the client's own account of the incident. The
        # enriched description above is analysis input; a case titled "The
        # client is the plaintiff in this matter" would read as generated.
        "title":                _case_title(base_description) or description[:80],
        "description":          description,
        # What the analysis reads (the ledger with the model's instructions);
        # kept for a retry, never shown.
        "analysis_input":       analysis_input,
        "intake_id":            intake["_id"],
        # Carried onto the case so downstream work — matching, drafting, the
        # lawyer's own view — can see which side the client is on and what they
        # asked for, instead of trying to re-derive it from prose.
        "party_role":           party_role,
        "desired_outcome":      desired_outcome or None,
        "urgency":              urgency or step2.get("urgency", "medium"),
        "has_evidence":         bool(step4.get("has_evidence")) or evidence_count > 0,
        "evidence_count":       evidence_count,
        "intake_conversion_owner": conversion_owner,
        "intake_conversion_epoch": conversion_epoch,
    }
    # Resume onto the case a previous failed attempt already opened, if there
    # is one. Creating a second case here is what turns a retry into duplicate
    # legal records for one dispute.
    #
    # TWO places to look, and the second one is the crash path.
    #
    # `intake.case_id` covers an attempt that failed AFTER pinning the case. It
    # does NOT cover a process killed between the case insert and that pin: the
    # case exists, the intake has no idea, and `uniq_case_per_intake` then
    # refuses every retry. Before this lookup that surfaced as
    # "Could not generate a unique case number — please try again", five times
    # over, for ever — a client permanently unable to convert their own intake,
    # told to retry the one thing that could never work.
    #
    # Searching by `intake_id` finds the orphan and adopts it, which is what the
    # index is for: it guarantees there is at most one, so whatever comes back
    # IS this intake's case.
    pinned_id = intake.get("case_id")
    pinned    = await case_repo.find_by_id(pinned_id) if pinned_id else None
    if not pinned:
        pinned = await case_repo.find_by_intake(intake["_id"])
        if pinned:
            logger.warning(
                "intake %s had an unpinned case %s — adopting it rather than "
                "creating a second", token, pinned["_id"])

    if pinned:
        case_id = pinned["_id"]
        # A confirmed (or hired) case is the client's now (2026-12-09): a
        # retried conversion rewrote its title, category and description.
        # What makes it the client's: they confirmed it (`confirmed_at`), or a
        # lawyer is on it. An unconfirmed orphan of a crashed conversion -- open
        # in the older model -- is still the intake's to finish.
        if pinned.get("confirmed_at") or pinned.get("lawyer_id") or pinned.get("status") in TERMINAL_CASE_STATUSES:
            raise ConflictError(
                "This case was already confirmed, so the intake can no longer change it.")
        adopted = await case_repo.update_one(
            {
                "_id": case_id,
                "confirmed_at": {"$exists": False},
                "lawyer_id": {"$in": [None, ""]},
                "$or": [
                    {"intake_conversion_epoch": {"$lt": conversion_epoch}},
                    {"intake_conversion_epoch": {"$exists": False}},
                    {"intake_conversion_epoch": conversion_epoch},
                ],
            },
            {"$set": case_data},
        )
        if not adopted:
            raise ConflictError("A newer intake conversion owns this case")
        # Re-pin: the crash path arrives here with the intake still not knowing
        # about its own case, and leaving it that way would need this recovery
        # to run again on every future attempt.
        if intake.get("case_id") != case_id:
            if not await intake_repo.attach_case(token, case_id, conversion_owner):
                raise ConflictError("Intake conversion ownership was lost")
    else:
        # DRAFT, not open. The analysis below needs a real `case_id` — it is
        # bound to one and provenance records it — so the case has to exist
        # before the client has confirmed anything. Creating it OPEN meant the
        # client was invited to "review and confirm" a case that was already
        # live, and the confirm button had nothing left to do.
        case = await create_case(client_id, case_data, status=CaseStatus.DRAFT.value)
        case_id = case["_id"]
        # Written before the AI work below, not after it: everything from here
        # to mark_completed can fail, and a case the intake does not know about
        # is a case the next attempt will duplicate.
        if not await intake_repo.attach_case(token, case_id, conversion_owner):
            raise ConflictError("Intake conversion ownership was lost")
    # Embedding is scheduled inside create_case

    # Use frontend-provided urgency if given; fall back to what the user stored in step 2
    effective_urgency = urgency or step2.get("urgency", "medium")

    # Run AI structured analysis using the AI-verified case type
    ai_data = await _run_intake_ai(
        query=analysis_input,
        case_type=ai_case_type,
        province=step1.get("province", "federal"),
        session_id=token,
        case_id=case_id,
        language=language,
        urgency=effective_urgency,
        # Carried for the audit record only. The provenance store names the
        # user whose turn it was, and an intake conversion has one.
        client_id=client_id,
        evidence_text=evidence_text,
        evidence_status=evidence_status,
        # Retrieval reads the client's own words; statute affinity reads the
        # story only (never AI-authored question text).
        retrieval_query=_with_hint(_understanding_retrieval_text(understanding),
                                   intake_forms.retrieval_hint(ai_case_type, subtype, form_answers)),
        user_text=base_description,
    )
    if isinstance(ai_data, dict):
        ai_data["intake_understanding"] = understanding
        # Before saving: a check computed after the write is never stored.
        if ai_data.get("grounding_status") not in _RETRYABLE:
            ai_data["input_fact_fidelity"] = _fact_fidelity(ai_data, understanding, evidence_text)
    if not await intake_repo.save_ai_structured_case(
        token, ai_data, conversion_owner
    ):
        raise ConflictError("Intake conversion ownership was lost")

    # A FAILED analysis is a status, not a summary (2026-10-12). Its placeholder
    # sentence used to land in `ai_summary`, where the lawyer's case context
    # read it as the AI's account of the matter. Now the case says
    # `analysis_status: failed`, keeps no summary, and the client can retry.
    analysis_failed = (ai_data or {}).get("grounding_status") in _RETRYABLE

    # Sync AI summary + verified type to case document so lawyer matching can use it
    if ai_data and ai_data.get("summary"):
        # The intake write immediately above is the fence. BaseRepository's
        # boolean reports *modified*, not *matched*, so an idempotent same-value
        # case update cannot be used as an ownership verdict.
        await case_repo.update_one(
            {"_id": case_id, "intake_conversion_owner": conversion_owner,
             "intake_conversion_epoch": conversion_epoch,
             "confirmed_at": {"$exists": False}},
            {"$set": {
                "ai_summary": None if analysis_failed else _case_summary(ai_data),
                # Batch 7: this summary went through the CPC jurisdiction step,
                # so a later read does not treat it as a legacy summary.
                "ai_summary_cpc_checked": _cpc_version(),
                "analysis_status": ("retrieval_failed" if (ai_data or {}).get("grounding_status") == "retrieval_error"
                                    else "failed" if analysis_failed else "done"),
                **({} if analysis_failed else _localized_case_fields(ai_data)),
                "case_type":  ai_case_type,
                # Written in the SAME guarded update as the summary it qualifies.
                # A separate write could land without it — and a summary that
                # outlives its caveat is exactly the failure being closed: a
                # lawyer reads a confident paragraph with no sign that two
                # thirds of the bundle was never opened.
                #
                # Sanitised by construction: counts and versions only. No
                # filenames, no paths, no extracted text.
                #
                # Built from the LOCAL extraction result, not from `ai_data`.
                # The analysis echoes the statuses back, but it can fail or come
                # from a path that never set the key — and `.get()` returning
                # None then produced a snapshot of zero, which asserts on the
                # case that nothing was uploaded. `evidence_status` is computed
                # before the model runs and is always a list, so it cannot go
                # missing because the model did.
                #
                # `uploaded_count` corroborates the empty case: no statuses AND
                # no attachments is a verified zero; no statuses WITH
                # attachments is a gap, and records UNKNOWN instead.
                "ai_evidence_coverage": snapshot_from_statuses(
                    evidence_status,
                    uploaded_count=len(intake.get("evidence_files") or []),
                ),
            }}
        )

    # Matching does NOT run here any more. A draft cannot be matched — it is
    # not a case anyone should be ranked against — so this moved to the moment
    # the client confirms. See case_service.confirm_case.

    if not await intake_repo.mark_completed(
        token,
        case_id,
        conversion_owner,
        ai_case_type=ai_case_type,
        user_case_type=user_case_type,
        type_was_corrected=type_corrected,
    ):
        raise ConflictError("Intake conversion ownership was lost")
    await case_repo.update_one(
        {"_id": case_id, "intake_conversion_owner": conversion_owner,
         "intake_conversion_epoch": conversion_epoch},
        {"$unset": {"intake_conversion_owner": ""}},
    )
    return {
        "session_token":      token,
        "current_step":       5,
        "completed":          True,
        "case_id":            case_id,
        "ai_case_type":       ai_case_type,
        "user_case_type":     user_case_type,
        "type_was_corrected": type_corrected,
    }


# How long one analysis retry holds its claim; same sizing as a conversion.
_ANALYSIS_RETRY_TTL = timedelta(minutes=10)


async def retry_analysis(token: str, client_id: str, language: str = "en") -> dict:
    """Run the AI analysis again for a converted intake whose analysis FAILED.

    Only the failed case of the client's own intake, and only while that case
    is still a draft (once confirmed it is in a lawyer's hands). One retry at a
    time: an atomic claim on the intake, released however the retry ends. A
    retry that fails again changes nothing and says so; one that succeeds
    replaces the placeholder on the intake and gives the case its summary.
    """
    intake = await intake_repo.find_by_token(token)
    if not intake or intake.get("client_id") != client_id:
        raise NotFoundError("Intake session")
    case_id = intake.get("case_id")
    if not intake.get("completed") or not case_id:
        raise ConflictError("This intake has not produced a case yet.")
    if (intake.get("ai_structured_case") or {}).get("grounding_status") not in _RETRYABLE:
        # Already analysed (a retry whose response was lost): nothing to redo.
        return {"analysis_status": "done"}
    case = await case_repo.find_by_id(case_id)
    if not case or case.get("client_id") != client_id:
        raise NotFoundError("Case")
    # A confirmed case with no lawyer yet may still have its failed analysis
    # re-run (2026-12-09): confirming from the hire dialog used to lock a
    # failed analysis in, and the lawyer received a case with no summary. The
    # write below only fills an analysis the case never had.
    if case.get("status") != CaseStatus.DRAFT.value and not (
            case.get("status") == CaseStatus.OPEN.value and not case.get("lawyer_id")):
        raise ConflictError("A lawyer is already on this case, so its analysis can no longer be re-run here.")

    # The language chosen at conversion wins over this request's, so a retry
    # (or a refresh in another app language) cannot switch it.
    language = (intake.get("ai_structured_case") or {}).get("output_language") or _output_language(language)

    owner = secrets.token_urlsafe(16)
    if not await intake_repo.claim_analysis_retry(token, owner, _ANALYSIS_RETRY_TTL):
        raise ConflictError("The analysis is already being retried — please wait.")
    try:
        evidence_text, evidence_status = await _extract_intake_evidence(
            intake.get("evidence_files") or [],
            owner_id=client_id,
            session_id=token,
            resume_ocr_state=list(intake.get("evidence_review_state") or []),
        )
        story = ((intake.get("step3") or {}).get("incident_description") or "").strip()
        # With the short form's answers, as at conversion (2026-12-09): a
        # retry dropped them, so dates and sums the client gave read as
        # unsupported.
        retry_type = case.get("case_type") or "civil"
        retry_sub = case.get("subtype") or (intake.get("step2") or {}).get("subtype")
        retry_form = (case.get("intake_form") or (intake.get("step2") or {}).get("form") or {})
        understanding = build_understanding(
            story=story or (case.get("description") or ""),
            clarification_qa=intake.get("clarification_qa") or [],
            jurisdiction=(intake.get("step1") or {}).get("province") or case.get("province") or "",
            desired_outcome=(intake.get("step5") or {}).get("desired_outcome") or "",
            party_role=(intake.get("step1") or {}).get("party_role") or "",
            language=language or "",
            evidence_files=intake.get("evidence_files") or [],
            form_facts=(intake_forms.form_facts(retry_type, retry_sub, (retry_form or {}).get("answers") or {})
                        if retry_sub else None),
        )
        ai_data = await _run_intake_ai(
            query=case.get("analysis_input") or case.get("description") or "",
            case_type=case.get("case_type") or "civil",
            province=case.get("province") or "federal",
            session_id=token,
            case_id=case_id,
            language=language,
            urgency=case.get("urgency") or "medium",
            client_id=client_id,
            evidence_text=evidence_text,
            evidence_status=evidence_status,
            retrieval_query=_with_hint(
                _understanding_retrieval_text(understanding),
                intake_forms.retrieval_hint(retry_type, retry_sub, (retry_form or {}).get("answers") or {})
                if retry_sub else ""),
            user_text=story or None,
        )
        if isinstance(ai_data, dict):
            ai_data["intake_understanding"] = understanding
        if ai_data.get("grounding_status") in _RETRYABLE:
            return {"analysis_status": "failed"}
        ai_data["input_fact_fidelity"] = _fact_fidelity(ai_data, understanding, evidence_text)
        if not await intake_repo.finish_analysis_retry(token, owner, ai_data):
            raise ConflictError("The analysis retry lost its claim — reload and try again.")
        # Matched on the case still having NO analysis, not on it still being
        # a draft. The client can confirm the case while this retry runs; the
        # draft filter then matched nothing, leaving the intake showing the new
        # analysis and the lawyer's case showing "failed" with no summary.
        # Filling in an analysis the case never had is safe after confirmation;
        # overwriting one it already has is not, and this filter never does.
        await case_repo.update_one(
            {"_id": case_id, "client_id": client_id,
             "analysis_status": {"$in": ["failed", "retrieval_failed"]}},
            {"$set": {
                "ai_summary": _case_summary(ai_data),
                # Batch 7: this summary went through the CPC jurisdiction step,
                # so a later read does not treat it as a legacy summary.
                "ai_summary_cpc_checked": _cpc_version(),
                "analysis_status": "done",
                **_localized_case_fields(ai_data),
                "ai_evidence_coverage": snapshot_from_statuses(
                    evidence_status,
                    uploaded_count=len(intake.get("evidence_files") or []),
                ),
            }},
        )
        return {"analysis_status": "done"}
    finally:
        await intake_repo.release_analysis_retry(token, owner)


_GROUNDED_GATE = ("supported", "partially_supported")
# Statuses after which "Retry analysis" may run: the analysis did not happen
# (pipeline failure) or the law library could not be searched.
_RETRYABLE = ("pipeline_failed", "retrieval_error")


def _output_language(language: str | None) -> str:
    return language if language in ("en", "ur") else "en"


async def _with_localization(analysis: dict, language: str | None) -> dict:
    """Attach the client-facing rendering of a FINISHED analysis.

    The analysis itself stays canonical English: it was judged against English
    law sections and it is what the audit record and the lawyer's AI context
    read. For an Urdu client a controlled Urdu rendering is added beside it
    (see ai/intake_localization.py); a failed rendering is recorded as such and
    the client is shown the English original.
    """
    lang = _output_language(language)
    analysis["output_language"] = lang
    if lang != "en":
        analysis["localized"] = {lang: await _render(analysis, lang)}
    analysis["localization_state"] = localization_state(analysis)
    return analysis


# A rendering that has not finished in this time is a failure (the English
# analysis is complete and safe; the client is not kept waiting on a
# translation). The worker thread is abandoned, its result discarded.
_LOCALIZATION_TIMEOUT_S = 60.0
# Shown to an Urdu client when the Urdu rendering could not be verified. Fixed
# text, never model output.
URDU_FALLBACK_NOTICE = ("ترجمے کی تصدیق نہیں ہو سکی، اس لیے یہ تجزیہ فی الحال انگریزی میں دکھایا جا رہا ہے۔ "
                        "قانونی مواد میں کوئی تبدیلی نہیں کی گئی۔")


async def _render(analysis: dict, lang: str) -> dict:
    from app.ai.intake_localization import FAIL_TIMEOUT, localize
    try:
        return await asyncio.wait_for(asyncio.to_thread(localize, analysis, lang), _LOCALIZATION_TIMEOUT_S)
    except asyncio.TimeoutError:
        logger.warning("intake localization to %s timed out", lang)
        return {"language": lang, "status": "failed", "reason": FAIL_TIMEOUT,
                "detail": f"no rendering within {_LOCALIZATION_TIMEOUT_S:.0f}s"}


def localization_state(analysis: dict) -> dict:
    """Machine-readable: what was requested, what the client is shown, why.

    A failed Urdu rendering is never presented as Urdu: the client sees the
    guarded English analysis in full (no half-translated mix) with a fixed
    Urdu notice, and the requested language stays recorded for a retry.
    """
    requested = analysis.get("output_language") or "en"
    if requested == "en":
        return {"requested": "en", "rendered": "en", "status": "not_needed"}
    loc = (analysis.get("localized") or {}).get(requested) or {}
    if loc.get("status") == "ok":
        return {"requested": requested, "rendered": requested, "status": "rendered"}
    return {"requested": requested, "rendered": "en", "status": "fallback_english",
            "reason": loc.get("reason") or "unknown", "notice": URDU_FALLBACK_NOTICE,
            "retry": "localization_only"}


async def retry_localization(analysis: dict) -> dict:
    """Re-render a finished analysis in its requested language ONLY -- no
    retrieval, no analysis, no citation change. For a fallback_english state."""
    requested = analysis.get("output_language") or "en"
    if requested == "en" or (analysis.get("localization_state") or {}).get("status") == "rendered":
        return analysis
    analysis.setdefault("localized", {})[requested] = await _render(analysis, requested)
    analysis["localization_state"] = localization_state(analysis)
    return analysis


def _cpc_version() -> str:
    from app.ai.source_currency import INTAKE_CPC_VERSION
    return INTAKE_CPC_VERSION


def _case_summary(ai_data: dict) -> str | None:
    """The lawyer-facing `ai_summary`: the summary with its CPC jurisdiction
    notice, so the caveat travels into the case and the drafter's context."""
    from app.ai.source_currency import case_summary_with_notice
    return case_summary_with_notice(ai_data)


def _jurisdiction_view(analysis: dict | None, province: str | None) -> dict | None:
    """A stored analysis as it may be SHOWN: the CPC jurisdiction step applied
    to a COPY (analyses saved before batch 6 are corrected on screen; the
    stored record is never rewritten)."""
    if not isinstance(analysis, dict) or not analysis:
        return analysis
    import copy
    from app.ai.source_currency import apply_intake_cpc
    try:
        return apply_intake_cpc(copy.deepcopy(analysis), province, basis="case_record")
    except Exception:  # noqa: BLE001 -- never break reading a case over a display step
        logger.exception("intake: jurisdiction view failed")
        return analysis


def _fidelity_sources(ai_data: dict, evidence_text: str = "") -> list[str]:
    """Sources besides the client's words that a number may come from: the
    uploaded evidence, the bound law citations (an instrument's year), and the
    deterministic currency notice built from the omission record. All are
    system-provenanced, never model text."""
    cites = " ".join(f"{c.get('statute', '')} {c.get('section', '')}"
                     for c in ai_data.get("law_citations") or [])
    return [evidence_text or "", cites, str(ai_data.get("currency_notice") or "")]


def _fact_fidelity(ai_data: dict, understanding: dict, evidence_text: str = "") -> dict:
    """Input fact fidelity of the canonical analysis (Batch 6A). Never raises."""
    try:
        from app.ai.fact_fidelity import check
        return check(summary=str(ai_data.get("summary") or ""),
                     actions=[str(a) for a in ai_data.get("recommended_actions") or []],
                     understanding=understanding, extra_sources=_fidelity_sources(ai_data, evidence_text))
    except Exception:  # noqa: BLE001 -- unchecked, never "consistent"
        logger.warning("intake: fact fidelity check failed", exc_info=True)
        from app.ai.fact_fidelity import FIDELITY_VERSION
        return {"version": FIDELITY_VERSION, "status": "unchecked", "issues": []}


def _localized_case_fields(ai_data: dict) -> dict:
    """The case's client-facing Urdu fields, only from a successful rendering."""
    out: dict = {}
    for lang, loc in ((ai_data or {}).get("localized") or {}).items():
        if (loc or {}).get("status") == "ok":
            out[f"ai_summary_localized.{lang}"] = loc.get("summary")
            out[f"ai_actions_localized.{lang}"] = list(loc.get("recommended_actions") or [])
    return out


def _with_hint(retrieval_text: str, hint: str) -> str:
    """The retrieval query plus the sub-type hint. The hint goes to the law
    search only; the analysis reads the client's own words."""
    return f"{retrieval_text}\n{hint}".strip() if hint else retrieval_text


async def _run_intake_ai(
    query: str,
    case_type: str,
    province: str,
    session_id: str,
    case_id: str,
    language: str = "en",
    urgency: str = "medium",
    client_id: str = "",
    evidence_text: str = "",
    evidence_status: list[dict] | None = None,
    retrieval_query: str | None = None,
    user_text: str | None = None,
) -> dict:
    from app.ai.graph.supervisor import intake_graph
    from app.ai.nodes.intake_evidence_gate_node import scope_issues, strip_unsupported

    # ISSUE BINDING (2026-10-13 acceptance review). A story that also asks for
    # something the corpus cannot give (a live rate, a court statistic, a
    # personal record) is split into issues, and retrieval runs on the
    # answerable issue ONLY. The gate grants "partially_supported" solely on
    # this binding; without it a mixed request is analysed on facts alone.
    scope = scope_issues(user_text or query)
    issue_scope = None
    if scope["unsupported"] and not scope["pure"] and not scope["missing_instruments"]:
        retrieval_query = strip_unsupported(retrieval_query or scope["supported_text"], scope) \
            or scope["supported_text"]
        issue_scope = {**scope, "retrieval_bound": True}

    state = {
        "query":                  query,
        "normalized_query":       "",
        "session_id":             session_id,
        "case_id":                case_id,
        "intake_evidence_text":   evidence_text,
        "intake_evidence_status": evidence_status or [],
        "case_type":              case_type,
        "case_type_confidence":   0.0,
        "complexity":             "simple",
        "urgency":                urgency,
        "province":               province,
        "province_inferred":      False,
        "language":               language,
        "classifier_case_type":   case_type,
        "classifier_confidence":  1.0,
        "classifier_scores":      {},
        "precomputed_collection_names": [],
        "routing_mode":           "single",
        "followup_intent":        None,
        "needs_clarification":    False,
        "clarification_question": "",
        "clarification_depth":    0,
        "interrupt_active":       False,
        "interrupt_question_type": "",
        "interrupt_question_text": "",
        "interrupt_step":         0,
        "interrupt_expires_at":   "",
        "web_search_enabled":     False,
        "retrieved_chunks":       [],
        "reranked_chunks":        [],
        "relevance_score":        1.0,
        "signal_variance":        0.0,
        "bm25_confidence":        0.0,
        "cache_hit":              False,
        "cache_confidence":       0.0,
        # Intake runs build_intake_graph(), which has no decision_node — the
        # verdict stays "pending" and is never read. Seeded for schema parity.
        "arbitration_output":     "pending",
        "arbitration_source":     "none",
        "arbitration_confidence": 0.0,
        "answer":                 "",
        "citations":              [],
        "generation_evidence":    [],
        "claim_assessments":      [],
        "case_law_chunks":        [],
        "tool_results":           [],
        "confidence":             0.0,
        "is_grounded":            False,
        "prev_relevance_score":   0.0,
        "prev_confidence":        0.0,
        "known_facts":            [],
        "fact_delta":             0,
        "retrieval_attempts":     0,
        "generation_attempts":    0,
        "clarification_attempts": 0,
        "convergence_status":     "pending",
        "messages":               [],
        # Intake channels (Batch 2/3): what the retriever searches with, and
        # the client's own words for named-statute affinity. Chat leaves these
        # unset and keeps its behaviour.
        "retrieval_query_supplement": retrieval_query or None,
        "user_text":              user_text or None,
        "issue_scope":            issue_scope,
        # Intake evidence policy (Batch 4): no forced weak chunks, no ungraded
        # tail reaching generation.
        "retrieval_policy":       {"purpose": "intake", "min_chunks": 0, "include_ungraded": False,
                                   "case_law": False,
                                   "max_to_grade": settings.intake_grader_window,
                                   "dense_floor": settings.intake_dense_floor},
    }

    # Minted BEFORE the graph runs, and stored on the analysis. A provenance
    # write may land in the outbox rather than the collection, so without an id
    # fixed in advance the analysis and its audit record cannot be joined until
    # delivery happens to complete.
    request_id = secrets.token_urlsafe(16)

    try:
        # A deadline for the whole run (2026-12-09): a provider that stalled
        # kept the conversion "running" for ever, its claim renewed by the
        # heartbeat, and every retry was told to wait.
        result = await asyncio.wait_for(intake_graph.ainvoke(state), timeout=INTAKE_ANALYSIS_DEADLINE)
        analysis = json.loads(result["answer"])
        # The grounding verdict was computed and then dropped on the floor here:
        # this read only `answer`, so even a correct "not grounded" never left
        # the graph. Carried through now, with the status that says WHICH of
        # verified / unverified / unchecked actually happened.
        analysis["grounded"] = bool(result.get("is_grounded"))
        analysis["grounding_status"] = result.get("grounding_status") or "unverified"

        # The evidence the analysis was actually built on. `reranked_chunks`
        # reached this function and were dropped on the floor: nothing recorded
        # WHICH sections produced the analysis, so no later reader could check
        # it against them or re-fetch them.
        analysis["law_citations"] = result.get("citations") or []
        analysis["claim_assessments"] = result.get("claim_assessments") or []
        analysis["binding_mode"] = result.get("binding_mode") or "none"
        analysis["citation_binding"] = result.get("citation_binding") or {}
        analysis["grounding_veto"] = result.get("grounding_veto")
        analysis["evidence_chunk_ids"] = [
            e.get("chunk_id", "") for e in (result.get("generation_evidence") or [])
            if e.get("chunk_id")
        ]
        analysis["provenance_request_id"] = request_id
        analysis["evidence_extraction"] = evidence_status or []
        analysis["retrieval_trace"] = result.get("retrieval_trace") or []
        analysis["uncited_legal_actions"] = result.get("uncited_legal_actions") or []
        # THE EVIDENCE GATE'S VERDICT IS THE ANALYSIS'S STATUS when no
        # admissible law was found (Batch 4): the client sees why, the case
        # carries no law and no risk reading, and a retrieval FAILURE is kept
        # apart from "no relevant law" so it can be retried.
        gate = result.get("evidence_gate") or {}
        analysis["evidence_gate"] = gate
        if gate and gate.get("status") not in _GROUNDED_GATE:
            analysis["grounding_status"] = gate["status"]
            analysis["grounded"] = False
            analysis["risk_level"] = None
            analysis["law_citations"] = []
            analysis["applicable_laws"] = []

        # THE OUTPUT CONTRACT (2026-10-13): unsupported / unbound / dead-law
        # legal steps are removed here, once, before anything is recorded,
        # localised, stored or returned -- so all four see the same analysis.
        from app.ai.intake_output_guard import enforce
        enforce(analysis, story=user_text or query)
        # The Punjab-only CPC (ai/source_currency.py, batch 6): outside a
        # confirmed-Punjab matter it is not shown as the law that applies. The
        # province here is the client's step-1 choice or the stored case's --
        # never inferred -- so "punjab" is confirmed and anything else is not.
        from app.ai.source_currency import apply_intake_cpc
        apply_intake_cpc(analysis, province, basis="case_record")

        await _record_intake_provenance(
            result, analysis, session_id, client_id, request_id)
        return await _with_localization(analysis, language)
    except Exception:
        logger.exception("Intake analysis pipeline failed for session %s", _tag(session_id))
        return {
            "summary":             "AI structuring unavailable — case created successfully.",
            "applicable_laws":     [],
            "recommended_actions": ["Consult a qualified Pakistani lawyer for advice."],
            # Nothing assessed the risk, so nothing is claimed. This was a
            # fixed "medium", which the client saw as a risk reading of their
            # case on the very screen that says the analysis did not run.
            "risk_level":          None,
            "grounded":            False,
            "grounding_status":    "pipeline_failed",
            "law_citations":       [],
            "claim_assessments":   [],
            "binding_mode":        "none",
            "evidence_chunk_ids":  [],
            "provenance_request_id": request_id,
            "evidence_extraction": evidence_status or [],
            # Kept so a retry analyses AND renders in the language chosen now.
            "output_language":     _output_language(language),
        }


async def _record_intake_provenance(
    result: dict,
    analysis: dict,
    session_id: str,
    client_id: str,
    request_id: str,
) -> None:
    """Put the intake turn in the audit store, through the EXISTING path.

    `provenance_service.build_record` is pure over state, so there is no reason
    for intake to have a provenance path of its own — the drafting endpoint
    already reuses it the same way, with a synthetic state and a prefixed
    session id.

    The answer handed over is the RENDERED analysis, not the raw JSON document.
    `_citation_grounding` measures citations by parsing the answer text, and
    pointing it at `{"summary": ...}` would have it measure the punctuation of a
    serialisation format rather than the law the analysis names.

    Never raises. An audit write must not fail the conversion it describes —
    the same contract `record_answer` itself keeps.
    """
    try:
        from app.services import provenance_service

        rendered = "\n".join([
            analysis.get("summary", "") or "",
            *(analysis.get("applicable_laws") or []),
            *(analysis.get("recommended_actions") or []),
        ]).strip()

        await provenance_service.record_answer(
            state={**result, "answer": rendered},
            session_id=f"intake:{session_id}",
            user_id=client_id,
            request_id=request_id,
            turn_type=provenance_service.TURN_ANSWER,
        )
    except Exception:
        logger.exception(
            "intake: provenance write failed for session %s (request %s)",  # tag only
            session_id, request_id)


_EVIDENCE_DIR = Path(settings.upload_root) / "evidence"
_ALLOWED_MIME = {
    "image/jpeg", "image/png", "image/gif", "image/webp",
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
_MAX_EVIDENCE_SIZE = 10 * 1024 * 1024      # 10 MB per file
# Per-INTAKE ceilings. Only a per-file limit existed, so one session could store
# an unbounded number of 10 MB files: the cap read as a storage limit and was a
# request limit. Sized for a real evidence bundle — receipts, an FIR, a couple of
# photographs — not for a document archive.
_MAX_EVIDENCE_FILES = 12
_MAX_EVIDENCE_TOTAL = 40 * 1024 * 1024     # 40 MB across the whole intake
# Read in chunks so an oversized upload is refused as it arrives.
_EVIDENCE_CHUNK = 1024 * 1024
_MAX_EVIDENCE_PROMPT_CHARS = 12_000


def _local_ocr_supports(content_type: str | None) -> bool:
    """Whether this deployment will attempt this image with local OCR."""
    if not settings.english_ocr_enabled:
        return False
    from app.ai.ocr import SUPPORTED_IMAGE_TYPES
    return str(content_type or "").lower() in SUPPORTED_IMAGE_TYPES


async def _extract_intake_evidence(
    files: list[dict], *, owner_id: str = "", session_id: str = "",
    resume_ocr_state: list[dict] | None = None,
) -> tuple[str, list[dict]]:
    """Extract bounded text from owned intake files for the analysis prompt.

    WHAT CHANGED AND WHY IT MATTERS HERE

    This used to ask one question per file — did any text come out — and record
    `readable` if it did. A bundle whose typed cover sheet sat in front of two
    scanned pages was therefore handed to the analysis as its cover sheet, marked
    fully read. The model then reasoned about a case from a title page, and
    nothing anywhere in the record said that two thirds of the evidence had not
    been seen.

    Now each file carries how much of it was read, and anything less than whole
    is reported as `partially_read` with the page counts behind it. `readable`
    has a narrower meaning than it used to: the whole document, as far as we can
    tell. Downstream consumers that only understood `readable`/`unreadable` still
    work, because `partially_read` is the honest answer where they would
    previously have been told `readable`, and the prompt builder reads the
    counts rather than the label.

    Extraction runs sequentially in bounded per-file child processes, within a
    whole-batch deadline. See `app.ai.extraction_runner`. The authenticated
    owner scopes deduplication; helper callers without one do not share work.
    """
    from app.ai import extraction_runner
    from app.ai.extraction import (
        COMPLETE, NONE, OUTCOME_SUCCEEDED, PAGE_TEXT_FOUND,
        PAGE_TEXT_SUSPECT,
    )

    statuses: list[dict] = []
    root = _EVIDENCE_DIR.resolve()

    owned: list[dict] = []
    for meta in files:
        file_id = str(meta.get("file_id") or "")
        stored = Path(meta.get("path") or "")
        try:
            resolved = stored.resolve()
            resolved.relative_to(root)
        except (OSError, ValueError):
            # Containment is decided BEFORE anything is read, and before the
            # child process is even asked about it.
            statuses.append({"file_id": file_id, "status": "invalid_path"})
            continue
        content_type = str(
            meta.get("detected_content_type") or meta.get("content_type") or ""
        )
        support = derive_analysis_support(meta)
        if _local_ocr_supports(content_type):
            support = None
        owned.append({
            "file_id": file_id,
            "path": str(resolved),
            "content_type": content_type,
            # Derived server-side, falling back to the stored content type for
            # records written before the field existed.
            "analysis_support": support,
        })

    if not owned:
        return "", statuses

    # OCR is requested explicitly. Merely enabling the setting used to change
    # nothing because the intake caller omitted this argument, leaving the
    # complete OCR implementation with no production entry point.
    ocr_requested = bool(settings.english_ocr_enabled and owner_id and session_id)
    # A persisted review checkpoint remains usable if the execution flag is
    # turned off. This never starts Tesseract: only `ocr_requested` is passed to
    # the child. It permits already-stored, current-source confirmations to
    # finish the intake rather than being stranded by an operational rollback.
    resume_by_file = {
        str(row.get("file_id")): row
        for row in (resume_ocr_state or [])
        if isinstance(row, dict) and row.get("file_id")
    }
    extracted = await extraction_runner.extract_many(
        owned,
        owner_id=owner_id,
        ocr={"enabled": True, "language": "eng"} if ocr_requested else None,
    )

    excerpts: list[str] = []
    remaining = _MAX_EVIDENCE_PROMPT_CHARS

    for item in owned:
        file_id = item["file_id"]
        result, text = extracted.get(file_id, (None, ""))
        if result is None:
            statuses.append({"file_id": file_id, "status": "unreadable"})
            continue

        confirmed_ocr_text = ""
        ocr_all_confirmed = False
        ocr_page_count = 0
        confirmed_ocr_pages: set[int] = set()
        ocr_summary = None
        resume_record = resume_by_file.get(file_id)
        ocr_state_available = bool(
            owner_id and session_id and (ocr_requested or resume_record)
        )
        if ocr_state_available:
            from app.ai import ocr as ocr_engine
            from app.services import ocr_service

            if ocr_requested:
                ocr_summary = await ocr_service.run_ocr_for_file(
                    owner_id=owner_id,
                    session_id=session_id,
                    file_id=file_id,
                    path=item["path"],
                    content_type=item["content_type"],
                    extraction_result=result,
                    ocr_pages=result.ocr_pages,
                )
            source_sha = ocr_engine.source_digest(item["path"])
            if source_sha:
                pinned_revisions = (
                    list(ocr_summary.get("review_revisions") or [])
                    if ocr_summary is not None
                    else list((resume_record or {}).get("ocr_revision_ids") or [])
                )
                (
                    confirmed_ocr_text,
                    ocr_all_confirmed,
                    ocr_page_count,
                    confirmed_ocr_pages,
                ) = (
                    await ocr_service.confirmed_text_for_file(
                        owner_id=owner_id,
                        file_id=file_id,
                        source_sha256=source_sha,
                        revision_ids=pinned_revisions,
                    )
                )

        native_text_pages = {
            int(page.number)
            for page in result.page_reports
            if page.state in (PAGE_TEXT_FOUND, PAGE_TEXT_SUSPECT)
        }
        if result.page_reports:
            effective_pages_with_text = len(
                native_text_pages | confirmed_ocr_pages
            )
        else:
            effective_pages_with_text = (
                result.pages_with_text + len(confirmed_ocr_pages)
            )
        if result.pages_total is not None:
            effective_pages_with_text = min(
                result.pages_total, effective_pages_with_text
            )

        record = {
            "file_id": file_id,
            "completeness": result.completeness,
            "pages_total": result.pages_total,
            "pages_attempted": result.pages_attempted,
            # This describes text actually supplied to analysis: trusted native
            # text plus hash-verified, human-confirmed OCR. Engine output that
            # is still awaiting review never increments it.
            "pages_with_text": effective_pages_with_text,
            # Pages that DID carry a text layer which could not be decoded. A
            # separate count from `pages_failed`: nothing failed, and the page
            # is not blank — the glyphs simply carry no character information.
            # Collapsing it into either one would misstate what happened and
            # what would help.
            "pages_text_untrusted": result.pages_text_untrusted,
            "pages_failed": result.pages_failed,
            "pages_skipped": result.pages_skipped,
            "processing_coverage": result.processing_coverage,
            "text_yielding_page_ratio": (
                effective_pages_with_text / result.pages_attempted
                if result.pages_attempted else None
            ),
            "extractor_version": result.extractor_version,
            "config_version": result.config_version,
        }
        if result.limitations:
            record["limitations"] = list(result.limitations)
        if result.error_code:
            record["error_code"] = result.error_code

        if ocr_summary and ocr_summary.get("status") not in (
            "ocr_disabled", "ocr_not_needed"
        ):
            record["ocr_status"] = ocr_summary.get("status")
            record["ocr_revision_ids"] = list(
                ocr_summary.get("review_revisions") or []
            )
        if ocr_page_count:
            # On a flag-off resume there is intentionally no new run summary;
            # the existing rows are the authority. The engine outcome remains
            # unconfirmed even after review because confirmedness is a separate
            # human state, not a rewrite of what the engine did.
            record.setdefault("ocr_status", "ocr_completed_unconfirmed")
            record.setdefault(
                "ocr_revision_ids",
                list((resume_record or {}).get("ocr_revision_ids") or []),
            )
            record["ocr_pages"] = ocr_page_count
            record["ocr_review_required"] = bool(
                ocr_page_count and not ocr_all_confirmed
            )
            record["ocr_confirmed"] = bool(ocr_page_count and ocr_all_confirmed)

        # Only the separately stored human-confirmed value crosses this seam.
        # The engine's original `result.ocr_pages[*].text` never does.
        native_text = (text or "").strip()
        stripped = "\n\n".join(
            part for part in (native_text, confirmed_ocr_text.strip()) if part
        )
        if not stripped:
            # A format no extractor can read is NOT a failure, and calling it
            # one tells the client to re-upload something that will fail the
            # same way. Kept distinct so the six presentation states survive
            # analysis, not just the upload response.
            if result.error_code == "unextractable_text_encoding":
                # The file HAS a text layer; it simply does not decode. Distinct
                # from "no text could be extracted", because the remedy differs:
                # re-uploading the same PDF fails identically, and so would a
                # scan while Urdu OCR is unavailable. What helps is typed text
                # or an English translation.
                record["status"] = "unextractable_encoding"
            elif item.get("analysis_support") == "storage_only" or result.error_code in (
                    "legacy_doc_format", "image_no_text_extraction"):
                record["status"] = "storage_only"
            elif result.error_code == "file_missing":
                record["status"] = "missing"
            else:
                record["status"] = "unreadable"
            record["truncated"] = False
            statuses.append(record)
            continue

        if remaining <= 0:
            # Extracted fine; omitted because the PROMPT ran out of room. A
            # different fact from "could not be read", and kept distinct so the
            # client can be told which one happened.
            record["status"] = "omitted_limit"
            record["truncated"] = True
            statuses.append(record)
            continue

        excerpt = stripped[:remaining]
        prompt_truncated = len(excerpt) < len(stripped)
        remaining -= len(excerpt)

        header = f"[file {file_id}]"
        if result.completeness != COMPLETE:
            # The warning travels INSIDE the prompt text, beside the excerpt it
            # qualifies. A note kept only in the status list would be a record
            # that the model never saw.
            header += "\n[WARNING: " + _evidence_gap_sentence(
                result, confirmed_ocr_pages=confirmed_ocr_pages
            ) + "]"
        excerpts.append(header + "\n" + excerpt)

        record["status"] = (
            "readable" if result.completeness == COMPLETE else "partially_read")
        record["truncated"] = prompt_truncated
        statuses.append(record)

    # WHAT THE MODEL WAS NOT GIVEN, BY CATEGORY.
    #
    # A file that produced no text was simply skipped, so the prompt looked
    # identical to a client who never uploaded it. Listing them is not enough on
    # its own either: "not read" covers three situations with three different
    # remedies, and collapsing them tells the client to re-upload a file that
    # will always fail, or to shorten a bundle that was actually unreadable.
    #
    # Listed by id and reason only. Filenames are the client's own text and have
    # no business inside an untrusted-data block.
    blocks = list(excerpts)

    def _block(rows, heading, instruction):
        if not rows:
            return
        lines = "\n".join(
            f"- file {r['file_id']}: {_UNREAD_REASONS.get(r.get('status'), 'not read')}"
            for r in rows)
        blocks.append("[" + heading + "]\n" + lines + "\n" + instruction)

    _block(
        [s for s in statuses if s.get("status") == "omitted_limit"],
        "OMITTED FOR LENGTH — read successfully, but not shown to you",
        "These were readable. Their contents are simply absent here, so do not "
        "treat their subject matter as unevidenced.")
    _block(
        [s for s in statuses
         if s.get("status") in ("storage_only", "unextractable_encoding")],
        "NOT ANALYSABLE — stored, but this cannot be read at all",
        "Nothing is wrong with these files. Do not ask the client to upload the "
        "same format again, and do not suggest a scan or photo: Urdu OCR is not "
        "available, so ask for typed text or an English translation.")
    _block(
        [s for s in statuses
         if s.get("status") in ("unreadable", "missing", "invalid_path")],
        "COULD NOT BE READ — extraction failed",
        "Treat the evidence as incomplete and say plainly that these could not "
        "be read.")

    # A file counted as fully read can still have been cut by the prompt budget.
    # Without this the model is told the document was read in full and shown
    # only part of it — the most confident possible version of a partial answer.
    truncated = [s for s in statuses if s.get("truncated")]
    if truncated:
        ids = ", ".join(str(s["file_id"]) for s in truncated)
        blocks.append(
            "[TRUNCATED — you were shown only the beginning of these files]\n"
            + "- " + ids + "\n"
            + "Do not state or imply that you have seen these documents in full.")

    return "\n\n".join(blocks), statuses


#: Why a file contributed nothing, in words the model can repeat to a client.
_UNREAD_REASONS = {
    "unreadable": "could not be read (no text could be extracted)",
    "missing": "is recorded but missing from storage",
    "invalid_path": "could not be located",
    "storage_only": "is stored but its format cannot be read for analysis",
    "unextractable_encoding": (
        "uses an unsupported legacy Urdu text encoding that cannot be read, and "
        "Urdu OCR is not currently available — it needs typed text or an "
        "English translation"),
    "omitted_limit": ("was read successfully but left out because the analysis "
                      "reached its length limit"),
}

def _evidence_gap_sentence(
    result, *, confirmed_ocr_pages: set[int] | None = None
) -> str:
    """What was not read, in words, for the analysis prompt.

    Never calls a page a scan. An image reference tells us there is something we
    cannot read, not what it is.
    """
    bits = []
    confirmed_pages = set(confirmed_ocr_pages or set())
    native_pages = {
        int(page.number)
        for page in result.page_reports
        if page.state in ("text_found", "text_suspect")
    }
    pages_with_analysis_text = native_pages | confirmed_pages
    untrusted = getattr(result, "pages_text_untrusted", 0) or 0
    if result.pages_total:
        # Untrusted pages are NOT blank pages. Reporting them as "produced no
        # text" points the client at the wrong remedy: re-supplying the same
        # born-digital file will produce the same undecodable glyphs.
        read_count = (
            len(pages_with_analysis_text)
            if result.page_reports
            else result.pages_with_text + len(confirmed_pages)
        )
        blank = max(0, result.pages_total - read_count - untrusted)
        if blank:
            bits.append(f"{blank} of {result.pages_total} pages produced no text")
        if untrusted:
            bits.append(
                f"{untrusted} of {result.pages_total} pages use an unsupported "
                "legacy Urdu text encoding and could not be read")
    if result.pages_skipped:
        bits.append(f"{result.pages_skipped} pages were not processed")
    if result.pages_failed:
        bits.append(f"{result.pages_failed} pages could not be read")
    if any(
        p.images_present and int(p.number) not in confirmed_pages
        for p in result.page_reports
    ):
        bits.append("some pages contain images whose contents cannot be read")
    elif confirmed_pages and not bits:
        bits.append(
            "the reviewed OCR covers the page text, but visual layout and "
            "non-text details were not interpreted"
        )
    for note in result.limitations:
        if note.startswith("unsupported_part:"):
            bits.append(f"{note.split(':', 1)[1]} were not read")
    if not bits:
        bits.append("this document may not have been read in full")
    return (
        "This document was only partially read — "
        + "; ".join(bits)
        + ". Do not assume the unread parts are unimportant, and say so in your "
          "answer rather than presenting this as the complete document."
    )


async def _read_bounded(file, limit: int) -> bytes:
    """Read at most `limit` bytes, refusing anything larger.

    `await file.read()` buffered the ENTIRE body before the size check, so
    rejecting a 2 GB upload meant first holding 2 GB in memory — the check
    protected the disk and not the process. Reading a chunk past the limit is
    enough to know it is too big.
    """
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(_EVIDENCE_CHUNK)
        if not chunk:
            break
        total += len(chunk)
        if total > limit:
            raise AppValidationError("File too large — maximum size is 10 MB")
        chunks.append(chunk)
    return b"".join(chunks)


MAX_CLIENT_EVIDENCE_BYTES = 200 * 1024 * 1024


def _clean_filename(name) -> str:
    """A display name only: the last path part, no control characters, at
    most 120 characters."""
    import re as _re
    base = str(name or "file").replace("\\", "/").split("/")[-1]
    base = _re.sub(r"[\x00-\x1f\x7f<>]", "", base).strip() or "file"
    return base[:120]


def _tag(token) -> str:
    """A short, non-reversible tag for a session token in logs."""
    import hashlib as _h
    return _h.sha256(str(token or "").encode()).hexdigest()[:10]


async def upload_evidence(token: str, client_id: str, file, doc_id: str | None = None) -> dict:
    import aiofiles

    intake = await intake_repo.find_by_token(token)
    if not intake or intake.get("client_id") != client_id:
        raise NotFoundError("Intake session")
    # Which suggested document this file is for (2026-12-08), so the checklist
    # still shows it beside that item after a refresh. Only an id on the
    # CURRENT list for the saved sub-type is accepted; anything else is refused
    # rather than stored as a dangling label.
    if doc_id is not None:
        doc_id = doc_id.strip() or None
    doc_for = None
    if doc_id is not None:
        s2 = intake.get("step2") or {}
        # The sub-type the file was attached UNDER. A later switch to another
        # sub-type must not silently count it as that sub-type's document,
        # even when the id is the same (a khula nikah nama is not a
        # maintenance one by default).
        # No category saved yet ("I'm not sure" before the story): no label to
        # pin, so the file is linked by its document id alone.
        doc_for = (f"{s2.get('case_type')}.{s2.get('subtype') or 'other'}"
                   if s2.get("case_type") else None)
        allowed = {d["id"]: d for d in intake_forms.documents_for(
            s2.get("case_type"), s2.get("subtype"), (s2.get("form") or {}).get("answers"))}
        # The general documents fit every case: the client may still be on
        # "I'm not sure" in the browser while an older choice is saved.
        allowed.update({d["id"]: d for d in intake_forms.DOCUMENTS["general"] if d["id"] not in allowed})
        if doc_id not in allowed:
            raise AppValidationError("That document is not on this case's list.")
        if not allowed[doc_id].get("upload", True):
            raise AppValidationError("This document is not uploaded — show the original to your lawyer.")
    # A converted intake takes no more evidence. `save_step` has always refused
    # a completed intake and this did not, so a file could be attached to a
    # session whose case had already been analysed — arriving too late to be
    # part of the analysis it was uploaded for, with nothing saying so.
    if intake.get("completed"):
        raise AppValidationError(
            "This intake has already been converted to a case — upload further "
            "documents from the case page instead."
        )

    existing = list(intake.get("evidence_files") or [])
    if len(existing) >= _MAX_EVIDENCE_FILES:
        raise AppValidationError(
            f"You can attach at most {_MAX_EVIDENCE_FILES} files to one intake. "
            "Remove one before adding another."
        )

    content = await _read_bounded(file, _MAX_EVIDENCE_SIZE)

    used = sum(int(f.get("size") or 0) for f in existing)
    if used + len(content) > _MAX_EVIDENCE_TOTAL:
        raise AppValidationError(
            f"That would exceed the {_MAX_EVIDENCE_TOTAL // (1024 * 1024)} MB "
            "total for one intake. Remove a file before adding another."
        )

    # Validate by actual file contents, not the client-supplied Content-Type header
    detected_mime = detect_mime(content[:16])
    if detected_mime not in _ALLOWED_MIME:
        raise AppValidationError("File type not allowed. Accepted: PDF, Word, JPEG, PNG, GIF, WebP")

    # A ZIP is a Word file only if it holds one (2026-12-09): any archive
    # passed as .docx -- a spreadsheet, an app, a zip bomb.
    if detected_mime == "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
        import io
        import zipfile
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as z:
                names = set(z.namelist())
                if "word/document.xml" not in names or len(names) > 2000:
                    raise ValueError
        except Exception:  # noqa: BLE001
            raise AppValidationError("That file is not a Word document. Accepted: PDF, Word, JPEG, PNG, GIF, WebP")
    # A cap per CLIENT, not only per intake (2026-12-09): new intakes were
    # unlimited, so one client could store any amount.
    used = await intake_repo.client_evidence_bytes(client_id)
    if used + len(content) > MAX_CLIENT_EVIDENCE_BYTES:
        raise AppValidationError(
            "You have reached the storage limit for uploaded files. Delete files from unfinished intakes and try again.")

    save_dir = _EVIDENCE_DIR / token
    save_dir.mkdir(parents=True, exist_ok=True)

    file_id = uuid.uuid4().hex
    # Extension from the DETECTED type — never from the client filename.
    suffix  = ext_for_mime(detected_mime)
    save_path = save_dir / f"{file_id}{suffix}"

    async with aiofiles.open(save_path, "wb") as f:
        await f.write(content)

    file_meta = {
        "file_id":      file_id,
        # Cleaned and capped (2026-12-09): the raw name reached a chat
        # prompt and had no length limit.
        "filename":     _clean_filename(file.filename),
        "content_type": detected_mime,
        "size":         len(content),
        "path":         str(save_path),
    }
    if doc_id:
        file_meta["doc_id"] = doc_id
        if doc_for:
            file_meta["doc_for"] = doc_for
    # PERSISTED, not just returned. The upload response carried this and the
    # stored record did not, so the moment the page reloaded a legacy .doc or an
    # image stopped saying "stored, not analysed" and started saying "could not
    # be read" — a different and wrongly alarming claim about a file that is
    # perfectly fine.
    if detected_mime in _STORAGE_ONLY_MIMES and not _local_ocr_supports(detected_mime):
        file_meta["analysis_support"] = "storage_only"
    # THE FILE IS ON DISK BEFORE THE RECORD EXISTS. If the record write fails,
    # the bytes are stored with nothing pointing at them — unreachable by the
    # client, uncounted by the quota, and invisible to any later cleanup. The
    # upload has already failed from the caller's side; leaving the file behind
    # turns that into a permanent leak, so it is removed on the way out.
    try:
        stored = await intake_repo.add_evidence_file(
            token, file_meta, _MAX_EVIDENCE_FILES, _MAX_EVIDENCE_TOTAL
        )
        if not stored:
            raise ConflictError(
                "The intake changed while this file was uploading. It may be "
                "converting, completed, or at its evidence limit. Reload and try again."
            )
    except Exception:
        try:
            save_path.unlink(missing_ok=True)
        except OSError:
            logger.exception("could not remove orphaned evidence file %s", save_path)
        raise

    result = {
        "file_id":      file_id,
        "filename":     file.filename,
        "size":         len(content),
        "content_type": detected_mime,
        **({"doc_id": doc_id} if doc_id else {}),
        **({"doc_for": doc_for} if doc_id and doc_for else {}),
    }

    # LEGACY .doc IS STORED, NOT ANALYSED — and the client is told so HERE.
    #
    # Its OLE2 magic is allow-listed at upload and no extractor has ever been
    # able to read it, so it used to upload silently and the client discovered
    # at the analysis screen that it had contributed nothing. Refusing the
    # upload instead would be worse: the file is still theirs, it is still
    # evidence, and their lawyer can still open it.
    #
    # So it is kept, downloadable, and deliberately storage-only — with the
    # limitation stated at the moment of upload, which is the moment they can
    # cheaply do something about it.
    notice = (_STORAGE_ONLY_NOTICES.get(detected_mime)
              if not _local_ocr_supports(detected_mime) else None)
    if notice:
        result["analysis_support"] = "storage_only"
        result["notice"] = notice

    return result


#: Formats accepted at upload that NO extractor can read. Both were silently
#: accepted and only revealed themselves at the analysis screen, after the
#: client had finished the questionnaire — the moment they could least cheaply
#: do anything about it.
#:
#: Refusing the upload would be worse. The file is still their evidence, their
#: lawyer can still open it, and discarding it to avoid an awkward message loses
#: something real. So it is kept, downloadable, and deliberately storage-only,
#: with the limitation stated at upload.
_STORAGE_ONLY_MIMES = STORAGE_ONLY_MIMES

_STORAGE_ONLY_NOTICES = {
    "application/msword": (
        "Saved, but legacy Word (.doc) files cannot be read for analysis. "
        "Upload a .docx or PDF copy if you want its contents considered. "
        "This file stays attached and can still be downloaded."
    ),
    **{
        mime: (
            "Saved, but images cannot be read for analysis — there is no text "
            "recognition in this system. Type the key details into your "
            "description, or upload a text-based PDF. This file stays attached "
            "and can still be downloaded."
        )
        for mime in ("image/jpeg", "image/png", "image/gif", "image/webp")
    },
}


async def unlink_evidence_document(token: str, client_id: str, file_id: str) -> dict:
    """Keep a file as general evidence: drop which checklist item it was for.

    The client's answer when a file attached under one sub-type is left over
    after switching to another. The file itself is untouched.
    """
    intake = await intake_repo.find_by_token(token)
    if not intake or intake.get("client_id") != client_id:
        raise NotFoundError("Intake session")
    if intake.get("completed"):
        raise AppValidationError("This intake has already been converted to a case.")
    if not any(f.get("file_id") == file_id for f in intake.get("evidence_files") or []):
        raise NotFoundError("Evidence file")
    await intake_repo.update_one(
        {"session_token": token, "completed": {"$ne": True},
         "conversion_claim_owner": {"$exists": False},
         "evidence_files.file_id": file_id},
        {"$unset": {"evidence_files.$.doc_id": "", "evidence_files.$.doc_for": ""}},
    )
    return {"file_id": file_id, "doc_id": None}


async def _find_evidence(token: str, client_id: str, file_id: str) -> tuple[dict, dict]:
    """The intake and the one evidence entry, or raise. Ownership checked here."""
    intake = await intake_repo.find_by_token(token)
    if not intake or intake.get("client_id") != client_id:
        raise NotFoundError("Intake session")
    entry = next(
        (f for f in (intake.get("evidence_files") or []) if f.get("file_id") == file_id),
        None,
    )
    if entry is None:
        raise NotFoundError("Evidence file")
    return intake, entry


async def _intake_for_case_lawyer(case_id: str, lawyer_id: str) -> tuple[dict, dict]:
    """The case and its intake, for the lawyer ON the case (hired) only.
    Anyone else reads it as missing (2026-12-09)."""
    case = await case_repo.find_by_id(case_id)
    if not case or case.get("lawyer_id") != lawyer_id:
        raise NotFoundError("Case")
    intake = None
    if case.get("intake_id"):
        intake = await intake_repo.find_one({"_id": case["intake_id"]})
    if not intake:
        intake = await intake_repo.find_one({"case_id": case_id})
    if not intake or intake.get("client_id") != case.get("client_id"):
        raise NotFoundError("Intake")
    return case, intake


async def case_intake_for_lawyer(case_id: str, lawyer_id: str) -> dict:
    """What the client's intake produced, for their hired lawyer (2026-12-09):
    the lawyer saw only a title, and could open none of the client's files."""
    case, intake = await _intake_for_case_lawyer(case_id, lawyer_id)
    s1, s5 = intake.get("step1") or {}, intake.get("step5") or {}
    return {
        "case_id": case_id,
        "summary": case.get("ai_summary"),
        "summary_stale": bool(case.get("ai_summary_stale")),
        "description": case.get("description"),
        "subtype": case.get("subtype"),
        "party_role": s1.get("party_role"),
        "desired_outcome": s5.get("desired_outcome") or case.get("desired_outcome"),
        "papers_readiness": case.get("papers_readiness"),
        "evidence": [
            {"file_id": f.get("file_id"), "filename": f.get("filename"),
             "content_type": f.get("content_type"), "size": f.get("size")}
            for f in intake.get("evidence_files") or [] if f.get("file_id")
        ],
    }


async def case_evidence_file_for_lawyer(case_id: str, lawyer_id: str, file_id: str):
    _case, intake = await _intake_for_case_lawyer(case_id, lawyer_id)
    return await get_evidence_file(intake.get("session_token"), intake.get("client_id"), file_id)


async def get_evidence_file(token: str, client_id: str, file_id: str) -> tuple[Path, str, str]:
    """Resolve an uploaded file for download. Returns (path, filename, mime).

    There was no way to read an uploaded file back. A client could attach
    evidence and then never see it again, and nothing could verify that what was
    stored is what they meant to send.

    The path comes from the RECORD, never from the request, and is confined to
    the evidence directory — `file_id` reaches this function from a URL, and a
    stored path is the only thing that should decide which bytes are returned.
    """
    _, entry = await _find_evidence(token, client_id, file_id)

    stored = Path(entry.get("path") or "")
    try:
        resolved = stored.resolve()
        resolved.relative_to(_EVIDENCE_DIR.resolve())
    except (OSError, ValueError):
        # A record pointing outside the evidence root is corrupt, not a file to
        # serve. Refused rather than read.
        logger.error("evidence record %s has an out-of-tree path", file_id)
        raise NotFoundError("Evidence file")

    if not resolved.is_file():
        raise NotFoundError("Evidence file")

    # Re-sniff on read so records created before detected MIME was stored do
    # not keep serving a browser-controlled Content-Type forever.
    try:
        with resolved.open("rb") as handle:
            served_mime = detect_mime(handle.read(16))
    except OSError:
        raise NotFoundError("Evidence file")
    if served_mime not in _ALLOWED_MIME:
        served_mime = "application/octet-stream"
    return (resolved, entry.get("filename") or "evidence", served_mime)


async def get_evidence_ocr_review(
    token: str, client_id: str, file_id: str
) -> list[dict]:
    """Current-source OCR text for its owner's explicit review."""
    from app.services import ocr_service

    intake, _ = await _find_evidence(token, client_id, file_id)
    checkpoint = next(
        (
            row for row in (intake.get("evidence_review_state") or [])
            if row.get("file_id") == file_id
        ),
        None,
    )
    if checkpoint is None:
        # Only the conversion checkpoint defines which immutable revisions the
        # client is being asked to review. Showing arbitrary current rows here
        # would create a preview that the confirmation endpoint correctly
        # refuses to accept.
        raise NotFoundError("OCR review")
    path, _, _ = await get_evidence_file(token, client_id, file_id)
    return await ocr_service.review_pages_for_file(
        owner_id=client_id,
        file_id=file_id,
        path=str(path),
        revision_ids=(list(checkpoint.get("ocr_revision_ids") or [])
                      if checkpoint is not None else None),
    )


async def confirm_evidence_ocr_page(
    token: str,
    client_id: str,
    file_id: str,
    revision_id: str,
    *,
    source_sha256: str,
    text_sha256: str,
    confirmed_text: str,
) -> dict:
    """Confirm/correct one OCR page without trusting browser ownership."""
    from app.services import ocr_service

    intake, _ = await _find_evidence(token, client_id, file_id)
    if intake.get("completed"):
        raise ConflictError("This intake analysis is already complete")
    checkpoint = next(
        (
            row for row in (intake.get("evidence_review_state") or [])
            if isinstance(row, dict) and row.get("file_id") == file_id
        ),
        None,
    )
    pinned_ids = {
        str(value) for value in ((checkpoint or {}).get("ocr_revision_ids") or [])
    }
    if checkpoint is None or str(revision_id) not in pinned_ids:
        # A revision owned by this client but belonging to an older run is not
        # the page this intake is waiting for.  Confirming it would create a
        # truthful audit row that the conversion can never consume, while the
        # UI misleadingly reports progress.  The durable checkpoint, not a
        # browser-supplied id, decides which revisions are confirmable.
        raise NotFoundError("OCR revision")
    path, _, _ = await get_evidence_file(token, client_id, file_id)
    return await ocr_service.confirm_page(
        owner_id=client_id,
        file_id=file_id,
        revision_id=revision_id,
        path=str(path),
        source_sha256=source_sha256,
        ocr_text_sha256=text_sha256,
        confirmed_text=confirmed_text,
    )


async def delete_evidence_file(token: str, client_id: str, file_id: str) -> dict:
    """Remove an uploaded file — the record AND the bytes.

    The UI's ✕ filtered a React array and nothing else, so a removed file stayed
    on disk and in the intake for ever: the client believed it was gone, the
    quota still counted it, and the analysis still described it.

    A deletion claim is taken before either store changes. It excludes
    conversion, so a conversion that won the race leaves both the source and
    reviewed OCR intact. Derived OCR then goes first so a database failure
    leaves the visible source intact and retryable. The intake record goes
    before the source bytes: a record with no file is visible and recoverable;
    a file with no record is an invisible orphan.
    """
    intake, entry = await _find_evidence(token, client_id, file_id)
    if intake.get("completed"):
        raise AppValidationError(
            "This intake has already been converted — its evidence is part of "
            "the case record and cannot be removed here."
        )

    if not await intake_repo.claim_evidence_deletion(token, file_id):
        raise ConflictError(
            "The intake is being converted or another evidence file is being "
            "removed. Reload and try again."
        )

    # OCR rows contain a second copy of the evidence text. Remove them before
    # unlinking the source entry so a database failure leaves a retryable,
    # visible file rather than invisible derived text with no deletion route.
    from app.repositories.ocr_revision_repo import ocr_revision_repo
    try:
        await ocr_revision_repo().delete_for_file(
            owner_id=client_id, file_id=file_id
        )
    except Exception:
        # No destructive step completed, so make conversion and a later retry
        # possible again. The exception is intentionally allowed to propagate.
        await intake_repo.release_evidence_deletion(token, file_id)
        raise

    if not await intake_repo.remove_evidence_file(token, file_id):
        current = await intake_repo.find_by_token(token)
        if current and not any(
            str(row.get("file_id")) == str(file_id)
            for row in (current.get("evidence_files") or [])
        ):
            # A concurrent retry completed the same idempotent deletion.
            pass
        else:
            await intake_repo.release_evidence_deletion(token, file_id)
            raise ConflictError(
                "The intake changed before this file could be removed. Reload and try again."
            )

    stored = Path(entry.get("path") or "")
    try:
        resolved = stored.resolve()
        resolved.relative_to(_EVIDENCE_DIR.resolve())
        resolved.unlink(missing_ok=True)
    except (OSError, ValueError):
        # The record is already gone, which is what the client asked for. A file
        # left behind is a cleanup problem, not a failed request.
        logger.warning("evidence %s unlinked from the intake but not from disk", file_id)

    return {"file_id": file_id, "deleted": True}


def _public_evidence(files: list[dict] | None,
                     extraction: list[dict] | None = None) -> list[dict]:
    """Evidence metadata a browser may see.

    `path` is dropped. It is the absolute location on the server's disk, of no
    use to the client, and handing it out discloses the upload root and the
    file-naming scheme to anyone who asks for their own intake.

    `extraction` is the per-file record produced at conversion. Merging it here
    is what lets a restored intake say "3 of 5 pages produced no text" beside
    the file it happened to, rather than leaving the client to infer it from an
    analysis that reads as though it saw everything.
    """
    by_id = {
        str(e.get("file_id")): e
        for e in (extraction or [])
        if e.get("file_id")
    }

    out = []
    for f in (files or []):
        if not f.get("file_id"):
            continue
        entry = {
            "file_id":      f.get("file_id", ""),
            "filename":     f.get("filename", ""),
            "content_type": f.get("content_type"),
            "size":         f.get("size"),
        }
        if f.get("doc_id"):
            entry["doc_id"] = f["doc_id"]
            if f.get("doc_for"):
                entry["doc_for"] = f["doc_for"]
        record = by_id.get(str(f.get("file_id")))
        # Derived server-side and returned on EVERY read, not only in the upload
        # response. Without it a reload turned "stored, not analysed" into
        # "could not be read" — a wrongly alarming claim about a fine file.
        support = derive_analysis_support(f)
        if _local_ocr_supports(f.get("content_type")) or (
            record and (record.get("ocr_status") or record.get("ocr_confirmed"))
        ):
            support = None
        if support:
            entry["analysis_support"] = support
            entry["notice"] = _STORAGE_ONLY_NOTICES.get(
                str(f.get("content_type") or ""))

        if record:
            entry.update({
                "extraction_status": record.get("status"),
                "completeness":      record.get("completeness"),
                # Counters are passed through AS STORED. `None` means the
                # extractor could not determine the count, which is not zero —
                # coercing it would let "unknown" render as "0 of 5 pages had
                # text", a definite claim built from an absence.
                "pages_total":       record.get("pages_total"),
                "pages_with_text":   record.get("pages_with_text"),
                "pages_text_untrusted": record.get("pages_text_untrusted"),
                "pages_failed":      record.get("pages_failed"),
                "pages_skipped":     record.get("pages_skipped"),
                "prompt_truncated":  bool(record.get("truncated")),
                "limitations":       list(record.get("limitations") or []),
                "ocr_status":        record.get("ocr_status"),
                "ocr_review_required": bool(record.get("ocr_review_required")),
                "ocr_confirmed":     bool(record.get("ocr_confirmed")),
                "ocr_pages":         record.get("ocr_pages"),
            })
        out.append(entry)
    return out


async def get_resumable_intake(client_id: str) -> dict | None:
    """The intake this client should be put back into, if any.

    WHY THIS EXISTS
    ---------------
    Resuming used to depend entirely on a token in one browser's localStorage.
    That token is cleared on sign-out, lost when site data is cleared, and
    absent on a second device — and after conversion it is the ONLY route to a
    draft case awaiting confirmation. So logging out between converting and
    confirming left a real case its owner could never confirm and the UI could
    never find: permanently orphaned, with nothing reporting it.

    The server knows which intakes are unfinished. It should be the one to say.

    WHICH ONE
    ---------
    A converted intake whose case is still a DRAFT wins over an unfinished one,
    however old. The draft is the state with something at stake — a case already
    analysed, waiting on one click — while an unfinished intake has lost only
    typing. Within each group, most recently touched first.

    An intake with nothing in it is never offered: a session that was started
    and abandoned before step 1 is indistinguishable from starting fresh, and
    resuming one would just be a confusing no-op.
    """
    # Query the two semantic states directly. A limit on "recent intakes" can
    # bury an older converted draft under abandoned sessions, despite the
    # product rule that a real draft case always wins.
    draft_ids = await case_repo.find_draft_ids_for_client(client_id)
    pending_draft = await intake_repo.find_latest_for_draft_cases(
        client_id, draft_ids
    )
    unfinished = await intake_repo.find_latest_unfinished(client_id)
    chosen = pending_draft or unfinished
    if chosen is None:
        return None
    return await get_intake(chosen["session_token"], client_id)


def _live_claim(owner, until) -> bool:
    if not owner:
        return False
    if not isinstance(until, datetime):
        return True
    if until.tzinfo is None:
        until = until.replace(tzinfo=timezone.utc)
    return until > datetime.now(timezone.utc)


async def get_intake_for_case(case_id: str, client_id: str) -> dict:
    row = await intake_repo.find_one({"client_id": client_id, "case_id": case_id})
    if not row:
        raise NotFoundError("Intake session")
    return await get_intake(row["session_token"], client_id)


async def get_intake(token: str, client_id: str) -> dict:
    """Everything needed to put the client back where they were.

    The response used to be the token, the step number and the AI analysis. A
    refresh therefore restored a session pointing at a half-filled intake and a
    form with every field blank — the answers were on the server and the browser
    had no way to ask for them, so the client retyped their own account of their
    legal problem, or carried on from step 3 with the earlier steps apparently
    empty.
    """
    intake = await intake_repo.find_by_token(token)
    if not intake or intake.get("client_id") != client_id:
        raise NotFoundError("Intake session")

    # Keyed "1".."5" rather than a list: the client reads specific steps back,
    # and a positional array makes a missing middle step ambiguous.
    steps = {
        str(i): intake.get(f"step{i}")
        for i in range(1, 6)
        if intake.get(f"step{i}") is not None
    }

    # Read from the CASE, not from the intake: the intake records that a case
    # was produced, the case itself records whether the client confirmed it.
    case_status = None
    case_type = None
    case = None
    ai_case_type = intake.get("ai_case_type")
    if intake.get("case_id"):
        case = await case_repo.find_by_id(intake["case_id"])
        case_status = (case or {}).get("status")
        case_type = (case or {}).get("case_type")

    return {
        "session_token":     token,
        "current_step":      intake.get("current_step", 1),
        "completed":         intake.get("completed", False),
        "case_id":           intake.get("case_id"),
        "case_status":       case_status,
        "case_type":         case_type,
        "ai_case_type":      ai_case_type,
        # Shown through the CPC jurisdiction step (a copy; batch 6).
        "ai_structured_case": _jurisdiction_view(
            intake.get("ai_structured_case"),
            (intake.get("step1") or {}).get("province") or (case or {}).get("province")),
        "steps":             steps,
        "clarification_qa":  list(intake.get("clarification_qa") or []),
        # The extraction record lives on the analysis, because that is the run
        # it describes. Merged in here so a refresh restores the limitations
        # alongside the files rather than burying them in the AI payload.
        "evidence_files":    _public_evidence(
            intake.get("evidence_files"),
            (intake.get("ai_structured_case") or {}).get("evidence_extraction")
            or intake.get("evidence_review_state"),
        ),
        "ocr_review_required": any(
            row.get("ocr_review_required") is True
            for row in (intake.get("evidence_review_state") or [])
        ) and not bool(intake.get("completed")),
        "converting": _live_claim(intake.get("conversion_claim_owner"), intake.get("conversion_claim_expires_at")),
        "analysis_retrying": _live_claim(intake.get("analysis_retry_owner"), intake.get("analysis_retry_until")),
    }


def _validate_step2_form(cleaned: dict) -> dict:
    """Bind the short form to the chosen category + sub-type (2026-12-08).

    The active `form` must be the one registered for `case_type`/`subtype` and
    complete; `form_drafts` (other sub-types' answers, kept for switching back)
    are checked for shape only and must not include the active form.
    """
    category, subtype = cleaned.get("case_type"), cleaned.get("subtype")
    form = cleaned.get("form")
    for key in ("city", "last_lived_together"):
        if cleaned.get(key) and intake_forms._CNIC.search(cleaned[key]):
            raise AppValidationError("Please don't type a CNIC number here — it is not needed.")
    if subtype and not intake_forms.subtype_entry(category, subtype):
        raise AppValidationError("This sub-type does not belong to the chosen category.")
    # A category the client CHOSE is trusted at conversion (the classifier
    # cannot replace it), so it must arrive complete: its sub-type and that
    # sub-type's answered form. "I'm not sure" is the general form under
    # "other". Only an intake with no category_source (older clients) may omit
    # both (QA, 2026-12-08: a crafted request could drop them).
    source = cleaned.get("category_source")
    if source == "user" and (not subtype or form is None):
        raise AppValidationError("Choose which matter it is and answer its questions.")
    if source == "ai" and (subtype != "other" or form is None):
        raise AppValidationError("Answer the general questions first.")
    if form is not None:
        if not subtype:
            raise AppValidationError("Choose a sub-type before filling its form.")
        try:
            form["answers"] = intake_forms.validate_answers(
                category, subtype, form["form_id"], form["form_version"], form.get("answers") or {})
        except intake_forms.FormError as exc:
            raise AppValidationError(str(exc)) from exc
    drafts = cleaned.get("form_drafts") or {}
    clean_drafts = {}
    for key, draft in drafts.items():
        # Key = "<category>.<subtype>" the draft was filled for.
        cat, _, sub = key.partition(".")
        entry = intake_forms.subtype_entry(cat, sub)
        if not entry:
            raise AppValidationError(f"Unknown saved form: {key}.")
        if cat == category and sub == subtype:
            continue  # the active form is `form`, never a draft of itself
        try:
            draft["answers"] = intake_forms.validate_answers(
                cat, sub, draft["form_id"], draft["form_version"], draft.get("answers") or {},
                partial=True)
        except intake_forms.FormError as exc:
            raise AppValidationError(f"Saved answers for {key}: {exc}") from exc
        clean_drafts[key] = draft
    if "form_drafts" in cleaned:
        cleaned["form_drafts"] = clean_drafts
    return cleaned


def _validate_step(step: int, data: dict) -> dict:
    """Check the payload against its step model and return the cleaned data.

    Returns what gets STORED, not what arrived: the model coerces types, drops
    nothing silently (unknown keys are an error, not a shrug), and normalises
    the party role's casing. The required-field check runs first so its
    messages — which the UI already surfaces — keep their existing wording.
    """
    required = STEP_REQUIRED_FIELDS.get(step, [])
    missing  = [f for f in required if not str(data.get(f, "")).strip()]
    if missing:
        raise AppValidationError(f"Missing required fields for step {step}: {missing}")

    model = STEP_SCHEMAS.get(step)
    if model is None:
        return data
    try:
        parsed = model(**data)
    except PydanticValidationError as exc:
        problems = "; ".join(
            f"{'.'.join(str(p) for p in e['loc']) or 'body'}: {e['msg']}"
            for e in exc.errors()
        )
        raise AppValidationError(f"Invalid data for step {step} — {problems}") from exc
    # mode="json" so enum members land in Mongo as the plain strings every
    # reader already expects — Province/CaseType subclass str, so this would
    # round-trip either way, but only by accident of their base class.
    #
    # exclude_unset keeps a step's stored shape to what the client actually
    # sent, so re-saving one step never backfills defaults over another's data.
    return parsed.model_dump(mode="json", exclude_unset=True)
