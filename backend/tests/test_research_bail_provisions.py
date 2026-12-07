"""Lawyer research: a bail question carries the text of 497 / 498 CrPC
(ai/issue_lookup.fetch_bail, 2026-12-03). Offline: the corpus lookup is stubbed.

Live: "What is the punishment under Section 489-F PPC ..., and is the offence
bailable?" was answered with Sections 497 / 498 CrPC, and each of those claims
came back "Not verified": only 489-F (named) was fetched, so the checker had no
CrPC text to hold the claims against.
"""
from __future__ import annotations

import asyncio

import pytest

from app.ai import exact_provision, issue_lookup
from app.core.config import settings

# Real corpus openings (CrPC 1898), trimmed.
CRPC_497 = {"statute": "CrPC 1898", "section_number": "497", "chunk_id": "secv2_crpc_497",
            "exact_provision": "Section 497 CrPC",
            "content": "497. When bail may be taken in case of non-bailable offence: (1) When any person "
                       "accused of any non-bailable offence is arrested ... he may be released on bail"}
CRPC_498 = {"statute": "CrPC 1898", "section_number": "498", "chunk_id": "secv2_crpc_498",
            "exact_provision": "Section 498 CrPC",
            "content": "498. Power to direct admission to bail or reduction of bail: The amount of every bond"}
PPC_489F = {"statute": "PPC 1860", "section_number": "489-F", "chunk_id": "statutes_ppc_1860_0760",
            "exact_provision": "Section 489-F PPC",
            "content": "489- F.  Dishonestly issuing a cheque:  Whoever dishonestly issues a cheque towards "
                       "repayment of a loan ... shall be punishable with imprisonment which may extend to three years"}
OTHER = {"statute": "PPC 1860", "section_number": "420", "chunk_id": "ppc-420", "content": "420. Cheating ..."}

BY_LABEL = {"Section 497 CrPC": [CRPC_497], "Section 498 CrPC": [CRPC_498], "Section 489-F PPC": [PPC_489F]}


@pytest.fixture
def corpus(monkeypatch):
    asked = []

    def fetch(citations, research=False, **_):
        asked.append((tuple(exact_provision.label(c) for c in citations), research))
        return {exact_provision.label(c): list(BY_LABEL.get(exact_provision.label(c), [])) for c in citations}

    monkeypatch.setattr(exact_provision, "fetch", fetch)
    monkeypatch.setattr(issue_lookup, "fetch_governing", lambda *a, **k: [])
    return asked


@pytest.mark.parametrize("question, sections", [
    ("Is the offence under Section 489-F PPC bailable?", ["497", "498"]),
    ("Can bail be granted to an accused of qatl-i-amd?", ["497", "498"]),
    ("Is pre-arrest bail available for a 489-F case?", ["498", "497"]),
    ("489-F mein zamanat ho sakti hai?", ["497", "498"]),
    ("کیا اس جرم میں ضمانت ہو سکتی ہے؟", ["497", "498"]),
    ("What is the punishment under Section 489-F PPC?", []),
    ("The landlord took the security deposit; can I get it back?", []),
])
def test_a_bail_question_asks_for_497_and_498_crpc(question, sections):
    assert [c.section for c, _ in issue_lookup.bail_provisions(question)] == sections
    assert all(c.key[0] == "CRPC" for c, _ in issue_lookup.bail_provisions(question))


def test_the_bail_text_is_fetched_from_the_research_index(corpus):
    out = issue_lookup.fetch_bail("Is the offence under Section 489-F PPC bailable?")
    assert [c["chunk_id"] for c in out] == ["secv2_crpc_497", "secv2_crpc_498"]
    assert out[0]["bail_provision"]["section"] == "497"
    assert corpus == [(("Section 497 CrPC", "Section 498 CrPC"), True)]


def test_a_bail_provision_brings_the_chunk_after_its_opening(monkeypatch):
    """Live: 498's opening stops before "High Court or Court of Session may ...
    direct that any person be admitted to bail"; the claim naming the court was
    "partial". At most two chunks per provision."""
    seen = {}
    more = [{**CRPC_498, "chunk_id": f"secv2_crpc_498_{n}"} for n in (2, 3)]

    def fetch(citations, research=False, include_continuations=False, **_):
        seen["continuations"] = include_continuations
        return {exact_provision.label(c): (BY_LABEL.get(exact_provision.label(c), [])
                                           + (more if include_continuations and c.section == "498" else []))
                for c in citations}

    monkeypatch.setattr(exact_provision, "fetch", fetch)
    out = issue_lookup.fetch_bail("Is it bailable?")
    assert seen["continuations"] is True
    assert [c["chunk_id"] for c in out] == ["secv2_crpc_497", "secv2_crpc_498", "secv2_crpc_498_2"]


