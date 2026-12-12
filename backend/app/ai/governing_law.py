"""Governing-law discipline for generation (2026-12-12, full-graph trace).

The trace recorded retrieved / graded / in-context / cited separately. Whenever
the governing provision reached the model it was cited (10/10), but in 9 of 23
turns it never arrived and the answer cited whatever WAS there: PPC 381-A
(vehicle theft) for a road accident, the Succession Act for unpaid salary, PPC 69
for an online scam -- confident guidance on the wrong law. Two fixes here:

1. `drop_inapplicable_personal_law` -- deterministic. Talaq and inheritance
   answers cited the Divorce Act 1869, the Parsi Marriage and Divorce Act and the
   Hindu Widows' Re-marriage Act for Muslim parties. Non-Muslim personal law is
   kept out of the generation evidence unless the user names that community.
2. `rider` -- a prompt rule: cite a section only if it governs the situation,
   and when none does, say so plainly instead of citing a neighbour.
"""
from __future__ import annotations

import re

_NON_MUSLIM_PERSONAL_LAW = re.compile(
    r"\b(Divorce\s+Act,?\s*1869|Christian\s+Marriage|Parsi|Hindu|Sikh|Anand\s+Karaj|"
    r"Special\s+Marriage\s+Act)\b", re.IGNORECASE)
_COMMUNITY = re.compile(
    r"\b(christian|catholic|church|masihi|isai|parsi|zoroastrian|hindu|sikh|"
    r"non[- ]?muslim|ahmadi|qadiani)\b|مسیحی|عیسائی|ہندو|سکھ|پارسی", re.IGNORECASE)


def _story(state: dict) -> str:
    parts = [str(state.get("query") or "")]
    for m in (state.get("messages") or [])[-6:]:
        if getattr(m, "type", "") == "human":
            parts.append(str(getattr(m, "content", "") or ""))
    parts.append(str(state.get("case_context") or ""))
    return " ".join(parts)


def drop_inapplicable_personal_law(chunks: list[dict] | None, state: dict) -> list[dict]:
    """Non-Muslim personal-law chunks removed unless the user names the community.
    Order of everything else is unchanged; nothing else is touched."""
    chunks = list(chunks or [])
    if _COMMUNITY.search(_story(state)):
        return chunks
    return [c for c in chunks if not _NON_MUSLIM_PERSONAL_LAW.search(str(c.get("statute") or ""))]


RIDER_EN = """

GOVERNING LAW CHECK (applies to every answer):
- Before citing a section, check that it actually governs THIS situation -- the offence, right or
  remedy its own heading and text describe. A section that only shares a word with the facts (vehicle
  theft for a road accident, succession for unpaid salary, a definition clause) must not be cited.
- If none of the provided sections governs the situation, say so plainly in one sentence ("The specific
  law for this situation is not in the sources available to me"), give only general safe next steps
  (keep evidence, consult a lawyer, approach the police or court where relevant), and cite no section.
- Never cite a section from memory. A section that is not in the provided sources must not appear."""

RIDER_UR = """

قابلِ اطلاق قانون کی جانچ (ہر جواب پر لاگو):
- کسی دفعہ کا حوالہ دینے سے پہلے دیکھیں کہ وہ واقعی اسی صورتِ حال پر لاگو ہوتی ہے۔ جو دفعہ صرف کسی لفظ کی وجہ
  سے ملتی جلتی ہو، اس کا حوالہ نہ دیں۔
- اگر دی گئی کوئی دفعہ اس صورتِ حال پر لاگو نہیں ہوتی تو ایک جملے میں صاف بتائیں کہ اس معاملے کا مخصوص قانون
  دستیاب ماخذ میں نہیں ملا، صرف عمومی محفوظ اقدامات بتائیں، اور کسی دفعہ کا حوالہ نہ دیں۔
- اپنی یادداشت سے کسی دفعہ کا حوالہ کبھی نہ دیں۔"""


def rider(urdu: bool) -> str:
    return RIDER_UR if urdu else RIDER_EN
