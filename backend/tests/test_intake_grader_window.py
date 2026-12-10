"""Intake-only grader window and vector floor (2026-12-10): defaults change nothing."""
import asyncio

from app.core.config import settings
from app.ai.nodes import retrieval_node as rn


def _c(i):
    return {"chunk_id": f"c{i}", "statute": f"S{i}", "content": "x", "retrieved_by": ["expanded"]}


def test_intake_defaults_window_8_floor_3():
    assert settings.intake_grader_window == 8
    assert settings.intake_dense_floor == 3   # variant B on for intake (2026-12-10)


def test_no_floor_when_policy_has_none():
    chunks = [_c(i) for i in range(12)]
    out = asyncio.run(rn._apply_dense_floor({"retrieval_policy": {"purpose": "chat"}}, chunks, "q"))
    assert out is chunks


def test_floor_moves_dense_hits_into_the_window_without_duplicates(monkeypatch):
    chunks = [_c(i) for i in range(12)]
    from langchain_core.documents import Document
    import app.ai.pipelines.retriever as r
    docs = [Document(page_content="x", metadata={"chunk_id": "c10", "statute": "S10"}),
            Document(page_content="x", metadata={"chunk_id": "c1", "statute": "S1"}),
            Document(page_content="x", metadata={"chunk_id": "new", "statute": "NEW"})]
    monkeypatch.setattr(r, "dense_candidates", lambda *a, **k: docs)
    monkeypatch.setattr(rn, "_docs_to_chunks", lambda ds, prov="": [dict(d.metadata, content="x") for d in ds])
    state = {"retrieval_policy": {"purpose": "intake", "dense_floor": 3, "max_to_grade": 8},
             "case_type": "criminal", "province": "punjab"}
    out = asyncio.run(rn._apply_dense_floor(state, chunks, "q"))
    ids = [c["chunk_id"] for c in out]
    assert len(ids) == len(set(ids))                       # no duplicate passage
    assert "c10" in ids[:8] and "new" in ids[:8]            # promoted into the graded window
    assert ids.count("c1") == 1 and ids.index("c1") < 8     # already inside: untouched
    assert len(out) == 13


def test_grader_window_reads_policy_only():
    import inspect
    from app.ai.nodes import retrieval_grader_node as g
    src = inspect.getsource(g)
    assert 'get("max_to_grade") or _MAX_TO_GRADE' in src
    assert g._MAX_TO_GRADE == 8
