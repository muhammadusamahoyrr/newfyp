"""A cited punishment provision's alternatives that the answer left out.

WHY THIS EXISTS (2026-12-03, lawyer research)
---------------------------------------------
"قتل عمد کی سزا کیا ہے؟" was answered from PPC 302 -- whose text the model had,
all three clauses of it -- as "death or imprisonment for life". Clause (c),
imprisonment of either description up to twenty-five years where qisas is not
applicable, was silently dropped. Every claim the answer made was supported, so
grounding passed: an omission is not an unsupported claim.

What this does, deterministically and narrowly:
  * only for a question about punishment (punishment / sentence / saza / سزا);
  * only for a provision the answer CITES and whose text is in the evidence the
    model saw, starting at the section's own heading (the opening chunk);
  * only lettered clauses -- (a), (b), (c) -- that prescribe imprisonment for a
    stated period, and only when NONE of that clause's periods is in the answer;
  * the clause is then QUOTED from the evidence, word for word, on a line after
    the answer line citing the provision. Nothing is paraphrased, summarised or
    supplied from outside the evidence; it can only add the statute's own words.

A clause without a period ("punished with death as qisas") is never checked:
"death" and "imprisonment for life" are words a correct paraphrase may put
differently. Unlettered provisions (PPC 392's highway proviso) are out of scope.
"""
from __future__ import annotations

import re

from app.ai import period_support
from app.ai.answer_citations import extract_citations, normalise_statute
from app.ai.corpus_index import section_key

_PUNISHMENT_Q = re.compile(
    r"punish|sentence|penalt|imprison|\bsaz[a]+\b|\bqaid\b|سزا|قید", re.IGNORECASE)
# "(a) ..." up to the next lettered clause, a proviso / explanation, or the end.
_CLAUSE = re.compile(
    r"(?:^|(?<=\s))\(([a-h])\)\s+(.+?)(?=\s\([a-h]\)\s|\n[\s\[\]\d]*(?:Provided|Explanation)\b|\Z)", re.S)
_PUNISHES = re.compile(r"punish|imprisonment", re.IGNORECASE)
_TRAIL = re.compile(r"[\s;:,]*(?:\bor|\band)?[\s;:,\[\]]*$", re.IGNORECASE)
# Urdu number words period_support does not read (it is deliberately left as
# is: widening it would change which periods its stripping removes).
_UR_EXTRA = {"پچیس": 25, "چودہ": 14, "سات": 7, "دس": 10, "پانچ": 5, "تین": 3, "دو": 2,
             "بارہ": 12, "پندرہ": 15, "بیس": 20, "تیس": 30, "چار": 4, "چھ": 6, "آٹھ": 8, "نو": 9}
_UR_YEAR = re.compile(r"(" + "|".join(sorted(_UR_EXTRA, key=len, reverse=True)) + r")\s*(?:سال|برس)")

NOTE_EN = "Also in {label}"
NOTE_UR = "{label} میں یہ شق بھی ہے"


def asks_punishment(question: str) -> bool:
    return bool(_PUNISHMENT_Q.search(question or ""))


def _answer_periods(answer: str) -> set[tuple[int, str]]:
    found = {p for p, _ in period_support.periods_in(answer)}
    found |= {(_UR_EXTRA[m.group(1)], "year") for m in _UR_YEAR.finditer(answer or "")}
    return found


def _opening_text(item: dict) -> str:
    """The evidence text if it opens with the section's own heading, else ''."""
    content = (item.get("content") or "").lstrip()
    num = re.escape(str(item.get("section") or ""))
    return content if num and re.match(rf"{num}\s*\.", content, re.IGNORECASE) else ""


_PROVISO = re.compile(r"\n[\s\[\]\d]*(?:Provided|Explanation)\b")


def _clauses(text: str) -> list[tuple[str, str]]:
    # The clause list ends where a proviso / explanation begins: "(a) and (b)"
    # inside PPC 302's proviso refers back to the clauses, it is not one.
    if m := _PROVISO.search(text):
        text = text[:m.start()]
    out = []
    for m in _CLAUSE.finditer(text):
        body = re.sub(r"\s+", " ", m.group(2)).strip()
        body = _TRAIL.sub("", body).strip()
        out.append((m.group(1), body))
    letters = [c for c, _ in out]
    # A real clause list runs (a), (b), (c)...; a stray "(b)" in prose does not.
    return out if letters and letters == [chr(ord("a") + i) for i in range(len(letters))] else []


