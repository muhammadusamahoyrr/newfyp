"""
cache.py — Two-stage semantic query cache.

Stage 1 — Coarse pre-filter: namespace + query hash bucket.
Stage 2 — Validation: version check + TTL check on survivors only.

Cache key: sha256(normalized_query.lower() + "|" + case_type + ":" + province)
  Semantic identity only — version tags are post-lookup validation, not key components.

Every entry carries version tags:
  embedding_model_version   — bump when embedding model changes
  chunking_strategy_version — bump when document chunking changes
  decision_policy_version   — bump when routing/abstention logic changes
  collection_versions       — per-collection ingestion hash (set on ingest)

Version mismatch = cache miss.  TTL is safety net only.

Follow-up (format/deepen/affirm) and clarification turns skip cache by rule.
Hybrid routing skips chunk cache (cross-collection results are session-specific).

Backend: Redis when REDIS_URL is set (shared across workers, survives restart),
otherwise an in-process dict fallback. Collection versions live in a Redis hash
so `invalidate_collection` on one worker is seen by all. All get/set functions
are async because they may await the shared Redis client.
"""
from __future__ import annotations

import hashlib
import json
import logging
import time
from typing import Any, Optional

from app.core.config import settings
from app.core.redis_client import get_redis

logger = logging.getLogger(__name__)

# ── Version constants (bump on model/strategy change) ─────────────────────────
EMBEDDING_MODEL_VERSION   = "intfloat/multilingual-e5-base/v1"
# v2 (2026-09-01): 215 CrPC/Police chunks tagged text_kind + attribution_status +
# retrieval_scope; reference-only material is now excluded from statute retrieval.
# Cached answers from v1 were produced over a different candidate set, and the
# full-result cache records collection_names=None so collection-version
# invalidation cannot reach them — this bump is what actually retires them.
CHUNKING_STRATEGY_VERSION = "v2"

