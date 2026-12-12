"""Deterministic Urdu / Roman-Urdu legal terms for RETRIEVAL (2026-10-13).

The statute corpus is English. An Urdu-script query ("میرے بھائی کو گرفتار
کر لیا گیا ہے۔ اس کی ضمانت کیسے ہوگی؟") gives BM25 nothing to match and the
LLM rewrite returned it unchanged (traced: d007, a bail question, retrieved no
bail provision at all). The intake retrieval query therefore gets the English
legal TERM for each Urdu or Roman-Urdu legal word it contains.

Rules:
  * a word-for-word term map, no model: the Urdu side is the intake
    localisation GLOSSARY reversed (the same draft list the Urdu rendering is
    held to), plus a few unambiguous everyday words for the same terms;
  * terms are APPENDED to the retrieval query only -- never to the client's
    words (affinity, gate, generation and the grader read those unchanged);
  * intake policy only; chat and research retrieval are untouched;
  * a term names a legal concept, never a section: mapping facts to a
    provision is a legal judgement this module does not make.

FACT CONCEPTS (v2, 2026-10-13 final hardening)
Traced on a two-issue story (a repayment cheque that bounced + a threat to
kill): the whole story ranked the cheque provision 11th -- below the grader's
8-passage window -- and the threat provision not at all, because the client's
words ("bounced", "threatened to kill") are not the statute's words
("dishonoured", "criminal intimidation"). Each concept below adds the legal
vocabulary for ONE fact pattern, only when its own trigger facts are stated:
  * dishonoured cheque  -- a cheque AND a bounce/dishonour; the repayment /
    obligation words only when a loan, debt or obligation is stated;
  * criminal intimidation -- a threat that is not negated; "threat to cause
    death" only when killing is stated;
  * cheating -- only on explicit deception/fraud words; a broken promise or a
    bounced cheque alone never adds it.
One retrieval query carries all of them; no multi-query, no per-issue branch.
"""
from __future__ import annotations

import re

TERMS_VERSION = "legal-terms-v3"   # v3 2026-12-12: fake instrument + took-money-and-vanished -> cheating

# Urdu script -> English legal term.
_URDU: dict[str, str] = {
    "ضمانت": "bail",
    "گرفتار": "arrest",
    "گرفتاری": "arrest",
    "ایف آئی آر": "FIR",
    "قانونی نوٹس": "legal notice",
    "دعویٰ": "plaint suit",
    "وراثت": "inheritance succession",
    "نان نفقہ": "maintenance",
    "نفقہ": "maintenance",
    "خلع": "khula dissolution of marriage",
    "طلاق": "talaq divorce",
    "جہیز": "dowry",
    "حق مہر": "dower",
    "قبضہ": "possession",
    "حکم امتناعی": "stay order injunction",
    "چوری": "theft",
}

# Roman Urdu (whole words, case-insensitive) -> English legal term.
_ROMAN: dict[str, str] = {
    "zamanat": "bail",
    "giraftar": "arrest",
    "giraftari": "arrest",
    "talaq": "talaq divorce",
    "khula": "khula dissolution of marriage",
    "nafqa": "maintenance",
    "nan nafqa": "maintenance",
    "jahez": "dowry",
    "jahaiz": "dowry",
    "haq mehr": "dower",
    "qabza": "possession",
    "wirasat": "inheritance succession",
    "virasat": "inheritance succession",
    "chori": "theft",
}


_NEGATION = re.compile(r"(?:\bnot\b|\bnever\b|\bno\b|n't\b|\bnahi\b|\bnahin\b|\bna\b|نہیں|نہ)",
                       re.IGNORECASE)


def _sentences(text: str) -> list[str]:
    return [x for x in re.split(r"[.?!\u061f\u06d4\n]+", text or "") if x.strip()]


# A negation only reaches across its own clause: in "he did not fulfil the
# agreement and did fraud as well" the "not" belongs to the agreement, not to
# the fraud (2026-12-11 demo miss).
_CLAUSE_BREAK = re.compile(r"[,;]|\b(?:and|but|aur|lekin|magar|also|as well)\b|اور|لیکن|مگر", re.IGNORECASE)