def missing(answer: str, match_text: str, question: str, evidence: list[dict] | None) -> list[dict]:
    """[{statute, section, key, letter, text}] for each left-out clause, in citation order.

    `answer` is the visible text (periods are read from it); `match_text` is the
    same text normalised for citation matching (answer_safeguards.citation_text).
    """
    if not asks_punishment(question) or not evidence:
        return []
    have = _answer_periods(answer)
    out: list[dict] = []
    for cit in extract_citations(match_text):
        for item in evidence:
            if item.get("kind") != "statute":
                continue
            if (normalise_statute(item.get("statute", "")) != cit.key[0]
                    or section_key(str(item.get("section") or "")) != section_key(cit.section)):
                continue
            text = _opening_text(item)
            if not text:
                continue
            for letter, body in _clauses(text):
                periods = {p for p, _ in period_support.periods_in(body)}
                if not periods or not _PUNISHES.search(body) or periods & have:
                    continue
                out.append({"statute": cit.statute, "section": cit.section, "key": cit.key,
                            "letter": letter, "text": body})
            break           # one opening chunk per citation
    return out


def add_missing(answer: str, match_text: str, question: str, evidence: list[dict] | None,
                urdu: bool = False) -> tuple[str, list[dict]]:
    """The answer with each left-out clause quoted after the line citing it."""
    gaps = missing(answer, match_text, question, evidence)
    if not gaps:
        return answer, []
    lines = (answer or "").split("\n")
    from app.ai.answer_safeguards import urdu_citation_forms
    by_key: dict[tuple, list[dict]] = {}
    for g in gaps:
        by_key.setdefault(g["key"], []).append(g)
    placed: set[tuple] = set()
    out: list[str] = []
    for line in lines:
        out.append(line)
        keys = {c.key for c in extract_citations(urdu_citation_forms(period_support.normalise(line)))}
        for key in [k for k in by_key if k in keys and k not in placed]:
            placed.add(key)
            out.extend(_note(g, urdu) for g in by_key[key])
    text = "\n".join(out)
    rest = [g for k, gs in by_key.items() if k not in placed for g in gs]
    if rest:
        notes = "\n".join(_note(g, urdu) for g in rest)
        cut = text.rfind("\n---\n")
        text = (text[:cut].rstrip() + "\n\n" + notes + "\n" + text[cut:]) if cut >= 0 \
            else text.rstrip() + "\n\n" + notes
    return _add_to_conclusion(text, gaps, urdu), gaps


# The IRAC heading the prompts ask for ("**Conclusion:**" / "**نتیجہ:**"),
# with or without the bold markers, alone or followed by its text.
_CONCLUSION = re.compile(r"^\s*(?:#+\s*)?\**\s*(?:Conclusion|نتیجہ)\s*\**\s*[:：]", re.IGNORECASE)
_NEXT_SECTION = re.compile(r"^\s*(?:#+\s|\*\*[^*\n]{2,60}\*\*|---\s*$)")
# Neutral wording: the conclusion sentence itself may have been removed by an
# earlier check, so the note must not claim what the conclusion "says".
CONCLUSION_EN = "Also under clause ({letter}) of {label}"
CONCLUSION_UR = "{label} کی شق ({letter}) کے تحت بھی"


def _add_to_conclusion(text: str, gaps: list[dict], urdu: bool) -> str:
    """The same clauses quoted again at the end of the Conclusion paragraph:
    a lawyer reading only the conclusion must not see an incomplete list of
    punishments. Verbatim, like the note under Applicable Law; no conclusion
    heading -> unchanged (the note is already there)."""
    lines = text.split("\n")
    start = next((i for i, ln in enumerate(lines) if _CONCLUSION.match(ln)), None)
    if start is None:
        return text
    end = start + 1
    while end < len(lines) and lines[end].strip() and not _NEXT_SECTION.match(lines[end]):
        end += 1
    notes = []
    for g in gaps:
        label = f"{g['statute']} {'دفعہ' if urdu else 'Section'} {g['section']}"
        head = (CONCLUSION_UR if urdu else CONCLUSION_EN).format(letter=g["letter"], label=label)
        notes.append(f"- **{head}:** \"({g['letter']}) {g['text']}\"")
    return "\n".join(lines[:end] + notes + lines[end:])


