"""eval_intake_trace.py — where does the right law get lost in intake?

For each synthetic case it records, stage by stage, whether a statute a
reviewer would expect (a SILVER label, not a legal claim used by the product)
is still there:

  dense     raw vector search (deterministic, run once)
  ensemble  build_retriever: BM25 + vector, province filter (deterministic)
  retrieval retrieval_node output (adds LLM expansion, RRF, topic/affinity rules)
  grader    retrieval_grader_node output
  gate      intake_evidence_gate_node admissible chunks
  cited     law_citations in the final intake answer

LLM stages are repeated --runs times. Nothing is written to any database; the
law library is only read. Stop the backend first (embedded Chroma store).

  python scripts/eval_intake_trace.py --runs 3 --out evals/intake_trace/results/run.jsonl
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, os.getcwd())

CASES_FILE = Path("evals/intake_trace/cases_v1.jsonl")
VARIANTS = {"baseline": (8, 0), "A": (16, 0), "B": (8, 3), "C": (16, 3)}
STAGES = ("dense", "ensemble", "retrieval", "grader", "gate", "cited")


def first_rank(chunks, pat: re.Pattern) -> int | None:
    for i, c in enumerate(chunks, 1):
        if pat.search(str(c.get("statute") or "")):
            return i
    return None


async def run(args):
    from scripts.serve import read_env_overlay
    os.environ.update(read_env_overlay(Path(args.env_overlay)))
    from app.db.chroma import connect_chroma, get_collection
    connect_chroma()
    from app.ai.graph import supervisor
    from app.ai.pipelines.retriever import build_retriever, _embeddings
    from app.ai.pipelines.retriever import CASE_TYPE_TO_COLLECTION
    from app.services import intake_service as svc
    from app.core.config import settings
    window, floor = VARIANTS[args.variant]
    settings.intake_grader_window, settings.intake_dense_floor = window, floor
    print(f"variant {args.variant}: grader window {window}, dense floor {floor}", flush=True)

    async def no_provenance(*a, **k):
        return None
    svc._record_intake_provenance = no_provenance   # no DB writes

    orig = supervisor.intake_graph
    trace: list[dict] = []

    class Tracer:
        async def ainvoke(self, state, **kw):
            final = None
            async for mode, ch in orig.astream(state, stream_mode=["updates", "values"]):
                if mode == "updates":
                    trace.append(ch)
                else:
                    final = ch
            return final
    supervisor.intake_graph = Tracer()

    emb = _embeddings()
    cases = [json.loads(l) for l in CASES_FILE.read_text(encoding="utf-8").splitlines() if l.strip()]
    if args.only:
        cases = [c for c in cases if c["id"] in args.only.split(",")]
    out = []
    for case in cases:
        pat = re.compile(case["target"], re.I)
        rq = f"{case['story']}\n{case['hint']}"
        col = get_collection(CASE_TYPE_TO_COLLECTION.get(case["case_type"], "civil_collection"))
        dense = col.query(query_embeddings=[emb.embed_query(rq)], n_results=20, include=["metadatas"])
        dense_chunks = dense["metadatas"][0]
        ens_docs = build_retriever(case["case_type"], case["province"]).invoke(rq)
        ens_chunks = [d.metadata for d in ens_docs]
        det = {"dense": first_rank(dense_chunks, pat), "ensemble": first_rank(ens_chunks, pat),
               "ensemble_n": len(ens_chunks)}
        for r in range(args.runs):
            trace.clear()
            query = (f"{case['story']}\n\nThe client's own answers in the intake form:\n- "
                     + case["hint"].replace(". ", "\n- "))
            t0 = time.perf_counter()
            a = await svc._run_intake_ai(query, case["case_type"], case["province"],
                                         f"trace-{case['id']}-{r}", "", language="en",
                                         retrieval_query=rq, user_text=case["story"])
            nodes = {}
            for upd in trace:
                nodes.update({k: v for k, v in upd.items()})
            ret = (nodes.get("retrieval_node") or {}).get("retrieved_chunks") or []
            grd = (nodes.get("retrieval_grader_node") or {}).get("reranked_chunks") or []
            gate = (nodes.get("intake_evidence_gate_node") or {}).get("reranked_chunks") or []
            cites = a.get("law_citations") or []
            rec = {"variant": args.variant, "case": case["id"], "run": r, "secs": round(time.perf_counter() - t0, 1), **det,
                   "retrieval": first_rank(ret, pat), "retrieval_n": len(ret),
                   "grader": first_rank(grd, pat), "grader_n": len(grd),
                   "gate": first_rank(gate, pat), "gate_n": len(gate),
                   "gate_status": (a.get("evidence_gate") or {}).get("status"),
                   "cited": any(pat.search(str(c.get("statute") or "")) for c in cites),
                   "citations": [f"{c.get('statute')} s.{c.get('section')}" for c in cites],
                   "grounding": a.get("grounding_status"),
                   "top_retrieved": [f"{c.get('statute')} s.{c.get('section_number')}" for c in ret[:5]],
                   "top_graded": [f"{c.get('statute')} s.{c.get('section_number')}" for c in grd[:5]]}
            out.append(rec)
            print(json.dumps(rec, ensure_ascii=False), flush=True)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in out), encoding="utf-8")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--runs", type=int, default=3)
    p.add_argument("--only", default="")
    p.add_argument("--variant", default="baseline", choices=sorted(VARIANTS))
    p.add_argument("--out", default="evals/intake_trace/results/run.jsonl")
    p.add_argument("--env-overlay", default=".env.analyzer-demo.local")
    asyncio.run(run(p.parse_args()))
