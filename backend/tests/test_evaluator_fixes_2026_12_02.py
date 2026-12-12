"""Three client-evaluator failures (2026-12-02). Offline: fake models, and an
in-memory corpus holding real texts.

  1. A fast model that hit the token cap ended the chat turn as "temporarily
     unavailable" although other providers were configured.
  2. A bounced cheque filed as a civil matter showed CPC s.34 as its only law:
     the cheque offence (PPC 489-F) lives in the criminal collection.
  3. A legal notice told the recipient to "Demand payment": the amount the
     client had stated was lost.
"""
from __future__ import annotations

import json

import openai
import pytest
from langchain_core.runnables import RunnableLambda

from app.ai import llm
from app.ai.nodes import retrieval_grader_node as grader
from app.ai.nodes import retrieval_node as rn
from app.ai.nodes.intake_evidence_gate_node import decide
from app.services import document_service
from tests.test_exact_provision import CRPC_ROW_489F, PPC_489F, corpus  # noqa: F401 -- fixture


# 1. failover
def _raising(exc):
    def run(_):
        raise exc
    return RunnableLambda(run)


def _stop(cls):
    # The SDK constructors need a full completion object; only the type matters.
    exc = cls.__new__(cls)
    Exception.__init__(exc, "stopped")
    return exc


def test_a_token_cap_stop_fails_over_to_the_next_provider():
    chain = llm._with_failover([_raising(_stop(openai.LengthFinishReasonError)),
                                RunnableLambda(lambda _: "second")])
    assert chain.invoke("q") == "second"


def test_a_content_filter_stop_still_surfaces():
    chain = llm._with_failover([_raising(_stop(openai.ContentFilterFinishReasonError)),
                                RunnableLambda(lambda _: "second")])
    with pytest.raises(openai.ContentFilterFinishReasonError):
        chain.invoke("q")


# 2. 489-F reaches a civil intake
STORY = ('Maine apne business partner ko 5 lakh rupay udhaar diye the. Usne mujhe 15 August 2026 ka cheque diya. '
         'Jab maine cheque bank mein lagaya to "insufficient funds" ki wajah se bounce ho gaya.')
CPC_34 = {"statute": "CPC 1908", "section_number": "34", "chunk_id": "statutes_cpc_1908_0034",
          "content": "34. Interest: Where the decree is for the payment of money", "province": "federal"}


def _state(**kw):
    return {"query": STORY, "user_text": STORY, "case_type": "civil", "province": "punjab",
            "retrieval_policy": {"purpose": "intake", "min_chunks": 0, "include_ungraded": False}, **kw}


async def test_a_bounced_cheque_brings_489f_into_a_civil_intake(corpus):  # noqa: F811
    out = await rn.apply_concept_provisions(_state(), [dict(CPC_34)])
    assert [c["chunk_id"] for c in out] == [PPC_489F["chunk_id"], CPC_34["chunk_id"]]
    assert CRPC_ROW_489F["chunk_id"] not in [c["chunk_id"] for c in out]


@pytest.mark.parametrize("state", [
    _state(retrieval_policy={}),                                          # no surface
    _state(user_text="My cheque did not bounce, he simply did not pay.",  # negated
           query="My cheque did not bounce, he simply did not pay."),
    _state(user_text="My landlord kept my deposit.", query=STORY),        # AI-authored text is not the story
    _state(issue_scope={"retrieval_bound": True, "supported_text": "My landlord kept my deposit."}),
])
async def test_489f_is_not_added_elsewhere(corpus, state):  # noqa: F811
    assert await rn.apply_concept_provisions(state, [dict(CPC_34)]) == [CPC_34]


# 2026-12-11: lawyer research now takes part (the fraud / police-case miss).
async def test_research_surface_also_gets_489f(corpus):  # noqa: F811
    out = await rn.apply_concept_provisions(_state(retrieval_policy={}, surface="research"), [dict(CPC_34)])
    assert out[0]["chunk_id"] == PPC_489F["chunk_id"]