# Bump whenever a change would make the system answer a question DIFFERENTLY:
# the answerability rules, the harm ratio, the confidence signals, or the
# thresholds. Cached answers outlive the logic that produced them otherwise.
#
# This was learned the hard way. When the inverted lexical signal and the
# answerability gate landed, a stored answer to "the current stamp duty rate in
# Gilgit-Baltistan" kept being served at 0.85 confidence, because a cache hit
# routes straight to the finalizer and never reaches the Decision Engine. The
# fix at the time was a manual purge, which is exactly the kind of step that is
# forgotten on the deployment where it matters.
#
# v2: expected-loss arbitration over a harm matrix, rarity-weighted lexical
#     signal, real embedding similarity, query-side answerability gate.
# v3 (2026-09-01): named-statute affinity. When a query names exactly one
# statute, that statute's chunks are ordered ahead of the rest before the
# eight-chunk grading cut, so cached answers from v2 were produced over a
# different evidence set for the same question. Chunking is untouched — no
# corpus or metadata changed — so CHUNKING_STRATEGY_VERSION deliberately stays.
# v4 (2026-09-02): unknown jurisdiction no longer narrows retrieval to federal.
# The SAME cache key — query + case_type + province — now has different
# retrieval semantics when province is unspecified: a v3 entry was produced from
# federal-only evidence, a v4 entry from all jurisdictions. Serving the old
# answer under the new policy would hand back federal-only law for a question
# the system would now answer from provincial statute. Chunking is untouched, so
# CHUNKING_STRATEGY_VERSION deliberately stays.
# v5 (2026-09-02): conversation history is personalisation. `generation_node`
# injects the recent exchange into every prompt, while the cache key holds only
# query + case type + province — so an answer shaped by one conversation was
# stored as THE answer to that question and served into other users'
# conversations. Every v4 entry was written under that policy and some were
# produced from a history the key cannot see, so they are not merely stale:
# they may carry another conversation's context. Rejected wholesale.
# v6 (2026-09-02): cache identity and eligibility both widened. A first-turn
# "read my FIR" was cacheable — no history, no clarification, no case id — so
# one user's document-derived answer was stored under those words and served to
# the next person who typed them. Web-search and Urdu turns crossed over the
# same way. v5 entries were written before any of those rules existed and
# cannot be told apart from safe ones, so they are rejected wholesale rather
# than aged out. The key gained a language component, which changes every hash
# anyway; the version bump is what makes the invalidation deliberate rather
# than incidental.
# v8 (2026-12-02): a client's bounced-cheque turn is answered from PPC 489-F
# (retrieval_node.apply_concept_provisions) where it used to be refused or
# answered from unrelated sections. Entries also carry `reported_confidence`
# (finalizer_node); one without it would replay the model's self-report.
# v9 (2026-12-03): a lawyer-research bail question carries the text of 497 /
# 498 CrPC (issue_lookup.fetch_bail); a v8 entry was answered without it. Same
# day: research Urdu / Roman-Urdu questions search with the deterministic
# English query (retrieval_query.for_state), and "عمد"/"amd" add qatl-i-amd.
# The legacy IRAC prompt's format example no longer names PPC 302.
# v10 (2026-12-03): research punishment answers quote a cited provision's
# omitted lettered clause (ai/punishment_clauses.py -- PPC 302(c), 25 years);
# the IRAC prompts ask for every (a)/(b)/(c) alternative. A v9 PPC 302 answer
# stated only death / imprisonment for life, and stated PPC 304's proof (its
# heading: "liable to qisas") as needed for every punishment -- such a sentence
# is now replaced by 304's own heading (punishment_clauses.scope_qisas_proof).
# v11 (same day): the v10 demo cache already held that 304 sentence.
# v12 (same day): "Conviction-PPC 847-19" in an LHC case title is no longer
# read as PPC s.847 (answer_citations._FAMILY_FIRST); v11 withheld it.
# v13 (same day): the omitted clause is quoted at the end of the Conclusion too.
# v14 (same day): an Urdu qatl/qisas period the cited section states is kept
# (period_support._URDU_SUBJECTS); v13 removed a correct "25 سال".
# v15 (2026-12-11): fraud / deception words pin PPC 420 (client + research),
# reading the last few user turns; a v14 answer said "not a police case".
# v16 (same day): CPC Order rules retrieved from the base index carry their
# real identity (ai/cpc_identity.py); v15 answers said "CPC Section 3 --
# agreement to be filed as suit" (Order XXXVI Rule 3).
# v17 (same day): "Police Law.pdf" (Police Order 2002 filed as "Police Act
# 1861") is excluded from retrieval; v16 answers cited "Police Act 1861 s.135".
# v18 (2026-12-12): hybrid collection routing — retrieval may search a second
# collection (crime cue → criminal, inheritance → civil, classifier overlap).
# v19 (same day): constrained, fail-safe query rewrite (no Indian law, no invented
# section numbers, one retry on empty, low reasoning effort).
# v20 (same day): research lettered labels always on; governing-law rider +
# non-Muslim personal law kept out of evidence unless the user names the community.
# v21 (same day): off-topic hub sections demoted below the generation window;
# cheating concept on fake instruments and took-money-and-vanished stories.
# v22 (same day): road-accident and illegal-dispossession concept provisions;
# exact_provision fetch statute-scoped first (low section numbers were cut off).
# v23 (same day): Punjab labour law ingested (Labour Code 2026, Payment of Wages
# Act 1936, Standing Orders 1968); unpaid-wages concept (Punjab only); status rider.
# v24 (same day): labour-law status notice appended in finalizer; labour texts
# demoted for stories that are not about work.
# v25 (same day): Sindh, KP and Balochistan labour laws ingested; KP wage pins;
# Punjab status notice never added for other provinces.
# v26 (same day): Sindh + Balochistan Payment of Wages Acts ingested and pinned.
# v27 (same day): federal (Islamabad) Payment of Wages 1936 + Standing Orders
# 1968 ingested, dropped for named provinces (ai/territorial_scope.py).
# v28 (2026-12-16): Roman Urdu "fir" (= then) and "chor diya" (= left) no
# longer read as a police FIR / theft, in collection routing AND the keyword
# classifier; Roman Urdu inheritance words (inteqal, wafat, jaidad) add civil.
DECISION_POLICY_VERSION = "v28"

