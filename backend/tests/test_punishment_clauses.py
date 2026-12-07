"""A cited punishment provision's left-out alternative is quoted (2026-12-03).

Live: "قتل عمد کی سزا کیا ہے؟" was answered from PPC 302 as "death or
imprisonment for life"; clause (c), up to twenty-five years where qisas is not
applicable, was in the evidence the model saw and was dropped.
"""
from __future__ import annotations

from app.ai import period_support
from app.ai import punishment_clauses as pc
from app.ai.answer_safeguards import urdu_citation_forms

# PPC 302 as the corpus serves it after clean_statute_text.
PPC_302 = (
    "302. Punishment of qatl-i-amd: \nWhoever commits qatl-e-amd shall, subject to the provisions of "
    "this Chapter be: \n(a) punished with death as qisas; \n(b) punished with death or imprisonment for "
    "life as ta'zir having regard to the facts and \ncircumstances of the case, if the proof in either of "
    "the forms specified in Section 304 is not \navailable; or \n(c) punished with imprisonment of either "
    "description for a term which may extend to twenty-five \nyears, where according to the injunctions of "
    "Islam the punishment of qisas is not \napplicable : \n [ \nProvided that nothing in this clause shall "
    "apply to the offence of qatl-i-amd if committed in the \nname or on the pretext of honour and the same "
    "shall fall within the ambit of (a) and (b), as the \ncase may be. \n] 114")
EVIDENCE = [{"id": "1", "kind": "statute", "statute": "PPC 1860", "section": "302", "content": PPC_302}]
CLAUSE_C = ("(c) punished with imprisonment of either description for a term which may extend to "
            "twenty-five years, where according to the injunctions of Islam the punishment of qisas is "
            "not applicable")

UR_Q = "قتل عمد کی سزا کیا ہے؟"
UR_ANSWER = ("**قابل اطلاق قانون:**\n- PPC 1860 دفعہ 302 — قتل عمد کی سزا\n\n"
             "**نتیجہ:** قتل عمد کی سزا سزائے موت یا عمر قید ہو سکتی ہے۔\n\n---\n*disclaimer*")
EN_Q = "What is the punishment for qatl-i-amd?"
EN_ANSWER = ("**Applicable Law:**\n- PPC 1860 Section 302 — Punishment of qatl-i-amd\n\n"
             "**Conclusion:** death or imprisonment for life.\n\n---\n*disclaimer*")


def _match(text: str) -> str:
    return urdu_citation_forms(period_support.normalise(text))


def test_the_live_urdu_answer_gets_clause_c_quoted_under_the_citation():
    out, gaps = pc.add_missing(UR_ANSWER, _match(UR_ANSWER), UR_Q, EVIDENCE, urdu=True)
    assert [g["letter"] for g in gaps] == ["c"]
    lines = out.split("\n")
    cited = lines.index("- PPC 1860 دفعہ 302 — قتل عمد کی سزا")
    assert lines[cited + 1] == f'- **PPC 1860 دفعہ 302 میں یہ شق بھی ہے:** "{CLAUSE_C}"'
    assert out.endswith("\n---\n*disclaimer*")


def test_the_conclusion_gets_the_clause_too():
    en = ("**Applicable Law:**\n- PPC 1860 Section 302 — Punishment of qatl-i-amd\n\n"
          "**Conclusion:**\nThe punishment is death\nor imprisonment for life.\n"
          "**Recommended Actions:**\n1. Consult a lawyer.\n\n---\n*disclaimer*")
    out, _ = pc.add_missing(en, en, EN_Q, EVIDENCE)
    lines = out.split("\n")
    i = lines.index("or imprisonment for life.")
    assert lines[i + 1] == ("- **Also under clause (c) of PPC 1860 Section 302:** "
                            f"\"{CLAUSE_C}\"")
    assert lines[i + 2] == "**Recommended Actions:**"

    out, _ = pc.add_missing(UR_ANSWER, _match(UR_ANSWER), UR_Q, EVIDENCE, urdu=True)
    lines = out.split("\n")
    i = next(n for n, ln in enumerate(lines) if ln.startswith("**نتیجہ:**"))
    assert lines[i + 1] == f'- **PPC 1860 دفعہ 302 کی شق (c) کے تحت بھی:** "{CLAUSE_C}"'
    assert out.endswith("\n---\n*disclaimer*")

    # no Conclusion heading: only the note under the citation
    bare = "- PPC 1860 Section 302 — Punishment of qatl-i-amd\nDeath or life."
    assert pc.add_missing(bare, bare, EN_Q, EVIDENCE)[0].count(CLAUSE_C) == 1


