"""Hub chunks: sections that rank high for almost ANY lay story (2026-12-12).

Measured on the 15-scenario lay-story traces (full_trace / deep_diag): these
sections reached the generation context for 2-6 UNRELATED stories each --
PPC 464 (making a false document) for blackmail, qabza, amanat, defamation;
the CPC Appendix forms for salary, deposit, inheritance; Succession Act 142
for an online scam and unpaid salary; CrPC 164 (confession before a
magistrate) for qabza and defamation. Their generic wording ("any person",
"property", "document", "statement") matches every story, and each one took a
top-8 slot the governing provision needed; the answer then cited them.

`demote` moves such a section BELOW the generation window (after position
`keep`) unless the user's own words touch its topic. Stable, never drops a
chunk, never moves a pinned chunk (a provision the user named, the issue's
governing provision, a concept provision).
"""
from __future__ import annotations

import re

# (statute prefix, section or "appendix") -> topic the user must mention for the
# section to keep its rank. Data-backed: each entry was seen in >= 2 unrelated
# scenarios. Add entries only from trace evidence, not by guess.
_HUBS: list[tuple[str, str, re.Pattern]] = [
    ("PPC", "464", re.compile(r"forg|fabricat|false document|fake (?:visa|passport|document|papers?|stamp|degree|"
                              r"certificate|signature|registry|deed|stamp paper)|jaali|jali|nakli", re.I)),
    ("PPC", "161", re.compile(r"brib|rishwat|gratification|public servant|official|officer", re.I)),
    ("CPC", "appendix", re.compile(r"\bform\b|format|draft|plaint|summons|decree|appendix|template", re.I)),
    ("CPC", "80", re.compile(r"government|sarkar|federal|provincial|public officer|department|notice to", re.I)),
    ("CPC", "144", re.compile(r"restitution|decree (?:was )?(?:reversed|set aside)|appeal", re.I)),
    ("CrPC", "164", re.compile(r"confess|statement before (?:a )?magistrate|recorded statement|164", re.I)),
    ("CrPC", "541", re.compile(r"place of imprisonment|which jail|transfer(?:red)? to (?:another )?jail", re.I)),
    ("Succession Act", "142", re.compile(r"probate|executor|\bwill\b|wasiyat|وصیت", re.I)),
    ("Succession Act", "101", re.compile(r"legacy|bequest|\bwill\b|wasiyat|وصیت", re.I)),
    ("Succession Act", "102", re.compile(r"legacy|bequest|\bwill\b|wasiyat|وصیت", re.I)),
    ("Qanun-e-Shahadat", "21", re.compile(r"admission|admitted|confess", re.I)),
    ("Transfer of Property", "119", re.compile(r"exchang", re.I)),
    # Whole statutes ("*"): the Punjab labour texts (1,321 chunks, ingested
    # 2026-12-12) reached a qabza answer (Labour Code s.433, "power to exempt").
    # They keep their rank only when the story is about work.
    ("Punjab Labour Code", "*", _WORK := re.compile(
        r"salar|wage|tankhw|tankhah|employ|job|naukri|worker|labou?r|factory|overtime|gratuit|"
        r"terminat|dismiss|fired|resign|(?:sick|annual|casual|earned) leave|maternity|boss|company|office|duty|shift|contract of service|"
        r"تنخواہ|ملازم|نوکری|مزدور", re.I)),
    ("Payment of Wages", "*", _WORK),
    ("Industrial and Commercial Employment", "*", _WORK),
    # Other provinces' labour laws (ingested 2026-12-12).
    ("Khyber Pakhtunkhwa Payment of Wages", "*", _WORK),
    ("Khyber Pakhtunkhwa Industrial and Commercial Employment", "*", _WORK),
    ("Sindh Terms of Employment", "*", _WORK),
    ("Balochistan Industrial and Commercial Employment", "*", _WORK),
    ("Sindh Payment of Wages", "*", _WORK),
    ("Balochistan Payment of Wages", "*", _WORK),
    # "Payment of Wages" / "Industrial and Commercial Employment" prefixes above
    # already cover the "(Federal)" texts.
]

_PINNED = ("exact_provision", "issue_provision", "concept_provision")


def _key(chunk: dict) -> tuple[str, str]:
    statute = str(chunk.get("statute") or "")
    if str(chunk.get("provision_kind") or "") == "appendix" or "appendix" in str(chunk.get("provision_label") or "").lower():
        return statute, "appendix"
    return statute, str(chunk.get("section_number") or "").strip()


def is_off_topic_hub(chunk: dict, story: str) -> bool:
    if any(chunk.get(p) for p in _PINNED):
        return False
    statute, section = _key(chunk)
    s_low = statute.lower()
    for prefix, sec, topic in _HUBS:
        if s_low.startswith(prefix.lower()) and (sec == "*" or section.lower() == sec.lower()):
            return not topic.search(story or "")
    return False


def demote(chunks: list[dict] | None, story: str, keep: int = 8) -> tuple[list[dict], list[str]]:
    """(chunks with off-topic hubs moved below position `keep`, demoted labels)."""
    chunks = list(chunks or [])
    head, hubs = [], []
    for c in chunks:
        (hubs if is_off_topic_hub(c, story) else head).append(c)
    if not hubs:
        return chunks, []
    # Hubs go after the generation window, not to the very end: a short list
    # keeps them reachable rather than burying them past everything.
    out = head[:keep] + hubs + head[keep:] if len(head) > keep else head + hubs
    return out, [" ".join(_key(c)) for c in hubs]