def _stated(pattern: re.Pattern, text: str) -> bool:
    """`pattern` occurs in a sentence that does not negate it."""
    for sent in _sentences(text):
        m = pattern.search(sent)
        if not m:
            continue
        before = sent[: m.start()][-40:]
        breaks = list(_CLAUSE_BREAK.finditer(before))
        if breaks:
            before = before[breaks[-1].end():]
        after = sent[m.end(): m.end() + 25]
        nxt = _CLAUSE_BREAK.search(after)
        if nxt:
            after = after[: nxt.start()]
        if not _NEGATION.search(before) and not _NEGATION.search(after):
            return True
    return False


_CHEQUE = re.compile(r"\b(?:cheque|check|chek)s?\b|چیک", re.IGNORECASE)
_DISHONOUR = re.compile(r"bounc|dishono(?:u)?r|returned unpaid|insufficient funds|باؤنس|bounce", re.IGNORECASE)
_OBLIGATION = re.compile(r"\b(?:loan|debt|owed|owe|repay\w*|dues|payment|qarz|qarza|udhaar|udhar)\b|قرض|ادھار|ادائیگی",
                         re.IGNORECASE)
_THREAT = re.compile(r"\bthreat\w*|\bdhamki\w*|دھمکی|دھمکیاں", re.IGNORECASE)
_KILL = re.compile(r"\bkill\w*|\bdeath\b|\bmurder\w*|jaan se|maar d|جان سے|قتل", re.IGNORECASE)
_DECEIT = re.compile(r"\b(?:deceiv\w*|tricked|fraud\w*|dhoka\w*|dhokay\w*|swindl\w*|conned|scam\w*|cheat\w*|"
                     # A fake instrument of the deal (2026-12-12, job-fraud story "gave a fake
                     # visa"). Not "fake account/profile": that is impersonation/defamation.
                     r"(?:fake|forged|jaali|jali|nakli)\s+(?:visa|passport|job|offer|documents?|papers?|agent|"
                     r"company|plot|file|receipt|cheque|stamp\s+paper|registry|deed|ticket|appointment\s+letter))\b"
                     r"|دھوکہ|دھوکے|فراڈ|جعلی",
                     re.IGNORECASE)
# Took the money and vanished: money handed over AND the other side cut contact
# (2026-12-12: online-scam "paid ... he blocked me", job-fraud "does not pick up
# the phone"). Both must be stated; a broken promise alone still adds nothing.
_MONEY_GIVEN = re.compile(r"\b(?:paid|gave|took|taken|sent|transferred|deposited)\b[^.?!]{0,60}?"
                          r"\b(?:rupees|rs\.?|pkr|lakh|lac|crore|thousand|money|paise|payment|advance)\b"
                          r"|\b\d[\d,]*\s*(?:rupees|rs|pkr|lakh|lac)\b", re.IGNORECASE)
_VANISHED = re.compile(r"\bblocked (?:me|my number)|\bran away\b|\bdisappeared\b|\bvanished\b|\babsconded\b|"
                       r"(?:does|did) ?n[o']t (?:pick|answer)|\bnot (?:picking|answering)|\bswitched off\b|"
                       r"\bphone (?:is )?(?:off|band)\b|\bgha[iy]b\b|\bfarar\b|غائب|فرار", re.IGNORECASE)


# Road accident (2026-12-12 trace: "a speeding car hit my brother ... broke his
# leg" cited PPC 381-A, vehicle theft; PPC 279 / 337-G ranked ~15th). A vehicle
# AND an impact/injury must both be stated.
_VEHICLE = re.compile(r"\b(?:car|motor ?cycle|motorbike|bike|vehicle|truck|bus|van|rickshaw|wagon|tractor|"
                      r"coaster|driver|speeding|gaari|gari)\b|گاڑی|موٹر سائیکل", re.IGNORECASE)
# A clear crash word, or a blow ("hit", "struck") together with harm to a person:
# "someone hit my car" alone is not an injury case.
_IMPACT = re.compile(r"\b(?:accident|ran over|run over|crash\w*|collid\w*|collision|takkar|takar)\b|حادث|ٹکر",
                     re.IGNORECASE)
_BLOW = re.compile(r"\b(?:hit|hits|struck|knocked)\b", re.IGNORECASE)
_HARM = re.compile(r"\b(?:injur\w*|hurt|wounded|zakhmi|broke (?:his|her|my|their) (?:leg|arm|hand|bones?|ribs?|neck|back)|"
                   r"fracture\w*|hospital\w*|died|dead|death|killed)\b|زخمی|فوت", re.IGNORECASE)