def _note(gap: dict, urdu: bool) -> str:
    label = f"{gap['statute']} {'دفعہ' if urdu else 'Section'} {gap['section']}"
    head = (NOTE_UR if urdu else NOTE_EN).format(label=label)
    return f"- **{head}:** \"({gap['letter']}) {gap['text']}\""


# ── qisas-only proof provisions stated as a general requirement ──────────────
# Same live answer: "اس سزا کے نفاذ کے لیے سیکشن 304 کے تحت قتل کے ثبوت کی ضرورت
# ہے" -- the forms of proof in PPC 304 were stated as needed for ANY punishment
# of qatl-i-amd. 304's own heading limits it: "Proof of qatl-i-amd liable to
# qisas". 302(b) applies precisely when that proof is NOT available. Narrow:
# a sentence that cites a provision whose heading (in the evidence) is limited
# to qisas, states it as a REQUIREMENT, and never mentions qisas, is replaced
# by that provision's own heading, quoted. A sentence citing it without
# requirement words -- "(b) if the proof in Section 304 is not available ..." --
# is left alone.

_QISAS = re.compile(r"qis[aā]s|قصاص|قِصاص", re.IGNORECASE)
_REQUIRES = re.compile(
    r"\b(?:requir\w*|necessary|must|needed|need|essential|mandatory|prerequisite)\b"
    r"|ضرورت|ضروری|لازم|لازمی|درکار", re.IGNORECASE)
_SENTENCE = re.compile(r"[^.۔!?\n]+(?:[.۔!?]+|(?=\n)|$)")
_HEADING = re.compile(r"^\s*([0-9]+[A-Z]?(?:-[A-Z])?)\s*\.\s*([^:\n]{4,160}?)\s*:", re.IGNORECASE)


def _qisas_headed(evidence: list[dict] | None) -> list[dict]:
    """[{statute, section, heading}] for opening chunks headed as qisas-only."""
    out = []
    for item in evidence or []:
        if item.get("kind") != "statute":
            continue
        text = _opening_text(item)
        m = _HEADING.match(text) if text else None
        if m and _QISAS.search(m.group(2)):
            out.append({"statute": item.get("statute", ""), "section": str(item.get("section")),
                        "heading": m.group(2).strip(" ,")})
    return out


def _mentions(sentence: str, prov: dict) -> bool:
    from app.ai.answer_safeguards import urdu_citation_forms
    norm = urdu_citation_forms(period_support.normalise(sentence))
    key = (normalise_statute(prov["statute"]), section_key(prov["section"]))
    cits = extract_citations(norm)
    if any((c.key[0], section_key(c.section)) == key for c in cits):
        return True
    if cits:                         # names some other Act's section only
        return False
    num = re.escape(prov["section"])
    return bool(re.search(rf"(?:section|sec\.|s\.|سیکشن|دفعہ|dafa)\s*{num}(?![\d\-A-Za-z])",
                          norm, re.IGNORECASE))


def scope_qisas_proof(answer: str, evidence: list[dict] | None,
                      urdu: bool = False) -> tuple[str, list[str]]:
    """The answer with each over-broad qisas-proof sentence replaced."""
    provs = _qisas_headed(evidence)
    if not provs or not answer:
        return answer, []
    replaced: list[str] = []

    def fix(m: re.Match) -> str:
        sentence = m.group(0)
        if _QISAS.search(sentence) or not _REQUIRES.search(sentence):
            return sentence
        for prov in provs:
            if _mentions(sentence, prov):
                replaced.append(sentence.strip())
                lead = re.match(r"\s*", sentence).group(0)
                if urdu:
                    return (f"{lead}{prov['statute']} دفعہ {prov['section']} کا اپنا عنوان ہے: "
                            f"\"{prov['heading']}\" — یہ قصاص کی صورت سے متعلق ہے۔")
                return (f"{lead}{prov['statute']} Section {prov['section']} is headed "
                        f"\"{prov['heading']}\": it concerns the case where qisas applies.")
        return sentence

    return _SENTENCE.sub(fix, answer), replaced