# TTL values (safety net — version mismatch invalidates before TTL in most cases)
_RESULT_TTL = settings.cache_result_ttl   # default 10 min
_CHUNK_TTL  = settings.cache_chunk_ttl    # default 5 min

# Redis key namespaces
_RESULT_PREFIX = "aicache:result:"
_CHUNK_PREFIX  = "aicache:chunk:"
_COLVER_KEY    = "aicache:colver"

# In-process fallback stores (used only when Redis is disabled).
_result_store: dict[str, dict] = {}
_chunk_store:  dict[str, dict] = {}
_collection_ingestion_versions: dict[str, str] = {}   # col_name → sha256 hash


# ── Key construction ──────────────────────────────────────────────────────────

def _make_key(query: str, case_type: str, province: str,
              language: str = "en", variant: str = "legacy") -> str:
    """The identity of a cached answer.

    `language` is part of it because `generation_node` selects different output
    instructions for English, Urdu script and Roman Urdu. The same normalised
    query must never receive whichever script happened to populate the cache
    first; see cache_node.effective_language.
    """
    # `variant` (2026-10-13): the response mode + policy version
    # (ai/response_policy.cache_variant). A brief and a detailed answer to the
    # same question are different artefacts; neither may be served for the
    # other. Adding it changed every key, so all earlier entries -- written
    # without a variant -- are never read again (safe invalidation by key).
    raw = f"{query.strip().lower()}|{case_type}:{province}|{language}|{variant}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


# ── Collection versions (shared via Redis when enabled) ───────────────────────

async def _current_col_versions() -> dict[str, str]:
    r = get_redis()
    if r is None:
        return _collection_ingestion_versions
    try:
        return await r.hgetall(_COLVER_KEY) or {}
    except Exception:
        logger.exception("cache: reading collection versions failed")
        return {}


def _col_versions(collection_names: Optional[list[str]], current: dict[str, str]) -> dict[str, str]:
    return {
        col: current.get(col, "unversioned")
        for col in (collection_names or [])
    }


# ── Version + TTL validation ──────────────────────────────────────────────────

def _valid(entry: dict, ttl: int, current_col_versions: dict[str, str]) -> bool:
    if time.time() - entry.get("cached_at", 0) > ttl:
        return False
    if entry.get("embedding_model_version")   != EMBEDDING_MODEL_VERSION:
        return False
    if entry.get("chunking_strategy_version") != CHUNKING_STRATEGY_VERSION:
        return False
    # Absent on entries written before policy versioning existed, so `!=`
    # correctly rejects them rather than letting them through untagged.
    if entry.get("decision_policy_version") != DECISION_POLICY_VERSION:
        return False
    for col, ver in entry.get("collection_versions", {}).items():
        if current_col_versions.get(col) != ver:
            return False
    return True


def _build_entry(payload: dict, collection_names: Optional[list[str]], current: dict[str, str]) -> dict:
    return {
        "payload":                   payload,
        "embedding_model_version":   EMBEDDING_MODEL_VERSION,
        "chunking_strategy_version": CHUNKING_STRATEGY_VERSION,
        "decision_policy_version":   DECISION_POLICY_VERSION,
        "collection_versions":       _col_versions(collection_names, current),
        "cached_at":                 time.time(),
    }


# ── Redis-or-memory primitives ────────────────────────────────────────────────

async def _load(prefix: str, mem: dict[str, dict], key: str) -> Optional[dict]:
    r = get_redis()
    if r is None:
        return mem.get(key)
    try:
        raw = await r.get(prefix + key)
        return json.loads(raw) if raw else None
    except Exception:
        logger.exception("cache: redis get failed")
        return None


async def _store(prefix: str, mem: dict[str, dict], key: str, entry: dict, ttl: int) -> None:
    r = get_redis()
    if r is None:
        mem[key] = entry
        return
    try:
        await r.set(prefix + key, json.dumps(entry), ex=ttl)
    except (TypeError, ValueError):
        logger.warning("cache: payload not JSON-serialisable — skipping store")
    except Exception:
        logger.exception("cache: redis set failed")


async def _drop(prefix: str, mem: dict[str, dict], key: str) -> None:
    r = get_redis()
    if r is None:
        mem.pop(key, None)
        return
    try:
        await r.delete(prefix + key)
    except Exception:
        logger.exception("cache: redis delete failed")


