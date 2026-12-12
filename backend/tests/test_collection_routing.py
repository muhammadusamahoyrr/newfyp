"""Hybrid collection routing (2026-12-12): the retrieval node used to search
only the triage case_type's collection; routing_mode="hybrid" was never read."""
import pytest
from langchain_core.documents import Document

from app.ai import collection_routing as cr


def st(query, case_type, clf="unknown", routing="single"):
    return {"query": query, "case_type": case_type, "classifier_case_type": clf, "routing_mode": routing}


@pytest.mark.parametrize("query,case_type,want", [
    ("I paid 50,000 rupees to an online seller on Facebook and he blocked me", "civil", ["civil", "criminal"]),
    ("Someone made a fake Facebook account in my name posting false things", "civil", ["civil", "criminal"]),
    ("I gave my friend 10 lakh to keep safely, now he refuses to return it", "civil", ["civil", "criminal"]),
    ("My father died and my brothers refuse to give me my share in his house", "family", ["family", "civil"]),
    ("My husband said talaq three times on the phone", "family", ["family"]),
    ("My landlord is not returning my security deposit", "civil", ["civil"]),
    ("Police arrested my son, how to get bail", "criminal", ["criminal"]),
])
def test_collections(query, case_type, want):
    assert cr.collections_for(st(query, case_type)) == want


def test_classifier_disagreement_adds_its_type():
    assert cr.collections_for(st("my tenant agreement dispute", "civil", clf="family")) == ["civil", "family"]


def test_hybrid_overlap_adds_second_category():
    out = cr.collections_for(st("divorce and the property dispute over our house", "family", routing="hybrid"))
    assert out[0] == "family" and len(out) == 2


def test_at_most_two_and_unknown_defaults_to_civil():
    out = cr.collections_for(st("he stole my car and my father died leaving land", "unknown", clf="family"))
    assert out[0] == "civil" and len(out) == 2


def test_disabled_flag(monkeypatch):
    monkeypatch.setattr(cr, "ENABLED", False)
    assert cr.collections_for(st("online scam fraud", "civil")) == ["civil"]


def test_story_includes_earlier_turns():
    from langchain_core.messages import HumanMessage
    s = st("so is this a police case?", "civil")
    s["query"] = "what can I do now"
    s["messages"] = [HumanMessage(content="he did fraud with me"), HumanMessage(content="what can I do now")]
    assert cr.collections_for(s) == ["civil", "criminal"]


class _R:
    def __init__(self, docs, boom=False):
        self.docs, self.boom = docs, boom

    def invoke(self, q):
        if self.boom:
            raise RuntimeError("down")
        return self.docs


def _d(cid, st="X"):
    return Document(page_content=f"text {cid}", metadata={"chunk_id": cid, "statute": st})


def test_multi_retriever_fuses_and_survives_a_failure():
    a = _R([_d("c1"), _d("c2")])
    b = _R([_d("p1"), _d("p2")])
    out = cr.MultiCollectionRetriever([a, b]).invoke("q")
    ids = [d.metadata["chunk_id"] for d in out]
    assert set(ids) == {"c1", "c2", "p1", "p2"} and ids[0] in ("c1", "p1")
    only = cr.MultiCollectionRetriever([a, _R([], boom=True)]).invoke("q")
    assert [d.metadata["chunk_id"] for d in only] == ["c1", "c2"]
