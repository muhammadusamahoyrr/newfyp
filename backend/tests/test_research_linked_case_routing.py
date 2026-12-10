"""Lawyer research with a case linked from the top bar (2026-12-10).

"i have link a case can you give me info" was answered with "please share the
case number": routing sent the vague question to clarification because it
never looked at the linked case. Offline: routing and fact-gap only.
"""
import asyncio

from app.ai.graph.edges import (
    is_case_linked_research, linked_case_type, route_after_triage)
from app.ai.nodes import fact_gap_node as fg
from app.ai.nodes.triage_node import _resolved_case_type

CASE = {"title": "Pre-emption of 2 kanal plot", "case_type": "civil",
        "province": "punjab", "description": "Imran Ali claims pre-emption over a plot sold."}


def _state(**kw):
    base = {"surface": "research", "query": "i have link a case can you give me info",
            "case_context": dict(CASE), "case_type": "unknown", "province": "punjab",
            "routing_mode": "hybrid", "classifier_confidence": 0.0,
            "case_type_confidence": 0.0, "known_facts": [], "complexity": "complex",
            "clarification_attempts": 0}
    base.update(kw)
    return base


def test_linked_case_type_comes_from_the_case():
    assert linked_case_type(_state()) == "civil"
    assert _resolved_case_type(_state()) == "civil"


def test_a_vague_question_on_a_linked_case_is_not_sent_to_clarification():
    assert is_case_linked_research(_state())
    assert route_after_triage(_state()) == "fact_gap_node"


def test_fact_gap_does_not_ask_when_the_case_holds_the_facts(monkeypatch):
    monkeypatch.setattr(fg, "get_llm", lambda **k: (_ for _ in ()).throw(AssertionError("asked")))
    out = asyncio.run(fg.fact_gap_node(_state(case_type="civil")))
    assert out["needs_clarification"] is False


def test_without_a_linked_case_routing_is_unchanged():
    s = _state(case_context=None)
    assert not is_case_linked_research(s)
    assert route_after_triage(s) == "clarification_node"


def test_client_surface_is_not_affected():
    s = _state(surface="client")
    assert not is_case_linked_research(s)


def test_a_case_without_facts_does_not_bypass():
    s = _state(case_context={"case_type": "civil"})
    assert not is_case_linked_research(s)