# ── Result cache (full pipeline output) ──────────────────────────────────────

async def get_result(
    normalized_query: str,
    case_type:        str,
    province:         str,
    followup_intent:  Optional[str] = None,
    language:         str = "en",
    variant:          str = "legacy",
) -> Optional[dict]:
    """
    Return cached full-pipeline result or None on miss / invalid / skip.
    Skips for follow-up and clarification turns by rule.

    Eligibility beyond that — history, private documents, web search — is
    decided by cache_node.cache_block_reason, which BOTH this caller and the
    finalizer's write-back consult. Do not add a second rule here.
    """
    if followup_intent in ("format", "deepen", "affirm"):
        return None

    key   = _make_key(normalized_query, case_type, province, language, variant)
    entry = await _load(_RESULT_PREFIX, _result_store, key)

    if not entry:
        return None
    if not _valid(entry, _RESULT_TTL, await _current_col_versions()):
        await _drop(_RESULT_PREFIX, _result_store, key)
        return None

    logger.info("cache: result HIT  key=%.16s", key)
    return entry["payload"]


async def set_result(
    normalized_query:  str,
    case_type:         str,
    province:          str,
    payload:           dict,
    collection_names:  Optional[list[str]] = None,
    language:          str = "en",
    variant:           str = "legacy",
) -> None:
    key = _make_key(normalized_query, case_type, province, language, variant)
    entry = _build_entry(payload, collection_names, await _current_col_versions())
    await _store(_RESULT_PREFIX, _result_store, key, entry, _RESULT_TTL)


# ── Chunk cache (retrieval layer only) ────────────────────────────────────────

async def get_chunks(
    expanded_query: str,
    case_type:      str,
    province:       str,
    routing_mode:   str,
) -> Optional[dict]:
    """
    Return cached retrieval chunks or None.
    Skips for hybrid routing (cross-collection, session-specific).
    """
    if routing_mode == "hybrid":
        return None

    key   = _make_key(expanded_query, case_type, province)
    entry = await _load(_CHUNK_PREFIX, _chunk_store, key)

    if not entry:
        return None
    if not _valid(entry, _CHUNK_TTL, await _current_col_versions()):
        await _drop(_CHUNK_PREFIX, _chunk_store, key)
        return None

    logger.info("cache: chunk HIT  key=%.16s", key)
    return entry["payload"]


async def set_chunks(
    expanded_query:   str,
    case_type:        str,
    province:         str,
    routing_mode:     str,
    payload:          dict,
    collection_names: Optional[list[str]] = None,
) -> None:
    if routing_mode == "hybrid":
        return
    key = _make_key(expanded_query, case_type, province)
    entry = _build_entry(payload, collection_names, await _current_col_versions())
    await _store(_CHUNK_PREFIX, _chunk_store, key, entry, _CHUNK_TTL)


# ── Ingestion invalidation ────────────────────────────────────────────────────

async def invalidate_collection(collection_name: str, ingestion_hash: str) -> None:
    """
    Call after new statutes are ingested.  Updates the collection version so
    all cache entries referencing this collection fail version validation.
    Stored in Redis (when enabled) so the invalidation is seen by every worker.
    """
    r = get_redis()
    if r is None:
        _collection_ingestion_versions[collection_name] = ingestion_hash
    else:
        try:
            await r.hset(_COLVER_KEY, collection_name, ingestion_hash)
        except Exception:
            logger.exception("cache: collection invalidation failed")
    logger.info(
        "cache: collection '%s' invalidated  hash=%.16s",
        collection_name, ingestion_hash,
    )


async def stats() -> dict:
    r = get_redis()
    if r is None:
        return {
            "backend":             "memory",
            "result_entries":      len(_result_store),
            "chunk_entries":       len(_chunk_store),
            "collection_versions": dict(_collection_ingestion_versions),
        }
    try:
        return {
            "backend":             "redis",
            "collection_versions": await r.hgetall(_COLVER_KEY) or {},
        }
    except Exception:
        return {"backend": "redis", "collection_versions": {}}
