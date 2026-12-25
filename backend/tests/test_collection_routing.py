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


# Roman Urdu "fir" means "phir" (then), not a police FIR (2026-12-16). It
# added the criminal collection to every such story, and on an inheritance
# story it took the second slot from civil (where the Succession Act is).
@pytest.mark.parametrize("query,case_type,want", [
    ("mere walid ka inteqal ho gaya, fir bhaiyon ne ghar mein mera hissa dene se inkar kar diya. father died",
     "family", ["family", "civil"]),
    ("meri shadi ko 3 saal hue, fir shohar ne talaq de di, haq mehr ka kya hoga", "family", ["family"]),
    ("maine makan kiraye par diya, fir kirayedar ne kiraya dena band kar diya", "civil", ["civil"]),
    ("company ne salary nahi di, fir maine resign kar diya", "civil", ["civil"]),
])
def test_roman_urdu_fir_is_not_a_police_fir(query, case_type, want):
    assert cr.collections_for(st(query, case_type)) == want


@pytest.mark.parametrize("query", [
    "Police ne FIR darj nahi ki",
    "mere bhai ke khilaf fir darj ho gayi hai",
    "usne meri fir katwa di",
    "I want to lodge an F.I.R against him",
    "how to register FIR for my lost phone",
])
def test_police_fir_still_adds_criminal(query):
    assert cr.collections_for(st(query, "civil")) == ["civil", "criminal"]


def _full(query, triage_type):
    """Classifier, then routing: the path a real turn takes. The classifier
    also scored "fir"/"chor" as criminal and re-added the collection."""
    from app.ai.nodes.classifier_node import classifier_node
    state = {"query": query, "messages": [], "case_type": "unknown", "province": "punjab"}
    out = classifier_node(state)
    state.update(classifier_case_type=out["classifier_case_type"], routing_mode=out["routing_mode"],
                 case_type=triage_type)
    return cr.collections_for(state)


@pytest.mark.parametrize("query,triage_type,want", [
    ("meri shadi ko 3 saal hue, fir shohar ne talaq de di, haq mehr ka kya hoga", "family", ["family"]),
    ("mere walid ka inteqal ho gaya, fir bhaiyon ne ghar mein mera hissa dene se inkar kar diya",
     "family", ["family", "civil"]),
    ("maine makan kiraye par diya, fir kirayedar ne kiraya dena band kar diya", "civil", ["civil"]),
    ("shohar ne mujhe chor diya, ab kharcha nahi deta", "family", ["family"]),
    ("biwi ghar chor kar chali gayi, bachon ki custody chahiye", "family", ["family"]),
    ("naukri chor di, salary nahi mili", "civil", ["civil"]),
])
def test_full_path_roman_urdu_false_friends(query, triage_type, want):
    assert _full(query, triage_type) == want


@pytest.mark.parametrize("query", [
    "chor ne mera phone chura liya",
    "ghar mein chori ho gayi",
    "choron ne dukaan loot li",
    "police ne fir nahi likhi",
    "thane mein fir drj karwai",
    "meri F.I.R. darj karo",
])
def test_full_path_real_theft_and_fir_stay_criminal(query):
    assert _full(query, "civil") == ["civil", "criminal"]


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