async def test_grading_cannot_drop_it_and_the_gate_admits_it(corpus, monkeypatch):  # noqa: F811
    class _LLM:
        def invoke(self, _):
            return type("R", (), {"content": "[0,0]"})()

    async def _noop(*a, **k):
        return None

    class _Signals:
        aggregate, variance, lexical = 0.1, 0.0, 0.0

    monkeypatch.setattr(grader, "get_fast_llm", lambda **k: _LLM())
    monkeypatch.setattr(grader, "similarity_scores", lambda *a: [0.0, 0.0])
    monkeypatch.setattr(grader, "_record_observation", _noop)
    # The grader rejects everything: what retrieval pinned must still survive.
    monkeypatch.setattr(grader, "score_retrieval_batch", lambda **k: ([], _Signals()))
    state = _state()
    state["retrieved_chunks"] = await rn.apply_concept_provisions(state, [dict(CPC_34)])
    graded = (await grader.retrieval_grader_node(state))["reranked_chunks"]
    assert [c["chunk_id"] for c in graded] == [PPC_489F["chunk_id"]]
    admissible, record = decide(chunks=graded, retrieval_error=False, province="punjab",
                                user_text=STORY, relevance_score=0.1)
    assert record["status"] == "supported" and len(admissible) == 1


async def test_retrieval_node_itself_calls_it(corpus, monkeypatch):  # noqa: F811
    class _Retriever:
        def invoke(self, _):
            return []

    async def _expand(q, **k):
        return q

    monkeypatch.setattr(rn, "build_retriever", lambda *a: _Retriever())
    monkeypatch.setattr(rn, "_expand_query", _expand)
    policy = {"purpose": "intake", "case_law": False, "multi_query": False}
    out = await rn.retrieval_node(_state(retrieval_policy=policy))
    assert [c["chunk_id"] for c in out["retrieved_chunks"]] == [PPC_489F["chunk_id"]]


# 3. the notice's demand
DESC = "Legal notice for a bounced cheque. I lent Rs. 500,000. Demand payment in 15 days."


@pytest.fixture
def reply(monkeypatch):
    box = {}

    class _LLM:
        def invoke(self, messages):
            box["messages"] = messages
            return type("R", (), {"content": json.dumps({"demand": box["demand"]})})()

    monkeypatch.setattr(llm, "get_llm", lambda **k: _LLM())
    return box


@pytest.mark.parametrize("demand", ["Demand payment", "Payment within 15 days", "demands immediate repayment",
                                    "Pay the amount due"])
async def test_a_bare_demand_is_left_for_the_client_to_state(reply, demand):
    reply["demand"] = demand
    assert (await document_service.extract_fields_from_text(DESC, "legal_notice"))["demand"] == ""


@pytest.mark.parametrize("demand,source", [
    ("Pay Rs. 500,000 to the sender.", DESC),
    ("Pay 5 lakh rupay", DESC),
    ("Pay 500,000", DESC),
    ("Vacate the shop and pay the arrears", "Rent is Rs. 30,000 per month and he will not leave."),
    ("Demand payment", "He owes me money."),     # no amount was stated: nothing was lost
])
async def test_a_real_demand_is_kept(reply, demand, source):
    reply["demand"] = demand
    assert (await document_service.extract_fields_from_text(source, "legal_notice"))["demand"] == demand


async def test_the_prompt_asks_for_the_amount(reply):
    reply["demand"] = "Pay Rs. 500,000"
    await document_service.extract_fields_from_text(DESC, "legal_notice")
    assert "include the exact amount the description states" in reply["messages"][1]["content"]


@pytest.mark.parametrize("replies,expected", [
    (["{broken", json.dumps({"sender_name": "Ali"})], {"sender_name": "Ali"}),
    (["{broken", "{still broken", json.dumps({"sender_name": "never reached"})], {}),
])
async def test_one_broken_reply_is_retried_once(monkeypatch, replies, expected):
    class _LLM:
        def invoke(self, _):
            return type("R", (), {"content": replies.pop(0)})()

    monkeypatch.setattr(llm, "get_llm", lambda **k: _LLM())
    assert await document_service.extract_fields_from_text(DESC, "legal_notice") == expected


# 2b. the same provision in client chat, whatever the triage routed it to
CHAT_Q = "mera cheque bounce ho gaya hai, 5 lakh ka tha. ab mein kya karun?"


async def test_client_chat_gets_489f_on_a_civil_route(corpus):  # noqa: F811
    state = {"surface": "client", "query": CHAT_Q, "case_type": "civil"}
    out = await rn.apply_concept_provisions(state, [dict(CPC_34)])
    assert [c["chunk_id"] for c in out] == [PPC_489F["chunk_id"], CPC_34["chunk_id"]]


async def test_make_it_short_rereads_the_previous_question(corpus):  # noqa: F811
    state = {"surface": "client", "query": "make it short", "followup_intent": "format",
             "followup_base_query": CHAT_Q}
    assert (await rn.apply_concept_provisions(state, []))[0]["chunk_id"] == PPC_489F["chunk_id"]


