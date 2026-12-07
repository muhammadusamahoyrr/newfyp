"""Legal Library search reads only judgments this database holds (2026-12-03).

Live: the local vector store held 15,119 chunks of 1,006 judgments ingested
against another database; the demo database held 50. Every top hit was a
judgment with no record here, each was dropped, and every search returned
"Nothing matched". Offline: Mongo and Chroma are fakes.
"""
from __future__ import annotations

import asyncio

from app.services import citator_service as cs

LOCAL = {"2026LHC9012": {"_id": "2026LHC9012", "title": "Qaiser Iqbal v ADSJ", "year": 2026}}
ORPHANS = [f"2025LHC{i}" for i in range(40)]          # vectors with no record here


class _Cursor:
    def __init__(self, rows):
        self.rows = rows

    async def to_list(self, length=None):
        return self.rows[:length]


class _Judgments:
    def find(self, query, projection=None):
        return _Cursor([{"_id": k} for k in LOCAL])

    async def find_one(self, query, projection=None):
        return LOCAL.get(query.get("_id"))


class _Chroma:
    def __init__(self):
        self.where = "unset"

    def query(self, query_embeddings, n_results, where=None, include=None):
        self.where = where
        ids = [m for m in ORPHANS + list(LOCAL)]
        if where:
            ids = [i for i in ids if i in where["judgment_id"]["$in"]]
        ids = ids[:n_results]
        return {"metadatas": [[{"judgment_id": i, "authority": "binding_provincial", "province": "punjab"} for i in ids]],
                "documents": [[f"text of {i}" for i in ids]],
                "distances": [[0.1 if i in ORPHANS else 0.3 for i in ids]]}


class _Emb:
    def embed_query(self, q):
        return [0.0]


def _wire(monkeypatch):
    chroma = _Chroma()
    monkeypatch.setattr(cs, "_judgments_col", lambda: _Judgments())
    monkeypatch.setattr(cs, "get_collection", lambda name: chroma)
    monkeypatch.setattr("app.ai.pipelines.retriever._embeddings", lambda: _Emb())
    return chroma


def test_vectors_of_judgments_held_elsewhere_do_not_hide_the_ones_held_here(monkeypatch):
    chroma = _wire(monkeypatch)
    out = asyncio.run(cs.search("quashment of FIR", n=8))
    assert [r["id"] for r in out] == ["2026LHC9012"]
    assert chroma.where == {"judgment_id": {"$in": ["2026LHC9012"]}}


def test_an_empty_library_does_not_query_the_vector_store(monkeypatch):
    chroma = _wire(monkeypatch)
    monkeypatch.setattr(cs, "_judgments_col", lambda: type("E", (), {
        "find": lambda self, q, p=None: _Cursor([])})())
    assert asyncio.run(cs.search("bail", n=8)) == []
    assert chroma.where == "unset"
