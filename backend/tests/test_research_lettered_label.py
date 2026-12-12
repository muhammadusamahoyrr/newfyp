"""Fix 4 (2026-12-12): the lettered-section relabel ("489" -> "489-F" from the
chunk's own heading) used to run only when answer_safeguards.on(state) -- so
lawyer research with RESEARCH_ANSWER_SAFEGUARDS off still showed "Section 489"
for the cheque offence. Verified here with the flag OFF and ON."""
import asyncio

import pytest

import app.ai.nodes.retrieval_node as rn

CHEQUE = {"chunk_id": "ppc-489f", "statute": "PPC 1860", "section_number": "489",
          "content": "489- F. Dishonestly issuing a cheque. Whoever dishonestly issues a cheque ..."}
MARK = {"chunk_id": "ppc-489", "statute": "PPC 1860", "section_number": "489",
        "content": "489. Tampering with property mark with intent to cause injury ..."}


@pytest.fixture
def no_corpus(monkeypatch):
    from app.ai import issue_lookup, exact_provision
    monkeypatch.setattr(issue_lookup, "fetch_governing", lambda *a, **k: [])
    monkeypatch.setattr(issue_lookup, "fetch_bail", lambda *a, **k: [])
    monkeypatch.setattr(exact_provision, "requested", lambda q: [])


def _run(surface, flag, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "research_answer_safeguards", flag)
    state = {"surface": surface, "query": "cheque bounced what can I do", "province": "punjab"}
    chunks, _ = asyncio.run(rn.apply_client_exact_provisions(state, [dict(CHEQUE), dict(MARK)]))
    return {c["chunk_id"]: c["section_number"] for c in chunks}


@pytest.mark.parametrize("flag", [False, True])
def test_research_gets_lettered_label_with_safeguards_off_and_on(no_corpus, monkeypatch, flag):
    labels = _run("research", flag, monkeypatch)
    assert labels["ppc-489f"].replace(" ", "").upper() == "489-F"
    assert labels["ppc-489"] == "489", "a real s.489 chunk keeps its number"


def test_client_unchanged(no_corpus, monkeypatch):
    assert _run("client", False, monkeypatch)["ppc-489f"].replace(" ", "").upper() == "489-F"


def test_intake_and_other_surfaces_untouched(no_corpus, monkeypatch):
    assert _run("intake", True, monkeypatch)["ppc-489f"] == "489"
    assert _run(None, True, monkeypatch)["ppc-489f"] == "489"