async def test_a_provision_the_client_named_keeps_the_lead(corpus):  # noqa: F811
    state = {"surface": "client", "query": CHAT_Q}
    named = [{"statute": "PPC 1860", "section_number": "420", "chunk_id": "c420", "content": "420."}]
    assert await rn.apply_concept_provisions(state, named, {"Section 420 PPC": True}) == named


async def test_the_retrieval_node_does_it_for_client_chat(corpus, monkeypatch):  # noqa: F811
    class _Retriever:
        def invoke(self, _):
            return []

    async def _expand(q, **k):
        return q

    async def _none(*a, **k):
        return []

    async def _client(state, chunks):
        return chunks, {}

    monkeypatch.setattr(rn, "build_retriever", lambda *a: _Retriever())
    monkeypatch.setattr(rn, "_expand_query", _expand)
    monkeypatch.setattr(rn, "_retrieve_case_law", _none)
    monkeypatch.setattr(rn, "apply_client_exact_provisions", _client)
    out = await rn.retrieval_node({"surface": "client", "query": CHAT_Q, "case_type": "civil", "province": ""})
    assert [c["chunk_id"] for c in out["retrieved_chunks"]] == [PPC_489F["chunk_id"]]


# 2c. the chat turn after retrieval
CORRUPT = chr(6) + "d" + chr(6) + "er" + chr(6) + "1 5 lakh"
URDU = "میرا چیک باؤنس ہو گیا"


@pytest.mark.parametrize("reply_text,expected", [(CORRUPT, CHAT_Q), (URDU, URDU)])
async def test_a_corrupt_transliteration_is_not_used(monkeypatch, reply_text, expected):
    from app.ai.nodes import triage_node as tn

    class _LLM:
        def invoke(self, _):
            return tn.TriageOutput(category="legal", language="roman_urdu", normalized_query=reply_text,
                                   case_type="civil", case_type_confidence=0.6, complexity="simple",
                                   urgency="medium", province="punjab", known_facts=[], reason="x")

    monkeypatch.setattr(tn, "get_structured_llm", lambda *a, **k: _LLM())
    out = await tn.triage_node({"query": CHAT_Q, "surface": "client", "messages": []})
    assert out["normalized_query"] == expected


def _decide(surface="client", query=CHAT_Q, **chunk):
    from app.ai.decision_engine import run_decision_engine
    return run_decision_engine({"query": query, "surface": surface, "relevance_score": 0.13,
                                "signal_variance": 0.03, "case_type": "civil",
                                "reranked_chunks": [{**PPC_489F, **chunk}, dict(CPC_34)]})


async def test_the_governing_provision_is_answered_from_despite_a_low_mean(corpus):  # noqa: F811
    pinned = (await rn.apply_concept_provisions({"surface": "client", "query": CHAT_Q}, []))[0]
    assert pinned["concept_provision"] is True
    assert _decide(**pinned)["arbitration_output"] == "answer"


def test_without_it_or_off_the_client_surface_nothing_changes():
    assert _decide()["arbitration_output"] != "answer"
    assert _decide(surface="research", concept_provision=True)["arbitration_output"] != "answer"


def test_a_question_statutes_cannot_answer_is_still_refused():
    out = _decide(query="What is the current stamp duty rate on a cheque?", concept_provision=True)
    assert out["arbitration_source"] == "unanswerable"


@pytest.mark.parametrize("pinned,lang,query,rule", [
    (True, "roman_urdu", CHAT_Q, "do not assume"), (True, "ur", URDU, "فرض نہ کریں"),
    (False, "roman_urdu", CHAT_Q, None),
    (True, "roman_urdu", "Partner ne cheque diya tha jo bounce ho gaya", None),   # the side is stated
    (True, "ur", "پارٹنر نے چیک دیا تھا جو باؤنس ہو گیا", None),
    (True, "en", "I issued a cheque and it bounced", None)])
async def test_the_answer_is_told_not_to_assume_who_gave_the_cheque(monkeypatch, pinned, lang, query, rule):
    from app.ai.nodes import generation_node as gn
    seen = {}

    class _LLM:
        def invoke(self, messages):
            seen["system"] = messages[0]["content"]
            return type("R", (), {"content": "x"})()

    monkeypatch.setattr(gn, "get_llm", lambda **k: _LLM())
    chunk = {**PPC_489F, "source_file": "ppc.pdf", **({"concept_provision": True} if pinned else {})}
    await gn.generation_node({"query": query, "surface": "client", "language": lang, "case_type": "civil",
                              "province": "", "messages": [], "reranked_chunks": [chunk], "tool_results": []})
    marks = ("_CHEQUE_SIDE_EN", "_CHEQUE_SIDE_UR")
    texts = [getattr(gn, m) for m in marks]
    assert (rule in seen["system"]) if rule else not any(t in seen["system"] for t in texts)


