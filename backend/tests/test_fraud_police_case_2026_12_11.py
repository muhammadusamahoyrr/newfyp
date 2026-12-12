"""2026-12-11 demo miss (lawyer research):
  1. "person not fullfilled the agreemnt and do the fraud as well" got the
     canned "Understood…" reply -- triage classed a new fact as "affirm".
  2. "so does this is in police case" answered "not a police case": no
     cheating provision (PPC 420) was retrieved, and the follow-up did not
     carry the fraud stated a turn earlier.
"""
from __future__ import annotations

import pytest
from langchain_core.messages import AIMessage, HumanMessage

from app.ai.nodes import retrieval_node as rn
from app.ai.nodes import triage_node as tn

PPC_420 = {"statute": "PPC 1860", "section_number": "420", "chunk_id": "statutes_ppc_1860_0600",
           "content": "420. Cheating and dishonestly inducing delivery of property"}
OTHER = {"statute": "CPC 1908", "section_number": "16", "chunk_id": "statutes_cpc_1908_0016",
         "content": "16. Suits to be instituted where subject-matter situate"}


@pytest.mark.parametrize("q", ["ok", "thanks", "theek hai", "got it, shukria"])
def test_bare_acknowledgements_stay_canned(q):
    assert tn._is_bare_ack(q)


@pytest.mark.parametrize("q", [
    "person not fullfilled the agreemnt and do the fraud as well",
    "he did fraud",
    "ok but is this a police case",
    "ok, now how do I file an FIR?",
])
def test_new_facts_or_questions_are_not_acknowledgements(q):
    assert not tn._is_bare_ack(q)


async def test_affirm_label_on_a_new_fact_runs_full_triage(monkeypatch):
    async def _affirm(*a, **k):
        return tn.FollowupIntent(intent="affirm", confidence=0.95)

    class _Stop(Exception):
        pass

    def _no_full_triage(*a, **k):
        raise _Stop()

    monkeypatch.setattr(tn, "_detect_intent", _affirm)
    monkeypatch.setattr(tn, "get_structured_llm", _no_full_triage)
    state = {"query": "person not fullfilled the agreemnt and do the fraud as well",
             "messages": [HumanMessage(content="agreement with Danish"), AIMessage(content="Civil suit...")]}
    with pytest.raises(_Stop):          # reached full triage, no canned reply
        await tn.triage_node(state)


def _fake_fetch(seen):
    def fetch(cits):
        seen.extend(c.section for c in cits)
        return {c.key: [dict(PPC_420)] for c in cits if c.section == "420"}
    return fetch


async def test_research_follow_up_carries_fraud_from_an_earlier_turn(monkeypatch):
    from app.ai import exact_provision
    seen: list = []
    monkeypatch.setattr(exact_provision, "fetch", _fake_fetch(seen))
    state = {"surface": "research", "query": "so does this is in police case",
             "messages": [HumanMessage(content="i have done agreement with mr danish in 2022"),
                          AIMessage(content="Breach of contract..."),
                          HumanMessage(content="person not fullfilled the agreemnt and do the fraud as well"),
                          AIMessage(content="Understood."),
                          HumanMessage(content="so does this is in police case")]}
    out = await rn.apply_concept_provisions(state, [dict(OTHER)])
    assert "420" in seen
    assert out[0]["chunk_id"] == PPC_420["chunk_id"]


async def test_no_fraud_words_no_420(monkeypatch):
    from app.ai import exact_provision
    seen: list = []
    monkeypatch.setattr(exact_provision, "fetch", _fake_fetch(seen))
    state = {"surface": "research", "query": "why this is not a police case",
             "messages": [HumanMessage(content="he did not fulfil the agreement"),
                          HumanMessage(content="why this is not a police case")]}
    assert await rn.apply_concept_provisions(state, [dict(OTHER)]) == [OTHER]
    assert seen == []
