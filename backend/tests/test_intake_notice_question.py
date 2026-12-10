"""Legal notice is offered as a question for the lawyer (2026-12-10).

Cheque diagnostic, 3 runs: the "send a legal notice" step was removed in one
run, kept as plain advice in another, and kept naming Section 489-F in the
third although the claim judge called it only "partial". The judge's label is
"partial" (answer_citations.SUPPORT_VALUES); the guard compared against
"partially_supported", so the formal-step rule never fired on a claim.
"""
from __future__ import annotations

from app.ai import intake_output_guard as guard
from app.ai.answer_citations import SUPPORT_VALUES

BOUND = {"statute": "PPC 1860", "section": "489-F", "status": "bound"}
FIR = "File a criminal complaint with the police under Section 489-F of the PPC against the drawer."
KEEP = "Collect and preserve the bounced cheque and the bank memo."
NOTICE_489F = ("Send a formal legal notice to the drawer demanding payment of the amount due and "
               "warning of criminal proceedings under Section 489-F.")
NOTICE_PLAIN = "Consider sending a formal legal notice to the drawer demanding payment before proceeding."


def _claim(i, text, support, matched=True):
    return {"index": str(i), "kind": "action", "action_kind": "legal", "text": text,
            "citation_status": "matched" if matched else "unresolved", "support": support}


def _an(actions, kinds, claims):
    return {"summary": "s", "recommended_actions": list(actions), "recommended_action_kinds": list(kinds),
            "claim_assessments": list(claims), "law_citations": [BOUND], "applicable_laws": [],
            "evidence_gate": {"status": "supported"}, "grounding_status": "grounded", "grounded": True,
            "risk_level": "low", "uncited_legal_actions": []}


def test_partial_notice_naming_a_section_becomes_the_question():
    out = guard.enforce(_an([FIR, NOTICE_489F, KEEP], ["legal", "legal", "general"],
                            [_claim(2, FIR, "supported"), _claim(3, NOTICE_489F, "partial")]))
    acts = out["recommended_actions"]
    assert NOTICE_489F not in acts and guard.NOTICE_QUESTION in acts
    assert FIR in acts and KEEP in acts
    assert not any("489" in a for a in acts if a != FIR)
    # The question already sends them to a lawyer; no second generic step for it.
    assert guard.LAWYER_REVIEW_STEP not in acts
    assert out["output_guard"]["removed_actions"][0]["reason"] == guard.NOTICE_AS_QUESTION


def test_plain_unassessed_notice_advice_also_becomes_the_question():
    out = guard.enforce(_an([FIR, NOTICE_PLAIN], ["legal", "general"],
                            [_claim(2, FIR, "supported"), _claim(3, NOTICE_PLAIN, "unassessed", matched=False)]))
    assert NOTICE_PLAIN not in out["recommended_actions"]
    assert out["recommended_actions"].count(guard.NOTICE_QUESTION) == 1


def test_a_fully_supported_notice_step_stays():
    out = guard.enforce(_an([NOTICE_489F], ["legal"], [_claim(2, NOTICE_489F, "supported")]))
    assert out["recommended_actions"] == [NOTICE_489F]


def test_question_appears_once_and_other_removals_still_add_the_lawyer_step():
    lawyer_legal = "Consult a criminal lawyer experienced in cheque matters."
    out = guard.enforce(_an([FIR, NOTICE_489F, NOTICE_PLAIN, lawyer_legal], ["legal"] * 4,
                            [_claim(2, FIR, "supported"), _claim(3, NOTICE_489F, "partial")]))
    acts = out["recommended_actions"]
    assert acts.count(guard.NOTICE_QUESTION) == 1
    assert lawyer_legal not in acts and guard.LAWYER_REVIEW_STEP in acts


def test_the_judge_label_partial_is_what_the_formal_rule_checks():
    assert "partial" in SUPPORT_VALUES and "partially_supported" not in SUPPORT_VALUES
    fir = "Lodge an FIR under Section 489-F PPC for the dishonoured cheque."
    out = guard.enforce(_an([fir, KEEP], ["legal", "general"], [_claim(2, fir, "partial")]))
    assert fir not in out["recommended_actions"]
    assert out["output_guard"]["removed_actions"][0]["reason"] == "formal_action_not_fully_supported"


def test_roman_and_urdu_notice_wording_is_caught():
    for t in ("Drawer ko notice bhej dein.", "دراز کنندہ کو قانونی نوٹس بھیجیں۔"):
        out = guard.enforce(_an([t], ["general"], []))
        assert out["recommended_actions"] == [guard.NOTICE_QUESTION]