async def test_an_overridden_turn_is_answered_from_that_provision_alone(corpus):  # noqa: F811
    pinned = (await rn.apply_concept_provisions({"surface": "client", "query": CHAT_Q}, []))[0]
    assert [c["chunk_id"] for c in _decide(**pinned)["reranked_chunks"]] == [PPC_489F["chunk_id"]]
    assert "reranked_chunks" not in _decide()


async def test_a_turn_that_would_be_answered_anyway_keeps_all_its_law(monkeypatch):
    from app.ai import decision_engine
    monkeypatch.setattr(decision_engine, "arbitrate", lambda **k: ("answer", "llm", 0.9))
    out = _decide(concept_provision=True)
    assert out["arbitration_source"] == "llm" and "reranked_chunks" not in out


UR_ANSWER = "آپ کے پارٹنر نے جو چیک دیا تھا وہ باؤنس ہو گیا۔ Section 489-F PPC 1860 [1]"
ROMAN_ANSWER = "Aap ke partner ne jo cheque diya tha woh bounce ho gaya. Section 489-F PPC 1860 [1]"


@pytest.mark.parametrize("lang,surface,reply_text,expected,mismatch", [
    ("roman_urdu", "client", ROMAN_ANSWER, ROMAN_ANSWER, False),
    ("roman_urdu", "client", UR_ANSWER, UR_ANSWER, True),                           # still Urdu script
    ("roman_urdu", "client", ROMAN_ANSWER.replace("489", "498"), UR_ANSWER, True),  # section changed
    ("roman_urdu", "client", ROMAN_ANSWER + " [1]", UR_ANSWER, True),               # source markers changed
    ("ur", "client", ROMAN_ANSWER, UR_ANSWER, False),                               # Urdu stays Urdu
    ("roman_urdu", "research", ROMAN_ANSWER, UR_ANSWER, False),                     # not the client surface
])
async def test_a_roman_urdu_turn_is_not_left_in_urdu_script(monkeypatch, lang, surface, reply_text, expected, mismatch):
    from app.ai.nodes import generation_node as gn

    class _LLM:
        def __init__(self):
            self.replies = [UR_ANSWER, reply_text]

        def invoke(self, _):
            return type("R", (), {"content": self.replies.pop(0)})()

    one = _LLM()
    monkeypatch.setattr(gn, "get_llm", lambda **k: one)
    out = await gn.generation_node({"query": CHAT_Q, "surface": surface, "language": lang, "case_type": "civil",
                                    "province": "", "messages": [], "tool_results": [],
                                    "reranked_chunks": [{**PPC_489F, "source_file": "ppc.pdf"}]})
    assert out["answer"].startswith(expected) and out["language_mismatch"] is mismatch


@pytest.mark.parametrize("grade,claims", [
    (0.17, []), (0.34, []), (0.9, []),
    (0.9, [{"text": "x", "support": "unsupported"}]),      # lowered after the answer was written
])
async def test_a_cached_answer_shows_the_confidence_it_was_first_shown_with(monkeypatch, grade, claims):
    from app.ai import cache
    from app.ai.answer_confidence import confidence_payload
    from app.ai.nodes import cache_node, finalizer_node as fn
    stored = {}

    async def _set(q, ct, pv, payload, **k):
        stored.update(json.loads(json.dumps(payload)))

    async def _get(*a, **k):
        return dict(stored)

    monkeypatch.setattr(cache, "set_result", _set)
    monkeypatch.setattr(cache, "get_result", _get)
    ask = {"query": CHAT_Q, "surface": "client", "language": "roman_urdu", "case_type": "criminal", "province": "",
           "messages": []}
    first = {**ask, "answer": "Section 489-F PPC 1860 lagu hota hai.", "is_grounded": True, "confidence": 0.85,
             "arbitration_output": "answer", "arbitration_confidence": grade, "claim_assessments": claims,
             "generation_evidence": [], "citations": []}
    first.update(await fn.finalizer_node(first))
    assert stored, "the first answer was not cached"
    again = {**ask, **await cache_node.cache_lookup_node(ask)}
    again.update(await fn.finalizer_node(again))
    shown, replayed = confidence_payload(first), confidence_payload(again)
    assert again["cache_hit"] and replayed["confidence_band"] == shown["confidence_band"]
    assert replayed["confidence"] == shown["confidence"]
