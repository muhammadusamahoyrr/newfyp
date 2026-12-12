"""Hub sections and the job-fraud cheating concept (2026-12-12 lay-story traces)."""
import pytest

from app.ai import hub_chunks
from app.ai.legal_terms import legal_concepts


def _c(statute, sec, **kw):
    return {"statute": statute, "section_number": sec, "content": "x", **kw}


def _ids(chunks):
    return [f"{c['statute'].split()[0]} {c['section_number'] or c.get('provision_label')}" for c in chunks]


ROWS = [_c("PPC 1860", "464"), _c("CrPC 1898", "164"), _c("PPC 1860", "420"), _c("PPC 1860", "415"),
        _c("CPC 1908", "", provision_kind="appendix", provision_label="Appendix A Form 1"),
        _c("Succession Act 1925", "142")] + [_c("PPC 1860", str(n)) for n in range(400, 406)]


def test_off_topic_hubs_leave_the_top_eight():
    out, demoted = hub_chunks.demote(ROWS, "An agent took 8 lakh promising a job abroad and disappeared")
    top8 = _ids(out[:8])
    assert "PPC 420" in top8 and "PPC 415" in top8
    for hub in ("PPC 464", "CrPC 164", "Succession 142"):
        assert hub not in top8
    assert len(out) == len(ROWS), "nothing dropped"
    assert len(demoted) == 4


def test_hub_keeps_rank_when_story_touches_its_topic():
    out, demoted = hub_chunks.demote(ROWS, "he made a forged registry of my plot")
    assert _ids(out)[0] == "PPC 464"
    out, _ = hub_chunks.demote(ROWS, "my father's will needs probate")
    assert "Succession 142" in _ids(out[:8])


def test_pinned_hub_is_never_moved():
    rows = [_c("PPC 1860", "464", exact_provision=True)] + ROWS[2:]
    out, demoted = hub_chunks.demote(rows, "what does section 464 say")
    assert _ids(out)[0] == "PPC 464" and not any("464" in d for d in demoted)


def test_non_hub_order_is_stable():
    rows = [_c("PPC 1860", str(n)) for n in (420, 406, 379)]
    assert hub_chunks.demote(rows, "anything")[0] == rows


def _cheating(text):
    return any(c["concept"] == "cheating" for c in legal_concepts(text))


@pytest.mark.parametrize("text", [
    "An agent took 8 lakh rupees from me in Lahore promising a job in Dubai, gave a fake visa and now does not pick up the phone.",
    "I paid 50,000 rupees to an online seller on Facebook for a phone and he blocked me without sending it.",
    "he scammed me", "the shopkeeper cheated me", "usne jaali registry di",
])
def test_cheating_detected(text):
    assert _cheating(text)


@pytest.mark.parametrize("text", [
    "He promised to marry me but did not.",                       # broken promise alone
    "Someone made a fake Facebook account in my name.",           # impersonation, not cheating
    "My friend took 10 lakh and refuses to return it.",           # breach of trust, no vanishing
    "My brother ran away from home.",                             # vanished, no money
    "He was not cheating, it was a misunderstanding.",            # negated
])
def test_cheating_not_added(text):
    assert not _cheating(text)


# ── accident and qabza concepts (pinned provisions) ──────────────────────────

def _concepts(text):
    return {c["concept"] for c in legal_concepts(text)}


@pytest.mark.parametrize("text,want", [
    ("A speeding car hit my brother on his motorcycle and broke his leg. The driver ran away.", "road_accident"),
    ("a truck ran over my father and he died", "road_accident_death"),
    ("gaari ne takkar maari, bhai zakhmi hai", "road_accident"),
    ("My neighbour has illegally occupied my plot in Gujranwala and built a wall on it.", "illegal_dispossession"),
    ("mere ghar par qabza kar liya", "illegal_dispossession"),
])
def test_new_concepts(text, want):
    assert want in _concepts(text)


@pytest.mark.parametrize("text", [
    "my car was stolen, the thief broke the window",          # theft, no impact on a person
    "my bike's price was not paid",                           # vehicle, no accident
    "he hit me in a fight",                                   # impact, no vehicle
    "the meeting room is occupied",                           # occupied, no property claim
    "no one has occupied my plot, I just want to sell it",    # negated
])
def test_new_concepts_not_added(text):
    assert not ({"road_accident", "road_accident_death", "illegal_dispossession"} & _concepts(text))


def test_concept_provision_map_has_the_new_sections():
    from app.ai.nodes.retrieval_node import _CONCEPT_PROVISIONS as M
    assert ("PPC 1860", "279") in M["road_accident"] and ("PPC 1860", "337-G") in M["road_accident"]
    assert ("PPC 1860", "320") in M["road_accident_death"]
    assert ("Illegal Dispossession Act 2005", "3") in M["illegal_dispossession"]
    assert all(isinstance(v, tuple) and all(len(p) == 2 for p in v) for v in M.values())