def _run(state, chunks):
    from app.ai.nodes.retrieval_node import apply_client_exact_provisions
    return asyncio.run(apply_client_exact_provisions(state, list(chunks)))


def test_research_pins_the_bail_text_after_the_section_the_lawyer_named(corpus, monkeypatch):
    monkeypatch.setattr(settings, "research_answer_safeguards", True)
    q = "What is the punishment under Section 489-F PPC, and is the offence bailable?"
    out, named = _run({"surface": "research", "query": q}, [OTHER])
    assert [c["chunk_id"] for c in out] == ["statutes_ppc_1860_0760", "secv2_crpc_497", "secv2_crpc_498", "ppc-420"]
    # Fetched because the issue needs them, not because the lawyer named them.
    assert named == {"Section 489-F PPC": True}
    # Kept through grading: the grader re-pins every chunk carrying exact_provision.
    assert exact_provision.exact_from(out)[:3] == out[:3]


def test_research_with_safeguards_off_is_unchanged(corpus, monkeypatch):
    monkeypatch.setattr(settings, "research_answer_safeguards", False)
    q = "Is the offence under Section 489-F PPC bailable?"
    assert _run({"surface": "research", "query": q}, [OTHER]) == ([OTHER], {})
    assert corpus == []


def test_client_chat_gets_no_bail_lookup(corpus, monkeypatch):
    monkeypatch.setattr(settings, "research_answer_safeguards", True)
    out, _ = _run({"surface": "client", "query": "489-F mein zamanat ho sakti hai?"}, [OTHER])
    assert not any(c.get("bail_provision") for c in out)
    assert all("Section 497 CrPC" not in labels for labels, _ in corpus)


def test_a_bail_provision_missing_from_the_corpus_adds_nothing(monkeypatch):
    monkeypatch.setattr(exact_provision, "fetch", lambda cits, research=False, **_: {
        exact_provision.label(c): [] for c in cits})
    assert issue_lookup.fetch_bail("Is it bailable?") == []


def test_the_cache_rejects_answers_written_before_the_bail_lookup():
    from app.ai import cache
    assert cache.DECISION_POLICY_VERSION not in {f"v{i}" for i in range(1, 9)}


# Live, after the lookup: three bail claims fell to "issue relevance not
# established" -- "bailable" shares no stem with 498's "bail" -- and one such
# claim pins the whole answer at Low.
def _evidence():
    return [
        {"id": 1, "kind": "statute", **{k: v for k, v in CRPC_498.items() if k != "exact_provision"}},
        {"id": 2, "kind": "statute", "statute": "Punjab Land Revenue Act 1967", "section_number": "91",
         "chunk_id": "plra-91", "content": "91. Remedy when liability for an arrear of land revenue is denied."},
    ]


def test_a_bail_provision_is_on_the_issue_of_a_bail_question():
    from app.ai import issue_relevance
    claims = [{"text": "Pre-arrest bail lies under 498 CrPC.", "support": "supported", "source_ids": [1]},
              {"text": "Land revenue arrears.", "support": "supported", "source_ids": [2]}]
    out = issue_relevance.downgrade(claims, _evidence(), "Is the offence under Section 489-F PPC bailable?")
    assert [c["support"] for c in out] == ["supported", "unassessed"]


def test_a_bail_provision_gets_no_pass_on_a_question_that_is_not_about_bail():
    from app.ai import issue_relevance
    claims = [{"text": "Section 498 CrPC.", "support": "supported", "source_ids": [1]}]
    out = issue_relevance.downgrade(claims, _evidence(), "What is the punishment for a dishonoured cheque?")
    assert out[0]["support"] == "unassessed"


# Live, pre-emption question: "Applicable Law: PPC Section 302 is not applicable
# here, ..." -- the model copied the prompt's own format example.
def test_the_answer_format_example_names_no_real_section():
    from app.ai.nodes import generation_node as g
    for prompt in (g._SYSTEM_EN, g._SYSTEM_UR):
        assert "302" not in prompt
    assert '"[Act] Section [number] — [short title]"' in g._SYSTEM_EN
