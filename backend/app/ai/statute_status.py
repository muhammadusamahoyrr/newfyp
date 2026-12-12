"""Legal status of statutes whose force is uncertain (2026-12-12).

Punjab labour law is mid-transition. The Punjab Labour Code 2026 (Act IX of
2026; passed 4 Feb 2026, published 10 Feb 2026) comes into force only on a date
notified in the Gazette (s.1(3)); no such notification has been verified. When
it is in force, s.435(1) repeals -- among others -- the Payment of Wages Act 1936
(clause d) and the Industrial and Commercial Employment (Standing Orders)
Ordinance 1968 (clause n). Both texts are in the corpus, so an answer could cite
either as plainly current. This module says what is known, once, at answer time:
nothing is written into the statute text, and nothing is decided by the model.

Update STATUS (and the cache policy version) when commencement is verified.
"""
from __future__ import annotations

_CODE = "Punjab Labour Code 2026"
_REPEALED_BY_CODE = ("Payment of Wages Act 1936",
                     "Industrial and Commercial Employment (Standing Orders) Ordinance 1968")

STATUS_EN = (
    "STATUS OF PUNJAB LABOUR LAW (state this in the answer whenever you rely on any of these laws):\n"
    "- The Punjab Labour Code 2026 (Act IX of 2026) has been enacted, but its commencement depends on a "
    "Gazette notification under section 1(3), and that notification has NOT been verified.\n"
    "- When the Code is in force, section 435 repeals the Payment of Wages Act 1936 and the Industrial and "
    "Commercial Employment (Standing Orders) Ordinance 1968 in Punjab.\n"
    "- So: give the rule from the law(s) provided, name which law it comes from, and tell the user to confirm "
    "with a lawyer or the Punjab Labour Department whether the Code is now in force. Never call either "
    "law simply 'current'.")

STATUS_UR = (
    "پنجاب لیبر قانون کی حیثیت (ان میں سے کسی قانون پر انحصار کریں تو جواب میں یہ ضرور بتائیں):\n"
    "- پنجاب لیبر کوڈ 2026 منظور ہو چکا ہے، مگر اس کا نفاذ دفعہ 1(3) کے تحت گزٹ نوٹیفکیشن پر منحصر ہے، "
    "جس کی تصدیق نہیں ہوئی۔\n"
    "- کوڈ نافذ ہونے پر دفعہ 435 کے تحت پنجاب میں پیمنٹ آف ویجز ایکٹ 1936 اور اسٹینڈنگ آرڈرز آرڈیننس 1968 منسوخ ہو جاتے ہیں۔\n"
    "- قاعدہ بتائیں، قانون کا نام لیں، اور صارف سے کہیں کہ کوڈ کے نفاذ کی تصدیق وکیل یا محکمہ محنت پنجاب سے کر لیں۔")


def _names(evidence: list[dict] | None) -> set[str]:
    return {str(e.get("statute") or "").strip() for e in evidence or [] if e.get("kind", "statute") == "statute"}


def applies(evidence: list[dict] | None) -> bool:
    names = _names(evidence)
    return _CODE in names or any(n in names for n in _REPEALED_BY_CODE)


import re

# The KP, Sindh and Balochistan Payment of Wages Acts are different laws.
_MENTION = re.compile(r"Punjab Labour Code|(?<!Pakhtunkhwa )(?<!Sindh )(?<!Balochistan )Payment of Wages Act|Standing Orders\)? Ordinance|"
                      r"لیبر کوڈ|پیمنٹ آف ویجز|اسٹینڈنگ آرڈرز", re.IGNORECASE)

NOTICE_EN = ("**Status of the law:** The Punjab Labour Code 2026 has been enacted, but the Gazette notification "
             "that brings it into force has not been verified here. Once it is in force, it repeals the Payment of "
             "Wages Act 1936 and the Standing Orders Ordinance 1968 in Punjab. Confirm with a lawyer or the Punjab "
             "Labour Department which law applies to you today.")
NOTICE_UR = ("**قانون کی حیثیت:** پنجاب لیبر کوڈ 2026 منظور ہو چکا ہے، مگر اس کے نفاذ کا گزٹ نوٹیفکیشن یہاں تصدیق شدہ نہیں۔ "
             "نافذ ہونے پر یہ پنجاب میں پیمنٹ آف ویجز ایکٹ 1936 اور اسٹینڈنگ آرڈرز آرڈیننس 1968 منسوخ کر دیتا ہے۔ "
             "آج آپ پر کون سا قانون لاگو ہے، اس کی تصدیق وکیل یا محکمہ محنت پنجاب سے کر لیں۔")


def with_notice(answer: str, citations: list[dict] | None = None, urdu: bool = False,
                province: str | None = None) -> str:
    """The answer with ONE status notice appended when it relies on any of these
    laws (named in the text or cited). Deterministic: the generation rider asks
    the model to say this, and in the 2026-12-12 trace it did not. The transition
    is Punjab's only: a question from another province never gets the notice."""
    answer = answer or ""
    # Only a KNOWN other jurisdiction skips it; an unspecified one may be Punjab.
    if str(province or "").lower() in ("federal", "sindh", "kpk", "balochistan"):
        return answer
    relies = bool(_MENTION.search(answer)) or applies(citations)
    if not relies or "Status of the law:" in answer or "قانون کی حیثیت:" in answer:
        return answer
    return answer.rstrip() + "\n\n" + (NOTICE_UR if urdu else NOTICE_EN)


def rider(evidence: list[dict] | None, urdu: bool = False) -> str:
    """The status block for the generation prompt, or "" when no such law is in the evidence."""
    if not applies(evidence):
        return ""
    return "\n\n" + (STATUS_UR if urdu else STATUS_EN)
