"""Intake end summary as guidance, not an echo (2026-12-10).

Three demo cases came back with no law and the client's own story pasted back
as the "summary". Two causes: the law search never saw the chosen sub-type
(a story like "what can I do next" gave it nothing to match), and a withheld
legal summary was replaced by the story itself.
"""
from app.ai import intake_output_guard as guard
from app.ai.nodes import intake_node
from app.services import intake_forms
from app.services.intake_service import _with_hint

STORY = "Someone stole my motorcycle from outside my house last night."


def test_the_hint_names_the_sub_type_and_the_topic_options_picked():
    hint = intake_forms.retrieval_hint("criminal", "cheque_bounce",
                                       {"side": "received", "return_memo": "no", "fir_filed": "dont_know"})
    assert hint.startswith("Cheque bounce")
    assert "The one who got the cheque" in hint
    # yes / no / don't-know answers never steer the search
    assert " No" not in hint and "Don't know" not in hint


def test_no_hint_for_something_else_or_an_unknown_sub_type():
    assert intake_forms.retrieval_hint("criminal", "other", {}) == ""
    assert intake_forms.retrieval_hint("criminal", "nope", {}) == ""
    assert intake_forms.retrieval_hint(None, None, None) == ""


def test_the_hint_is_added_to_the_search_text_only_when_there_is_one():
    assert _with_hint("my story", "Cheque bounce") == "my story\nCheque bounce"
    assert _with_hint("my story", "") == "my story"


def _withheld(situation=None):
    a = {"summary": "Your motorcycle was stolen, constituting theft under the law.",
         "recommended_actions": ["Collect all documents related to the offence."],
         "recommended_action_kinds": ["general"],
         "claim_assessments": [{"index": "1", "kind": "summary", "text": "s",
                                "citation_status": "matched", "support": "unsupported"}],
         "law_citations": [], "applicable_laws": [], "evidence_gate": {"status": "supported"},
         "grounding_status": "supported", "grounded": False, "risk_level": "low",
         "uncited_legal_actions": []}
    if situation is not None:
        a["situation"] = situation
    return guard.enforce(a, story=STORY)


def test_a_withheld_summary_shows_the_short_situation_not_the_story():
    out = _withheld("Your motorcycle was taken from outside your home and you want to report it.")
    assert out["summary"] == "Your motorcycle was taken from outside your home and you want to report it."
    assert STORY not in out["summary"] and "constituting" not in out["summary"]
    assert out["output_guard"]["summary_withheld"]


def test_without_a_situation_it_says_so_plainly_and_still_no_story():
    out = _withheld()
    assert out["summary"] == guard.SUMMARY_WITHHELD
    assert STORY not in out["summary"]


def test_the_model_is_asked_for_a_situation_with_no_law_or_prediction():
    assert "- situation:" in intake_node.SYSTEM_PROMPT
    assert "no prediction" in intake_node.SYSTEM_PROMPT
    assert intake_node.IntakeOutput(summary="s", situation="x").situation == "x"


def test_a_summary_that_only_named_an_unmatched_law_falls_back_to_the_situation():
    a = {"summary": "The theft falls under Section 381 PPC.", "situation": "Your motorcycle was taken at night.",
         "recommended_actions": [], "recommended_action_kinds": [],
         "claim_assessments": [{"index": "1", "kind": "summary", "text": "s",
                                "citation_status": "matched", "support": "supported"}],
         "law_citations": [{"statute": "PPC 1860", "section": "381-A", "status": "bound"}],
         "applicable_laws": [], "evidence_gate": {"status": "supported"},
         "grounding_status": "supported", "grounded": False, "risk_level": "low",
         "uncited_legal_actions": []}
    out = guard.enforce(a, story=STORY)
    assert out["summary"] == "Your motorcycle was taken at night."
    assert guard.PROVISION_MISMATCH_SENTENCE not in out["summary"]
    assert out["output_guard"]["visible_provision_mismatches"][0]["where"] == "summary"
