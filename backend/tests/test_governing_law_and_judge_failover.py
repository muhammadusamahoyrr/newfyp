"""#2 governing-law discipline and #4 grounding-judge crash (2026-12-12 full trace)."""
import asyncio

import pytest
from langchain_core.messages import HumanMessage

from app.ai import governing_law as gl


def _c(statute, sec="1"):
    return {"statute": statute, "section_number": sec, "content": "x"}


CHUNKS = [_c("Muslim Family Laws Ordinance 1961", "7"), _c("Divorce Act 1869", "36"),
          _c("Parsi Marriage and Divorce Act 1936", "33"), _c("Hindu Widows' Re-marriage Act 1856", "2"),
          _c("Succession Act 1925", "44")]


def test_non_muslim_personal_law_dropped_by_default():
    out = gl.drop_inapplicable_personal_law(CHUNKS, {"query": "my husband said talaq three times"})
    assert [c["statute"] for c in out] == ["Muslim Family Laws Ordinance 1961", "Succession Act 1925"]


@pytest.mark.parametrize("q", ["I am a Christian woman, can I get a divorce?",
                               "we are Hindu, my husband left", "masihi shadi ka talaq"])
def test_kept_when_user_names_the_community(q):
    assert len(gl.drop_inapplicable_personal_law(CHUNKS, {"query": q})) == len(CHUNKS)


def test_community_named_in_an_earlier_turn_counts():
    st = {"query": "how do I file?", "messages": [HumanMessage(content="I am Christian"),
                                                  HumanMessage(content="how do I file?")]}
    assert len(gl.drop_inapplicable_personal_law(CHUNKS, st)) == len(CHUNKS)


def test_rider_text():
    assert "not in the sources available" in gl.rider(False)
    assert "Never cite a section from memory" in gl.rider(False)
    assert "یادداشت" in gl.rider(True)


# ── #4: structured parse errors fail over; a dead judge never kills the turn ──

def test_structured_chain_fails_over_on_parse_errors():
    from app.ai import llm
    assert KeyError in llm._STRUCTURED_FAILOVER_EXCEPTIONS
    assert KeyError not in llm._FAILOVER_EXCEPTIONS, "plain text chains unchanged"


def test_keyerror_moves_to_next_provider():
    from langchain_core.runnables import RunnableLambda
    from app.ai import llm

    def bad(_):
        raise KeyError("functions.GroundingOutput")
    chain = llm._with_failover([RunnableLambda(bad), RunnableLambda(lambda _: "ok")],
                               llm._STRUCTURED_FAILOVER_EXCEPTIONS)
    assert chain.invoke("x") == "ok"


def test_judge_failure_marks_ungrounded_instead_of_raising(monkeypatch):
    from app.ai.nodes import hallucination_node as hn

    class Dead:
        def invoke(self, _):
            raise KeyError("functions.GroundingOutput")
    monkeypatch.setattr(hn, "get_structured_llm", lambda *a, **k: Dead())
    state = {"answer": "Cheating is punishable under Section 420 PPC [1].", "surface": "research",
             "query": "fraud", "confidence": 0.8,
             "reranked_chunks": [{"statute": "PPC 1860", "section_number": "420", "content": "420. Cheating"}]}
    out = asyncio.run(hn.hallucination_node(state))
    assert out["is_grounded"] is False
    assert "Caution" in out["answer"]
    assert all(c.get("support") in (None, "unassessed") for c in out.get("claim_assessments") or [])