def test_english_answer_and_only_the_clause_with_a_period():
    out, gaps = pc.add_missing(EN_ANSWER, EN_ANSWER, EN_Q, EVIDENCE)
    assert [g["letter"] for g in gaps] == ["c"]        # (a), (b) have no period: never checked
    assert f'- **Also in PPC 1860 Section 302:** "{CLAUSE_C}"' in out
    assert "nothing in this clause" not in out          # the proviso is not a clause


def test_nothing_added_when_the_answer_already_states_the_period():
    for answer in (EN_ANSWER.replace("for life.", "for life, or up to twenty-five years."),
                   EN_ANSWER.replace("for life.", "for life, or up to 25 years."),
                   UR_ANSWER.replace("عمر قید", "عمر قید یا پچیس سال تک قید"),
                   UR_ANSWER.replace("عمر قید", "عمر قید یا ۲۵ سال قید")):
        assert pc.add_missing(answer, _match(answer), UR_Q, EVIDENCE)[1] == []


def test_nothing_added_outside_the_narrow_case():
    # not a punishment question
    assert pc.add_missing(EN_ANSWER, EN_ANSWER, "What is qatl-i-amd?", EVIDENCE)[1] == []
    # the answer does not cite 302
    other = EN_ANSWER.replace("Section 302", "Section 300")
    assert pc.add_missing(other, other, EN_Q, EVIDENCE)[1] == []
    # 302's text was never in the evidence
    assert pc.add_missing(EN_ANSWER, EN_ANSWER, EN_Q, [])[1] == []
    # a continuation chunk, not the section's opening text
    tail = [{**EVIDENCE[0], "content": "circumstances of the case ... (c) punished with imprisonment for "
                                          "a term which may extend to twenty-five years"}]
    assert pc.add_missing(EN_ANSWER, EN_ANSWER, EN_Q, tail)[1] == []


PPC_304 = (
    "304. Proof of qatl-i-amd liable to qisas, etc.: \n(1) Proof of qatl-i-amd shall be in any of the "
    "following forms, namely: - \n(a) the accused makes before a Court competent to try the offence a "
    "voluntary and true \nconfession of the commission of the offence; or \n(b) by the evidence as provided "
    "in Article 17 of the Qanun-e-Shahadat, 1984 (P.O. No. 10 of \n1984). \n \n  \n(2) The provisions of "
    "sub-section (1) shall, mutatis, mutandis, apply to a hurt liable to qisas.")
EV_304 = EVIDENCE + [{"id": "8", "kind": "statute", "statute": "PPC 1860", "section": "304", "content": PPC_304}]
# The live sentence (2026-12-03), and the correct clause (b) line beside it.
WRONG_UR = "اس سزا کے نفاذ کے لیے سیکشن 304 کے تحت قتل کے ثبوت کی ضرورت ہے، جیسے کہ ملزم کا خود اعتراف۔"
RIGHT_UR = "اگر سیکشن 304 میں بیان کردہ ثبوت موجود نہ ہوں تو سزائے موت یا عمر قید (ta'zir) دی جا سکتی ہے۔"


def test_a_qisas_only_proof_stated_as_a_general_requirement_is_replaced():
    answer = f"**قانونی تجزیہ:** {RIGHT_UR} {WRONG_UR} [8]\n\n**نتیجہ:** ..."
    out, replaced = pc.scope_qisas_proof(answer, EV_304, urdu=True)
    assert replaced == [WRONG_UR]
    assert WRONG_UR not in out and RIGHT_UR in out
    assert 'PPC 1860 دفعہ 304 کا اپنا عنوان ہے: "Proof of qatl-i-amd liable to qisas, etc."' in out
    assert out.endswith("[8]\n\n**نتیجہ:** ...")


def test_english_and_the_sentences_left_alone():
    wrong = "Proof under Section 304 PPC is required for any sentence of qatl-i-amd."
    out, replaced = pc.scope_qisas_proof(f"Analysis. {wrong} End.", EV_304)
    assert replaced == [wrong]
    assert 'PPC 1860 Section 304 is headed "Proof of qatl-i-amd liable to qisas, etc."' in out
    for fine in ("Qisas requires proof under Section 304 PPC.",                 # names qisas
                 "Section 304 PPC lists confession as a form of proof.",        # no requirement
                 "Proof under Section 304 CrPC is required.",                   # another Act
                 "Section 30 is required reading."):                            # another section
        assert pc.scope_qisas_proof(fine, EV_304)[1] == []
    # 304's text was not in the evidence: nothing to quote, nothing changed
    assert pc.scope_qisas_proof(wrong, EVIDENCE)[1] == []


def test_a_stray_letter_in_prose_is_not_a_clause_list():
    text = "392. Punishment for robbery: imprisonment ... see clause (b) of section 390 ... ten years"
    assert pc._clauses(text) == []