_DIED = re.compile(r"\b(?:died|dead|death|killed|passed away|expired|fot|faut)\b|فوت|مر گیا|انتقال", re.IGNORECASE)
# Illegal occupation of immovable property (qabza). Occupation AND property.
_OCCUPY = re.compile(r"\b(?:occupied|occupy\w*|occupation|qabza\w*|qabz[ae]|encroach\w*|grabbed|land grab\w*|"
                     r"took possession|taken possession|forcibly (?:entered|took)|dispossess\w*|"
                     r"built (?:a )?(?:wall|room|boundary) on)\b|قبضہ", re.IGNORECASE)
_IMMOVABLE = re.compile(r"\b(?:plot|land|house|home|shop|property|zameen|zamin|makaan|makan|ghar|dukan|"
                        r"flat|apartment|field|agricultural)\b|زمین|مکان|پلاٹ|دکان|جائیداد", re.IGNORECASE)


# Unpaid salary (2026-12-12: no labour law was in the corpus; Punjab labour texts
# now are). Plain search, not _stated: "has NOT paid my salary" IS the fact, and
# the negation guard would read that "not" as negating the salary.
_WAGES = re.compile(r"\b(?:salary|salaries|wages?|tankhwah|tankhah|tanakhwah|tankhuwa|overtime|gratuity)\b"
                    r"|تنخواہ|اجرت", re.IGNORECASE)
_UNPAID = re.compile(r"\b(?:not (?:been )?paid|unpaid|withh?eld|delay\w*|pending|not received|stopped|"
                     r"(?:has|have|is|are) not (?:been )?(?:paying|given)|nahi (?:di|mili|de rah\w*|mil rah\w*)|"
                     r"rok (?:li|di)|arrears)\b|بقایا|نہیں دی|نہیں ملی", re.IGNORECASE)


def legal_concepts(text: str) -> list[dict]:
    """[{concept, terms}] for the fact patterns `text` actually states."""
    text = text or ""
    out = []
    if _stated(_CHEQUE, text) and _stated(_DISHONOUR, text):
        terms = "dishonoured cheque"
        if _stated(_OBLIGATION, text):
            terms += " repayment of loan obligation"
        out.append({"concept": "dishonoured_cheque", "terms": terms})
    if _stated(_THREAT, text):
        terms = "criminal intimidation threat"
        if _KILL.search(text):
            terms += " threat to cause death"
        out.append({"concept": "criminal_intimidation", "terms": terms})
    if _stated(_DECEIT, text) or (_MONEY_GIVEN.search(text) and _VANISHED.search(text)):
        out.append({"concept": "cheating", "terms": "cheating dishonest inducement"})
    if _stated(_VEHICLE, text) and (_stated(_IMPACT, text) or (_stated(_BLOW, text) and _stated(_HARM, text))):
        died = bool(_DIED.search(text))
        out.append({"concept": "road_accident_death" if died else "road_accident",
                    "terms": "rash or negligent driving hurt" + (" qatl-i-khata death" if died else "")})
    if _stated(_OCCUPY, text) and _IMMOVABLE.search(text):
        out.append({"concept": "illegal_dispossession",
                    "terms": "illegal dispossession recovery of possession immovable property"})
    if _WAGES.search(text) and _UNPAID.search(text):
        out.append({"concept": "unpaid_wages",
                    "terms": "payment of wages delay in payment claim before Payment of Wages Authority"})
    return out


def legal_terms(text: str) -> list[str]:
    """English legal terms for the Urdu / Roman-Urdu legal words and the fact
    concepts stated in `text`."""
    text = text or ""
    found: list[str] = [c["terms"] for c in legal_concepts(text)]
    for word, term in _URDU.items():
        if word in text and term not in found:
            found.append(term)
    for word, term in _ROMAN.items():
        if re.search(rf"(?<![A-Za-z]){re.escape(word)}(?![A-Za-z])", text, re.IGNORECASE) and term not in found:
            found.append(term)
    return found


def augment(query: str) -> str:
    """`query` plus the English terms it lacks (unchanged when none apply)."""
    terms = [t for t in legal_terms(query) if t.lower() not in (query or "").lower()]
    return f"{query} {' '.join(terms)}" if terms else query
