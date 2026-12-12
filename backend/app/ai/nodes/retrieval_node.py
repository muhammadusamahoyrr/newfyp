import asyncio
import logging
import re

from langchain_core.documents import Document

from app.ai.contextual_index import strip_context
from app.ai.source_text_clean import clean_statute_text  # footnote markers (2026-11-22)
from app.ai.graph.state import AgentState
from app.ai.llm import get_fast_llm
from app.ai.provider_health import PURPOSE_QUERY_EXPANSION
from app.ai.pipelines.retriever import build_retriever
from app.ai.pipelines.reranker import RRF
from app.ai.pipelines.statute_affinity import apply_affinity

logger = logging.getLogger(__name__)

_REWRITE_PROMPT = """\
Rewrite the following user query into a concise legal search query using formal PAKISTANI legal terminology.
Rules:
- Pakistani law only (Pakistan Penal Code, Code of Criminal Procedure 1898, Code of Civil Procedure 1908, Muslim Family Laws Ordinance, PECA 2016, Specific Relief Act, Succession Act, etc.). Never Indian law: no IPC, no IT Act, no Indian Acts.
- Name the legal issue or offence in words (e.g. cheating, criminal breach of trust, extortion, criminal intimidation, illegal dispossession, recovery of money, inheritance share). Do NOT add section numbers unless the user wrote them.
- Do not add facts the user did not state.
Output ONLY the rewritten query (under 25 words) — no explanation, no quotes, no formatting."""
# Second attempt after an empty or rejected rewrite (2026-12-12 deep trace: 4 of 8
# rewrites came back EMPTY; others cited IPC 506, IT Act 66A, Motor Vehicles Act).
_REWRITE_RETRY = """
Your previous answer was empty or used non-Pakistani law. Reply with a short list of Pakistani legal terms for this situation."""
# Client chat (2026-10-21): the corpus is English, and an Urdu question came
# back from the rewrite still in Urdu. The rewrite is APPENDED to the query
# (see _expand_query), so nothing the user wrote is lost.
_REWRITE_ENGLISH = """
Always write the search query in English, even when the user wrote in Urdu or Roman Urdu.
Keep every statute name, section number and place the user gave. Do not add facts the user did not state."""
_MAX_REWRITE_WORDS = 40

# Statute alias map — normalise common Indian/English aliases to Pakistani statutes.
# Users often confuse IPC (India) with PPC (Pakistan), etc.
_ALIASES = [
    (r'\bIPC\b',                         'PPC'),
    (r'\bIndian Penal Code\b',           'Pakistan Penal Code'),
    (r'\bCPC\s+India\b',                 'CPC Pakistan'),
    (r'\bCode of Civil Procedure India\b','Code of Civil Procedure 1908 Pakistan'),
    (r'\bSection\s+302\s+IPC\b',         'PPC Section 302'),
    (r'\bSection\s+420\s+IPC\b',         'PPC Section 420'),
    (r'\bDomestic Violence Act\b',        'Protection Against Harassment of Women at Workplace Act 2010'),
    (r'\bCyber Crime\b',                  'PECA 2016'),
    (r'\bPECA\b',                         'Prevention of Electronic Crimes Act 2016'),
    (r'\bMFLO\b',                         'Muslim Family Laws Ordinance 1961'),
    (r'\bQSO\b',                          'Qanun-e-Shahadat Order 1984'),
    (r'\bCrPC\b',                         'Code of Criminal Procedure 1898'),
]

# Matches inline statute citations in chunk text, e.g. "PPC 302", "CrPC 154", "MFLO 7"
_STATUTE_RE = re.compile(r'\b(PPC|CrPC|MFLO)\s+\d+', re.IGNORECASE)

_MAX_HOPS      = 2
_WEB_MAX_RESULTS = 5

# Case-law (LHC judgment) retrieval — semantic-only over the judgment corpus.
# Conservative threshold: better to surface no precedent than an irrelevant one.
_CASE_LAW_MIN_SCORE = 0.78
_CASE_LAW_MAX       = 3


def _normalise_aliases(query: str) -> str:
    for pattern, replacement in _ALIASES:
        query = re.sub(pattern, replacement, query, flags=re.IGNORECASE)
    return query


_LEGAL_KEYWORDS = re.compile(
    r'\b(PPC|CrPC|MFLO|QSO|PECA|CPC|FIR|Section|Act|Ordinance|Article|'
    r'criminal|civil|family|murder|theft|fraud|assault|divorce|custody|'
    r'property|contract|bail|arrest|court|lawyer|petition|writ|'
    # Lay-issue legal terms the constrained prompt asks for (2026-12-12).
    r'cheating|extortion|intimidation|harassment|defamation|dispossession|possession|'
    r'inheritance|succession|heirs?|dower|maintenance|talaq|khula|guardianship|'
    r'cheque|dishonou?r\w*|trust|misappropriation|wages|negligence|injury|offence|'
    r'suit|recovery|tenancy|eviction|complaint)\b',
    re.IGNORECASE
)

# Foreign law the rewrite model kept inventing (deep trace 2026-12-12). A rewrite
# naming any of these is rejected: BM25 would match it against the wrong text.
_FOREIGN_LAW = re.compile(
    r'\b(IPC|Indian|India|Bharatiya|BNS|BNSS|IT\s+Act|Information\s+Technology\s+Act|'
    r'Motor\s+Vehicles\s+Act|Dowry\s+Prohibition\s+Act|Encroachment\s+Act|Hindu|'
    r'Section\s+66A|Domestic\s+Violence\s+Act)\b',
    re.IGNORECASE,
)
_NUMBER = re.compile(r'\b\d+[A-Za-z]?(?:-[A-Za-z])?\b')


def _strip_invented_numbers(rewritten: str, query: str) -> str:
    """Drop section/statute numbers the user never wrote. The rewrite model
    guessed numbers (CrPC 437, "138") that pulled unrelated sections; the words
    around them ("bail", "dishonoured cheque") carry the search signal."""
    given = {m.lower() for m in _NUMBER.findall(query)}
    out = _NUMBER.sub(lambda m: m.group(0) if m.group(0).lower() in given else "", rewritten)
    out = re.sub(r'\b(?:Section|Sections|Sec\.?|s\.)\s*(?=[,;]|\s|$)', ' ', out, flags=re.IGNORECASE)
    return re.sub(r'\s{2,}', ' ', out).strip(' ,;')


def _accept_rewrite(rewritten: str, query: str) -> str | None:
    """The cleaned rewrite, or None when it must not be used."""
    rewritten = (rewritten or "").strip().strip('"\'')
    if not rewritten or _FOREIGN_LAW.search(rewritten):
        return None
    # A runaway reply is not a search query.
    if len(rewritten.split()) > _MAX_REWRITE_WORDS:
        return None
    rewritten = _strip_invented_numbers(rewritten, query)
    # Only use a rewrite that contains legal terminology (guards against hallucinated output)
    return rewritten if rewritten and _LEGAL_KEYWORDS.search(rewritten) else None


async def _expand_query(query: str, english: bool = False) -> str:
    """Normalise statute aliases, then rewrite to legal terminology for better BM25 recall.
    `english` (client chat) asks for the rewrite in English.

    Fail-safe (2026-12-12): low reasoning effort (gpt-oss returned EMPTY text when its
    hidden reasoning ate the budget), one retry on an empty/rejected rewrite, foreign
    law rejected, invented numbers stripped. Any failure -> the user's query alone;
    the rewrite is only ever APPENDED, so it can add recall but never remove words."""
    query = _normalise_aliases(query)
    try:
        from app.ai.nodes.retrieval_grader_node import _low_reasoning
        # Fast tier: this is a keyword rewrite for BM25 recall, not legal reasoning.
        llm    = _low_reasoning(get_fast_llm(purpose=PURPOSE_QUERY_EXPANSION))
        system = _REWRITE_PROMPT + (_REWRITE_ENGLISH if english else "")
        for attempt in range(2):
            result = await asyncio.to_thread(llm.invoke, [
                {"role": "system", "content": system + (_REWRITE_RETRY if attempt else "")},
                {"role": "user",   "content": query},
            ])
            raw = getattr(result, "content", "") or ""
            accepted = _accept_rewrite(raw, query)
            if accepted:
                return f"{query} {accepted}"
            logger.info("retrieval: rewrite attempt %d rejected (%s)", attempt + 1,
                        "empty" if not raw.strip() else "foreign/unguarded")
        return query
    except Exception:
        return query


def _extract_statute_refs(docs: list[Document]) -> str:
    """
    Extract PPC/CrPC/MFLO references from chunk content and metadata.
    Returns a space-joined string of unique citations (capped at 8)
    to use as the hop-2 retrieval query.
    """
    refs: set[str] = set()

    for doc in docs:
        # Inline citations in raw text: "PPC 302", "CrPC 154", "MFLO 7"
        for m in _STATUTE_RE.finditer(doc.page_content):
            refs.add(m.group(0).strip().upper())

        # Structured metadata already has statute + section_number split out
        statute = doc.metadata.get("statute", "").strip()
        section = doc.metadata.get("section_number", "").strip()
        if statute and section:
            refs.add(f"{statute} Section {section}")

    # Cap to avoid an overly diffuse hop-2 query
    return " ".join(sorted(refs)[:8])


def _graph_hop2(docs_hop1: list[Document], case_type: str) -> list[Document]:
    """
    Follow the statute cross-reference graph from the hop-1 sections.

    Returns Documents for the referenced provisions, fetched by chunk id so the
    resolution is exact. Empty when the graph is unavailable or those sections
    have no outgoing edges, which is the caller's signal to fall back to the
    text re-query.
    """
    try:
        from app.ai.pipelines.law_graph import expand
        from app.ai.pipelines.retriever import CASE_TYPE_TO_COLLECTION
        from app.db.chroma import get_chroma

        refs = []
        for d in docs_hop1:
            statute = (d.metadata or {}).get("statute", "")
            section = (d.metadata or {}).get("section_number", "")
            if statute and section:
                refs.append((statute, section))
        if not refs:
            return []

        chunk_ids = expand(refs)
        if not chunk_ids:
            return []

        # chunk_id is the Chroma document id, so this is a direct lookup.
        collection = CASE_TYPE_TO_COLLECTION.get(case_type, "civil_collection")
        got = get_chroma().get_collection(collection).get(
            ids=chunk_ids, include=["documents", "metadatas"])

        out = [
            Document(page_content=text or "", metadata=meta or {})
            for text, meta in zip(got.get("documents") or [],
                                  got.get("metadatas") or [])
        ]
        if out:
            logger.info("retrieval: graph hop-2 resolved %d referenced section(s)",
                        len(out))
        return out
    except Exception:
        logger.exception("retrieval: graph hop-2 failed — falling back to text re-query")
        return []


async def _web_search(query: str, case_type: str) -> list[dict]:
    """DuckDuckGo search — no API key. Returns chunks in the same format as local retrieval."""
    try:
        from duckduckgo_search import DDGS
        search_q = f"Pakistan law {case_type} {query}"
        results  = await asyncio.to_thread(
            lambda: list(DDGS().text(search_q, max_results=_WEB_MAX_RESULTS))
        )
        return [
            {
                "content":        f"{r.get('title', '')}\n{r.get('body', '')}",
                "statute":        r.get("href", ""),
                "section_number": "",
                "source_file":    r.get("href", "web"),
                "chunk_id":       f"web_{i}",
                "province":       "federal",
                "law_type":       "web",
            }
            for i, r in enumerate(results)
            if r.get("body")
        ]
    except Exception:
        return []


def _reference(hit: dict, jid: str) -> str:
    """Format one case-law hit as a lookup-able reference.

    Search hits already carry the judgment's stored fields (title, case_no,
    court, year), so the formatter can work directly on them.
    """
    from app.services.citator_service import format_reference
    return format_reference({**hit, "_id": jid})


async def _retrieve_case_law(query: str, province: str | None = None) -> list[dict]:
    """Semantic search over the judgment corpus. Returns chunk dicts marked
    law_type='judgment'. Degrades to [] when the corpus is empty, embeddings are
    unavailable, or nothing clears the relevance threshold.

    `province` enables precedent-aware ranking: Supreme Court authority and the
    querying province's own High Court outrank another province's High Court,
    which is persuasive only. Nothing is excluded on that basis.
    """
    try:
        from app.services import citator_service as cs
        hits = await cs.search(query, n=_CASE_LAW_MAX * 2, province=province)
    except Exception:
        return []

    chunks: list[dict] = []
    for h in hits:
        if h.get("score", 0.0) < _CASE_LAW_MIN_SCORE:
            continue
        jid = h.get("id", "")
        chunks.append({
            "content":      h.get("snippet") or h.get("tag_line") or "",
            "law_type":     "judgment",
            "judgment_id":  jid,
            # A reference a lawyer can look up, not the internal id with a
            # court prefix. `f"LHC {jid}"` produced "LHC 2026LHC3442", which
            # cannot be verified or cited — and sits in the slot a lawyer would
            # copy into a filing.
            "citation":     _reference(h, jid),
            "title":        h.get("title") or h.get("case_no") or jid,
            "pdf_url":      h.get("pdf_url", ""),
            "score":        h.get("score", 0.0),
            # Whether this judgment binds the user's province or is merely
            # persuasive — recorded so the answer, and the audit trail, can
            # reflect the difference.
            "authority":      h.get("authority", ""),
            "court_province": h.get("court_province", ""),
        })
        if len(chunks) >= _CASE_LAW_MAX:
            break
    return chunks


def _is_superseded_for(meta: dict, province: str) -> bool:
    """
    Has this statute been superseded in the querying province?

    Supersession is jurisdiction-scoped: the Police Act 1861 no longer governs
    Punjab (Police Order 2002 replaced it) but remains in force elsewhere, so it
    is stored as federal and must be dropped per-province rather than globally.
    Presenting repealed law as current is worse than returning nothing — the
    user acts on a rule that does not govern them.
    """
    marker = str(meta.get("superseded_in") or "").strip().lower()
    if not marker or not province:
        return False
    return province.strip().lower() in {p.strip() for p in marker.split(",")}


def _apply_topic_rules(chunks: list[dict], query: str) -> list[dict]:
    """Reorder chunks so the statute whose SCOPE matches the query ranks first.

    Applied here, before grading, because the grader only looks at the first
    handful of chunks — a correct provision sitting sixth may never be scored at
    all. Reordering is stable, so chunks the rules do not touch keep their
    retrieval order.

    Nothing is dropped: a demoted statute can still be retrieved and cited. This
    breaks near-ties between laws of comparable relevance, it does not filter.
    """
    try:
        from app.ai.pipelines.topic_rules import active_rules, statute_weight
        fired = active_rules(query)
        if not fired:
            return chunks
        # Rank descending by weight; enumerate keeps ties in original order.
        ordered = sorted(
            enumerate(chunks),
            key=lambda pair: (-statute_weight(query, pair[1].get("statute", "")),
                              pair[0]),
        )
        result = [c for _, c in ordered]
        if result and result[0] is not chunks[0]:
            logger.info(
                "retrieval: topic rules %s reordered results — now leading with %r",
                fired, result[0].get("statute", ""),
            )
        return result
    except Exception:
        logger.exception("retrieval: topic rule reordering failed — keeping original order")
        return chunks


# LEGAL-UQA ships each constitutional article together with GPT-4-generated
# question/answer pairs about it, and the ingestion indexed BOTH, tagging every
# one `statute: "Constitution of Pakistan 1973"`. The generated pairs outnumber
# the article text two to one and dominate retrieval — measured at 81-100% of
# returned chunks on ordinary constitutional queries.
#
# That makes the system cite model output as the Constitution. The grounding
# verifier then confirms an answer against text a model wrote, the provenance
# record stores it as statutory evidence, and the citation shown to the user
# names an instrument the text does not come from. For a system whose claims are
# grounding and auditability, this is the most consequential defect available.
#
# Excluded from retrieval here rather than deleted from the index: the pairs are
# still useful for evaluating retrieval (they carry a known gold article), and
# an index that silently loses documents is harder to reason about than one
# whose retrieval path filters explicitly.
_SYNTHETIC_QA_PREFIX = "legal_uqa_qa_"


def _is_synthetic(meta: dict) -> bool:
    return str(meta.get("chunk_id", "")).startswith(_SYNTHETIC_QA_PREFIX)


# Footnote apparatus indexed as though it were statutory text.
#
# Pakistani statute PDFs carry their amendment history as numbered footnotes at
# the page foot. Extraction flattens the page, so a footnote block can become a
# chunk of its own — and it inherits the section heading above it. Chunk
# statutes_ppc_1860_0834 is labelled PPC s.376 and contains no law whatsoever:
#
#   376. Punishment of rape:  152 Inserted by Protection of Women (Criminal
#   Laws Amendment) Act, 2006, S. 5.  153 Inserted by Criminal Law (Amemdment)
#   Act, I of 1996.  ...  158 Substituted by Unknown.
#
# Retrieved, that hands the model a list of amending instruments labelled "the
# law on punishment for rape". The same failure LEGAL-UQA had, from a different
# direction: text that is not the statute, presented as the statute.
#
# THE RULE: at least two numbered footnote entries, AND the text before the
# first one is under 10% of the chunk. Both halves matter. Entry count alone
# drops real sections that merely carry footnotes — s.5 of the Limitation Act
# opens with its operative text and trails two entries, and must survive. The
# leading-text fraction is what separates "a section with footnotes attached"
# from "a page of footnotes with a heading on top".
#
# Measured on this corpus: 55 of 10,677 chunks (0.52%). It drops both PPC
# footnote walls and keeps PPC s.375/376's real text and the Limitation s.5
# chunk.
#
# DELIBERATELY A LOWER BOUND. A footnote block that begins mid-sentence, having
# been split across chunks, has no leading marker to measure from and survives —
# statutes_ppc_1860_0836 is one. Under-catching is the safe direction: the cost
# is a chunk we should have dropped, where over-catching silently deletes law.
_FOOTNOTE_ENTRY = re.compile(
    r"(?:^|\s)\d{1,3}\s+"
    r"(?:Subs(?:tituted)?|Ins(?:erted)?|Added|Omitted|Amended|Rep(?:ealed)?"
    r"|Ibid|The\s+following)\b",
    re.IGNORECASE,
)
_FOOTNOTE_MIN_ENTRIES = 2
_FOOTNOTE_MAX_LEAD_FRACTION = 0.10


def is_footnote_dominated(text: str) -> bool:
    """True when a chunk is amendment apparatus rather than statutory text.

    Deterministic and explainable: count numbered footnote entries, then measure
    how much of the chunk precedes the first one. No model, no scoring.
    """
    body = text or ""
    entries = list(_FOOTNOTE_ENTRY.finditer(body))
    if len(entries) < _FOOTNOTE_MIN_ENTRIES:
        return False
    lead_fraction = entries[0].start() / max(1, len(body))
    return lead_fraction <= _FOOTNOTE_MAX_LEAD_FRACTION


def _docs_to_chunks(docs: list[Document], province: str = "",
                    allow_synthetic: bool = False,
                    allow_footnotes: bool = False) -> list[dict]:
    chunks = []
    dropped = 0
    synthetic = 0
    footnotes = 0
    reference = 0
    for doc in docs:
        meta = doc.metadata or {}
        if not allow_synthetic and _is_synthetic(meta):
            synthetic += 1
            continue
        # Excluded from retrieval, not deleted from the index — the same
        # treatment LEGAL-UQA gets, for the same reason: the chunks remain
        # useful for evaluating extraction, and an index that silently loses
        # documents is harder to reason about than a retrieval path that
        # filters explicitly.
        if not allow_footnotes and is_footnote_dominated(doc.page_content):
            footnotes += 1
            continue
        if _is_superseded_for(meta, province):
            dropped += 1
            continue
        # A source ingested under the wrong statute name (pipelines/retriever.py).
        from app.ai.pipelines.retriever import is_mislabelled_source
        if is_mislabelled_source(meta):
            reference += 1
            continue
        # Reference-only material (forms, warrants, specimen charges) is filtered
        # in the retriever, but graph hop-2 fetches chunks by id straight from the
        # collection and never sees that filter — so without this check a forms
        # chunk re-enters through cross-reference expansion. This function is the
        # single point every retrieval path passes through, hop-2 included.
        if meta.get("retrieval_scope") == "reference_only":
            reference += 1
            continue
        chunks.append({
            # A contextual index stores prefix + raw text; generation gets the raw text.
            "content":        clean_statute_text(strip_context(doc.page_content, meta)),
            "statute":        meta.get("statute", ""),
            # A misattributed chunk carries the section number of whatever
            # heading happened to precede it in the PDF, not its own. Passing
            # that on would let generation cite it — and citation matching would
            # resolve the citation against a provision the text does not contain.
            # Empty is the honest value: the text is real, its section is unknown.
            "section_number": ("" if meta.get("attribution_status") == "misattributed"
                               else meta.get("section_number", "")),
            "source_file":    meta.get("source_file", ""),
            "chunk_id":       meta.get("chunk_id", ""),
            "province":       meta.get("province", "federal"),
            "law_type":       meta.get("law_type", ""),
            # sec_v2 records what the SOURCE says (a footnote quoting an
            # omitted provision); absent on the base index.
            **({"provision_status": meta["provision_status"]} if meta.get("provision_status") else {}),
            # The versioned identity index (scripts/build_ident_index.py) names
            # what the chunk IS when it is not a section: "Order XI Rule 17",
            # "First Schedule, Articles 57-62". Absent on the base indexes.
            **({"provision_kind": meta["provision_kind"], "provision_label": meta.get("provision_label", "")}
               if meta.get("provision_kind") and meta.get("provision_kind") != "section" else {}),
        })
    if dropped:
        logger.info(
            "retrieval: dropped %d chunk(s) superseded in province=%s",
            dropped, province,
        )
    if synthetic:
        logger.info(
            "retrieval: excluded %d generated QA chunk(s) — model output must "
            "not be cited as statute", synthetic,
        )
    if footnotes:
        logger.info(
            "retrieval: excluded %d footnote-apparatus chunk(s) — amendment "
            "history must not be cited as the statute it annotates", footnotes,
        )
    if reference:
        logger.info(
            "retrieval: excluded %d reference-only chunk(s) — forms and specimen "
            "instruments quote sections without stating law", reference,
        )
    return chunks


# Bounded multi-query retrieval (Batch 3, 2026-10-12).
_MAX_QUERY_VARIANTS = 3
_BRANCH_TIMEOUT_S = 25.0
_BRANCH_CONCURRENCY = 2


async def _apply_dense_floor(state, chunks: list[dict], query: str) -> list[dict]:
    """Intake-only (policy "dense_floor"): make sure the top-N vector hits are
    inside the window the grader reads. Same province/scope filter as normal
    search; duplicates (same chunk_id) are moved, never repeated."""
    policy = state.get("retrieval_policy") or {}
    n = int(policy.get("dense_floor") or 0)
    if n <= 0:
        return chunks
    window = int(policy.get("max_to_grade") or 8)
    try:
        from app.ai.pipelines.retriever import dense_candidates
        docs = await asyncio.to_thread(dense_candidates, state.get("case_type", ""),
                                       state.get("province", ""), query, n,
                                       (state.get("retrieval_policy") or {}).get("index"))
    except Exception:
        logger.exception("retrieval: dense floor failed - keeping ranking")
        return chunks
    dense = _docs_to_chunks(docs, state.get("province", ""))
    ids_in_window = {c.get("chunk_id") for c in chunks[:window]}
    promote = []
    for c in dense:
        if c.get("chunk_id") in ids_in_window or any(p.get("chunk_id") == c.get("chunk_id") for p in promote):
            continue
        existing = next((x for x in chunks if x.get("chunk_id") == c.get("chunk_id")), None)
        item = dict(existing or c)
        item["retrieved_by"] = list(item.get("retrieved_by") or []) + ["dense_floor"]
        promote.append(item)
    if not promote:
        return chunks
    pid = {p.get("chunk_id") for p in promote}
    others = [c for c in chunks if c.get("chunk_id") not in pid]
    keep = max(0, window - len(promote))
    return others[:keep] + promote + others[keep:]


def _norm_variant(q: str) -> str:
    return " ".join((q or "").casefold().split())


# An exact citation ("section 379 PPC", "Article 199 of the Constitution")
# needs no LLM rewrite: the identifier is the best query there is. Benchmark
# arm only (retrieval_policy["expansion_skip"]); production always expands.
#
# CONFIDENT citations only, from the strict citation parser (an explicit
# section/article marker AND a named instrument): exactly one citation, in the
# section or article numbering space, of an instrument the corpus holds. A
# bare "section 379", "dafa 302", an Order/Rule reference, two citations, or
# "section 9 of the Contract Act" (not in the corpus) keep the normal path --
# and capability is still decided by the intake gate, never here.
def confident_citation(query: str, index=None) -> bool:
    try:
        from app.ai.citation_verification import parse_statute_citations
        from app.ai.corpus_index import get_index
        idx = index if index is not None else get_index()
        cites = parse_statute_citations(query or "", idx)
    except Exception:  # noqa: BLE001 -- no parser/index: not confident
        return False
    if len(cites) != 1:
        return False
    c = cites[0]
    return c.unit in ("section", "article") and idx.canonical(c.statute) == c.statute


def _skip_expansion(policy: dict, query: str, index=None) -> bool:
    # expansion_skip_all: a caller out of model-call budget (the offline
    # agentic experiment) searches with the raw query instead.
    if policy.get("expansion_skip_all"):
        return True
    return bool(policy.get("expansion_skip")) and confident_citation(query, index)


def _multi_query_enabled(policy: dict) -> bool:
    if "multi_query" in policy:
        return bool(policy["multi_query"])
    from app.core.config import settings
    return bool(getattr(settings, "retrieval_multi_query", False))


def _query_variants(state: AgentState, base_query: str, expanded: str) -> list[tuple[str, str]]:
    """Named, deduplicated queries. With multi-query ON (an A/B arm, off by
    default) intake searches with the rewrite AND the client's own words AND
    the original story. Otherwise -- and always for chat -- the single
    rewritten query, the production behaviour."""
    policy = state.get("retrieval_policy") or {}
    if policy.get("purpose") != "intake" or not _multi_query_enabled(policy):
        return [("expanded", expanded)]
    # An issue-bound request must not reintroduce the unsupported sentences
    # through the raw-story branch.
    scope = state.get("issue_scope") or {}
    story = scope.get("supported_text") if scope.get("retrieval_bound") else state.get("user_text")
    out, seen = [], set()
    for name, q in (("expanded", expanded), ("client_words", base_query),
                    ("story", story or "")):
        key = _norm_variant(q)
        if key and key not in seen:
            seen.add(key)
            out.append((name, q))
    return out[:_MAX_QUERY_VARIANTS]


async def _invoke(retriever, query: str, sem: asyncio.Semaphore):
    """One retriever call off the event loop, bounded in time."""
    async with sem:
        return await asyncio.wait_for(asyncio.to_thread(retriever.invoke, query), _BRANCH_TIMEOUT_S)


async def _run_branches(retriever, variants: list[tuple[str, str]]) -> list[tuple[str, list | None]]:
    """Every branch runs; a failed branch is None and never erases the others."""
    sem = asyncio.Semaphore(_BRANCH_CONCURRENCY)
    results = await asyncio.gather(*(_invoke(retriever, q, sem) for _, q in variants),
                                   return_exceptions=True)
    out = []
    for (name, _), res in zip(variants, results):
        if isinstance(res, BaseException):
            logger.warning("retrieval: branch %r failed (%s)", name, type(res).__name__)
            out.append((name, None))
        else:
            out.append((name, res))
    return out


def _doc_key(d: Document) -> str:
    md = d.metadata or {}
    return md.get("chunk_id") or f"{md.get('statute', '')}|{md.get('section_number', '')}|{hash(d.page_content)}"


def relabel_lettered(chunks: list[dict]) -> list[dict]:
    """A lettered section labelled by its bare number in the base index ("489"
    for the "489- F. Dishonestly issuing a cheque" passage) gets its label back
    from its OWN heading. The model copied the bare label and named the cheque
    offence "Section 489" -- tampering with a property mark (live final run,
    c12/c13). Metadata on this turn's copies only; no corpus write."""
    from app.ai.contextual_index import provision_label
    out = []
    for c in chunks:
        label = provision_label({"section_number": c.get("section_number", "")}, c.get("content", ""))
        out.append({**c, "section_number": label, "section_label_from": c.get("section_number")}
                   if label and label != c.get("section_number") else c)
    return out


async def apply_client_exact_provisions(state: AgentState, chunks: list[dict]) -> tuple[list[dict], dict]:
    """Client chat only: a provision the user NAMED ("What is Section 489-F
    PPC?") is fetched by exact identity and put first. Similarity search
    returned eight CrPC schedule rows that merely mention 489-F, and the answer
    described one of them as the section (ai/exact_provision.py). Research and
    intake never set the client surface, so they get `chunks` back untouched.
    Returns (chunks, {provision label: found?})."""
    from app.ai import answer_safeguards
    # Lettered labels are fixed on BOTH chat surfaces, whatever the research
    # safeguards flag says (2026-12-12): with the flag off, research named the
    # cheque offence "Section 489" from the bare base-index label.
    if state.get("surface") in (answer_safeguards.SURFACE_CLIENT, answer_safeguards.SURFACE_RESEARCH):
        chunks = relabel_lettered(chunks)
    if not answer_safeguards.on(state):
        return chunks, {}
    from app.ai import exact_provision
    from app.ai.response_policy import presentation_base_query
    # The provision of the named Act whose own HEADING governs the
    # question's issue ("Limitation", Punjab Pre-emption Act s.30) is fetched
    # by identity and put first. Similarity alone found it or not depending on
    # an LLM query expansion (eval E11: rank 7, or absent from the top 28).
    # Deterministic and bounded (ai/issue_lookup.py); nothing found = unchanged.
    from app.ai import issue_lookup
    governing = await asyncio.to_thread(
        issue_lookup.fetch_governing,
        presentation_base_query(state) or state.get("query", ""),
        state.get("province"),
        answer_safeguards.research_on(state),
    )
    if governing:
        chunks = exact_provision.pin(chunks, governing)
    # Lawyer research: a bail question gets the text of 497 / 498 CrPC, which
    # its answer will rely on, whatever Act it names (ai/issue_lookup.py). A
    # provision the lawyer named is pinned after this, so it still leads.
    if answer_safeguards.research_on(state):
        bail = await asyncio.to_thread(
            issue_lookup.fetch_bail, presentation_base_query(state) or state.get("query", ""))
        if bail:
            chunks = exact_provision.pin(chunks, bail)
    cits = exact_provision.requested(presentation_base_query(state) or state.get("query", ""))
    if not cits:
        return chunks, {}
    # Client chat calls exactly as before; research reads the identity indexes.
    if answer_safeguards.research_on(state):
        fetched = await asyncio.to_thread(exact_provision.fetch, cits, True)
    else:
        fetched = await asyncio.to_thread(exact_provision.fetch, cits)
    exact = [c for hits in fetched.values() for c in hits]
    found = {k: bool(v) for k, v in fetched.items()}
    logger.info("retrieval: exact provisions %s", found)
    return exact_provision.pin(chunks, exact), found


# A fact pattern the client states whose governing provision sits in ANOTHER
# collection than the case type's. A bounced cheque is normally routed as a civil
# (recovery) matter, and the civil collection holds no PPC, so the cheque offence
# could never reach the analysis (2026-12-02: intake showed only CPC s.34; client
# chat answered the same question with CPC s.16). The text becomes evidence;
# whether it applies is still decided by generation and the grounding check.
# Intake and client chat only -- lawyer research is untouched.
#
# 2026-12-11: "cheating" (explicit fraud / deception words) -> PPC 420, and
# lawyer research now takes part too. A lawyer told "he did not fulfil the
# agreement and did fraud as well … is this a police case?" got "not a police
# case" because no cheating provision was ever retrieved. The concept is read
# from the last few user messages, so a follow-up ("so is it a police case?")
# still sees the fraud stated one turn earlier.
# concept -> provisions pinned by identity (several allowed, in order).
_CONCEPT_PROVISIONS = {"dishonoured_cheque": (("PPC 1860", "489-F"),),
                       "cheating": (("PPC 1860", "420"),),
                       # 2026-12-12 traces: accident cited PPC 381-A; qabza never
                       # reached the Illegal Dispossession Act's offence section.
                       "road_accident": (("PPC 1860", "279"), ("PPC 1860", "337-G")),
                       "road_accident_death": (("PPC 1860", "320"), ("PPC 1860", "279")),
                       "illegal_dispossession": (("Illegal Dispossession Act 2005", "3"),
                                                 ("Illegal Dispossession Act 2005", "7"),
                                                 ("Specific Relief Act 1877", "8")),
                       }
# Concepts whose provisions are provincial law: pinned only for the asker's
# province (a Sindh salary question must not be answered from Punjab texts).
# A province with no entry gets no pin and falls back to ordinary retrieval.
# Pins use each province's Payment of Wages Act, never a Standing Orders law
# (its Schedule numbering collides with the Act's own sections).
_PROVINCIAL_CONCEPT_PROVISIONS = {
    "unpaid_wages": {
        # Punjab labour texts (ingested 2026-12-12); the status of the Code is
        # stated by ai/statute_status.py at answer time.
        "punjab": (("Payment of Wages Act 1936", "5"),
                   ("Payment of Wages Act 1936", "15"),
                   ("Punjab Labour Code 2026", "165"),
                   ("Punjab Labour Code 2026", "293")),
        # s.5 time of payment, s.15 claims before the Authority.
        "kpk": (("Khyber Pakhtunkhwa Payment of Wages Act 2013", "5"),
                ("Khyber Pakhtunkhwa Payment of Wages Act 2013", "15")),
        "sindh": (("Sindh Payment of Wages Act 2015", "5"),
                  ("Sindh Payment of Wages Act 2015", "15")),
        # Balochistan numbering is one ahead: s.16 is the claims Authority.
        "balochistan": (("Balochistan Payment of Wages Act 2021", "5"),
                        ("Balochistan Payment of Wages Act 2021", "16")),
        # Islamabad Capital Territory (selected as "federal"): the federal Act.
        "federal": (("Payment of Wages Act 1936 (Federal)", "5"),
                    ("Payment of Wages Act 1936 (Federal)", "15")),
    },
}


def concept_provisions(concept: str, province: str) -> tuple:
    by_province = _PROVINCIAL_CONCEPT_PROVISIONS.get(concept)
    if by_province is not None:
        return by_province.get((province or "").lower(), ())
    return _CONCEPT_PROVISIONS.get(concept, ())
_CONCEPT_HISTORY_TURNS = 3


def _recent_user_text(state: AgentState, current: str) -> str:
    from langchain_core.messages import HumanMessage
    prior = [m.content for m in (state.get("messages") or [])
             if isinstance(m, HumanMessage) and isinstance(m.content, str)]
    parts = prior[-_CONCEPT_HISTORY_TURNS:]
    if current and current not in parts:
        parts.append(current)
    return ". ".join(parts)


def demote_hubs(state: AgentState, chunks: list[dict], where: str) -> list[dict]:
    """Chat surfaces only (client / research); intake ordering is unchanged."""
    if state.get("surface") not in ("client", "research"):
        return chunks
    from app.ai import hub_chunks
    story = _recent_user_text(state, state.get("user_text") or state.get("query") or "")
    out, demoted = hub_chunks.demote(chunks, story)
    if demoted:
        logger.info("%s: off-topic hub sections demoted %s", where, demoted)
    return out


async def apply_concept_provisions(state: AgentState, chunks: list[dict],
                                   user_named: dict | None = None) -> list[dict]:
    intake = (state.get("retrieval_policy") or {}).get("purpose") == "intake"
    if not intake and state.get("surface") not in ("client", "research"):
        return chunks
    if user_named:          # the client asked about a provision by name: that one leads
        return chunks
    from app.ai import exact_provision
    from app.ai.answer_citations import ParsedCitation, normalise_statute
    from app.ai.corpus_index import section_key
    from app.ai.legal_terms import legal_concepts
    if intake:
        # The client's words only; an issue-bound request never reads the part
        # that was cut out of retrieval.
        scope = state.get("issue_scope") or {}
        story = (scope.get("supported_text") if scope.get("retrieval_bound") else state.get("user_text")
                 ) or state.get("query") or ""
    else:
        from app.ai.response_policy import presentation_base_query
        story = presentation_base_query(state) or state.get("query") or ""
        story = _recent_user_text(state, story)
    cits =[ParsedCitation(st, sec, (normalise_statute(st), section_key(sec)))
            for c in legal_concepts(story)
            for st, sec in concept_provisions(c["concept"], str(state.get("province") or ""))]
    if not cits:
        return chunks
    fetched = await asyncio.to_thread(exact_provision.fetch, cits)
    exact = [{**c, "concept_provision": True} for hits in fetched.values() for c in hits]
    logger.info("retrieval: concept provisions %s", {k: bool(v) for k, v in fetched.items()})
    return exact_provision.pin(chunks, exact)


async def retrieval_node(state: AgentState) -> dict:
    attempts    = state.get("retrieval_attempts", 0) + 1
    known_facts = state.get("known_facts", [])

    # Use normalized_query (standard Urdu) if triage produced one, else raw query
    base_query = state.get("normalized_query") or state["query"]

    # Case-derived widening, for RETRIEVAL only. "What should I prepare?" has
    # almost nothing to match on; the case supplies bounded terms. Applied here
    # rather than to state["query"] so the user's words remain the ones affinity
    # and generation see.
    supplement = state.get("retrieval_query_supplement")
    if supplement and supplement != base_query:
        base_query = supplement
    # Intake only: English legal terms for Urdu / Roman-Urdu legal words
    # (deterministic; the client's words elsewhere are untouched).
    if (state.get("retrieval_policy") or {}).get("purpose") == "intake":
        from app.ai.legal_terms import augment
        base_query = augment(base_query)
    # Client chat only: a general question in Urdu script / Roman Urdu, or one
    # opening with "Briefly,", is searched and scored with English legal terms
    # (ai/retrieval_query.py). None -> the existing query, unchanged.
    from app.ai import retrieval_query
    english_query = retrieval_query.for_state(state)
    if english_query:
        base_query = english_query
    # On retry: weave known facts into the query to widen recall
    if attempts > 1 and known_facts:
        base_query = f"{base_query} {' '.join(known_facts)}"

    # Reuse the rewrite when the retry is asking the SAME question.
    #
    # The decision engine's "defer" verdict sends us back here, and _expand_query
    # is a fast-tier LLM call. When known_facts did not change, base_query is
    # byte-identical to the previous attempt, so recomputing the rewrite spends a
    # second call to derive the same string — measured at 2.4 s and ~2k fast-tier
    # tokens on a live theft query. That matters more than it looks: Groq meters
    # 200,000 fast-tier tokens per DAY, and a turn already spends ~8k of them.
    #
    # Keyed on the exact input and carried in graph state, so it is scoped to
    # this thread — no cross-user cache, and a changed base_query (new facts)
    # naturally misses and re-expands.
    if state.get("expansion_for") == base_query and state.get("expanded_query"):
        expanded = state["expanded_query"]
        logger.info("retrieval: reusing query expansion for identical retry query")
    elif _skip_expansion(state.get("retrieval_policy") or {}, base_query):
        expanded = base_query
        logger.info("retrieval: exact citation in query — expansion skipped (policy)")
    elif english_query:
        # The deterministic English query is the search query. The LLM rewrite
        # of it was measured adding wrong law ("theft punishment" -> "CrPC
        # Section 379 ...", "... IPC ..."), which BM25 then matched.
        expanded = base_query
        logger.info("retrieval: client English retrieval query — LLM expansion skipped")
    else:
        expanded = await (_expand_query(base_query, english=True) if state.get("surface") == "client"
                          else _expand_query(base_query))

    # Case law runs on the raw (un-rewritten) query — judgment prose matches lay
    # phrasing better than statute-terminology rewrites. A purpose may switch it
    # off: the intake analysis schema cannot represent a judgment citation (the
    # binder treats judgment ids as invalid statute evidence), so for intake it
    # only cost time and added prompt noise.
    if (state.get("retrieval_policy") or {}).get("case_law") is False:
        case_law = []
    else:
        case_law = await _retrieve_case_law(base_query, state.get("province"))

    from app.ai import collection_routing
    search_types = collection_routing.collections_for(state)
    try:
        variant = (state.get("retrieval_policy") or {}).get("index_variant")
        built = [build_retriever(search_types[0], state["province"], variant)]
        for ct in search_types[1:]:
            # A secondary collection that cannot be built is dropped, never fatal.
            try:
                built.append(build_retriever(ct, state["province"], variant))
            except Exception:
                logger.warning("retrieval: secondary collection %s unavailable — skipped", ct)
        search_types = search_types[:len(built)]
        retriever = built[0] if len(built) == 1 else collection_routing.MultiCollectionRetriever(built)
        if len(search_types) > 1:
            logger.info("retrieval: collections %s (case_type=%s classifier=%s routing=%s)",
                        search_types, state.get("case_type"), state.get("classifier_case_type"),
                        state.get("routing_mode"))
    except Exception:
        # Previously swallowed in silence. A retriever that cannot be built (e.g.
        # Chroma not connected) then returned zero chunks, and the user simply got
        # an answer with no law in it — indistinguishable from "no law found".
        # Failing quietly is the worst option here: log loudly, still fail open.
        logger.exception(
            "retrieval: could not build retriever (case_type=%s province=%s) — "
            "answering with NO statute context",
            state.get("case_type"), state.get("province"),
        )
        return {
            "retrieved_chunks": [],
            "reranked_chunks":  [],
            "case_law_chunks":  case_law,
            "retrieval_attempts": attempts,
            "expanded_query":     expanded,
            "expansion_for":      base_query,
            "retrieval_query":    english_query,
            # A crashed retriever is NOT the same as "no relevant law exists",
            # but both used to arrive at the Decision Engine as zero chunks and
            # be refused identically. Recording the difference matters twice
            # over: the user deserves "try again" rather than "no law found",
            # and a refusal caused by a system fault must not be counted as an
            # abstention decision when measuring selective prediction.
            "retrieval_error": True,
        }

    # ── Hop 1: one or more queries (multi-query for intake) ──────────────────
    # A total failure (every branch raised) is a RETRIEVAL ERROR; branches that
    # ran and found nothing are a valid zero result. The two must not merge.
    retrieval_error = False
    variants = _query_variants(state, base_query, expanded)
    branches = await _run_branches(retriever, variants)
    succeeded = [(name, docs) for name, docs in branches if docs is not None]
    retrieved_by: dict[str, list[str]] = {}
    for name, docs in succeeded:
        for d in docs:
            retrieved_by.setdefault(_doc_key(d), []).append(name)
    if not succeeded:
        logger.error("retrieval: every hop-1 query failed — continuing with no chunks")
        docs_hop1: list[Document] = []
        retrieval_error = True
    elif len(succeeded) == 1:
        docs_hop1 = succeeded[0][1]
    else:
        # Deterministic fusion with the existing RRF (dedupes by content key).
        docs_hop1 = RRF([docs for _, docs in succeeded]).rearrange(top_k=0)

    # ── Hop 2: follow statute cross-references found in hop-1 results ─────────
    all_hops: list[list[Document]] = [docs_hop1]

    if docs_hop1:
        # Preferred: follow the cross-reference graph. A hop-1 section's
        # references resolve to exact chunk ids, where the text re-query below
        # only *hopes* BM25 surfaces the referenced provision.
        graph_docs = _graph_hop2(docs_hop1, state.get("case_type", ""))
        if graph_docs:
            all_hops.append(graph_docs)
        else:
            # Fallback when the graph is missing, stale, or the hop-1 sections
            # have no outgoing edges.
            stat_refs = _extract_statute_refs(docs_hop1)
            if stat_refs:
                # Anchor the hop-2 query with case context so province filter still applies
                hop2_query = f"{stat_refs} {state['case_type']} {state['province']}"
                try:
                    docs_hop2: list[Document] = await _invoke(retriever, hop2_query, asyncio.Semaphore(1))
                except Exception:
                    logger.warning("retrieval: hop-2 text query failed — keeping hop 1")
                    docs_hop2 = []
                if docs_hop2:
                    all_hops.append(docs_hop2)

    # ── Merge with RRF across hops (deduplicates by content+metadata key) ─────
    if len(all_hops) > 1:
        merged: list[Document] = RRF(all_hops).rearrange(top_k=0)  # 0 → keep all
    else:
        merged = docs_hop1

    chunks = _docs_to_chunks(merged, state.get("province", ""))
    # Provenance of each chunk: which query variant found it, and its rank
    # before the topic/affinity rules re-order the list.
    for rank, c in enumerate(chunks, 1):
        c["retrieved_by"] = retrieved_by.get(c.get("chunk_id") or "", ["graph_hop2"])
        c["rank_fused"] = rank
    chunks = _apply_topic_rules(chunks, base_query)

    # Named-statute affinity, AFTER topic rules so it is the final word: an
    # explicit "under the Punjab Tenancy Act" must beat the generic urban-tenancy
    # rule that would otherwise promote the Rented Premises Act. Applied here so
    # the preferred statute is inside the first eight the grader scores — that
    # cut is why PPC 379 at rank 15 never reached generation.
    #
    # state["query"] deliberately, not base_query: base_query carries the LLM
    # rewrite, which appends statute terminology of its own. Preference must
    # follow the user's words, not the model's.
    # The client's own words when the pipeline supplies them (intake: the story,
    # never AI-authored question text); otherwise the user's query as before.
    chunks, named = apply_affinity(chunks, state.get("user_text") or state.get("query", ""))
    if named:
        logger.info("retrieval: named-statute affinity applied for %s", named)

    # Augment with web results when user toggled web search on
    if state.get("web_search_enabled"):
        web_chunks = await _web_search(base_query, state.get("case_type", ""))
        chunks = chunks + web_chunks

    # Client chat only: a provision the user NAMED ("What is Section 489-F
    # PPC?") is fetched by exact identity and put first. Similarity search
    # returned eight CrPC schedule rows that merely mention 489-F, and the
    # answer described one of them as the section (ai/exact_provision.py).
    # Research and intake never set the client surface.
    chunks, exact_found = await apply_client_exact_provisions(state, chunks)
    chunks = await apply_concept_provisions(state, chunks, exact_found)
    chunks = await _apply_dense_floor(state, chunks, base_query)
    # CPC Order rules carry a bare "section" number in the base index; give
    # them their real identity ("Order XXXVI Rule 3") from ident_v2.
    from app.ai import cpc_identity
    chunks = await asyncio.to_thread(cpc_identity.relabel, chunks)
    # Sections that rank high for any story (PPC 464, CPC Appendix, CrPC 164 ...)
    # leave the top window unless the user's words touch their topic (ai/hub_chunks.py).
    chunks = demote_hubs(state, chunks, "retrieval")
    # Federal labour texts govern Islamabad only; never answer a province from them.
    from app.ai import territorial_scope
    chunks, dropped = territorial_scope.drop_out_of_scope(chunks, state.get("province"))
    if dropped:
        logger.info("retrieval: %d federal-only chunks dropped for province %s", dropped, state.get("province"))

    return {
        "requested_provisions": exact_found,
        "retrieval_collections": search_types,
        "retrieved_chunks": chunks,
        # Passthrough fallback for intake_graph (grader overwrites this in chat_graph)
        "reranked_chunks":  chunks,
        "case_law_chunks":  case_law,
        "retrieval_attempts": attempts,
        "retrieval_error":  retrieval_error,
        "retrieval_trace":  [{"chunk_id": c.get("chunk_id"), "retrieved_by": c.get("retrieved_by"),
                              "rank_fused": c.get("rank_fused"), "rank_final": i}
                             for i, c in enumerate(chunks, 1)][:40],
        # Carried so a "defer" retry asking the identical question reuses this
        # rewrite instead of spending a second fast-tier call to recompute it.
        "expanded_query":     expanded,
        "expansion_for":      base_query,
        # The grader scores with it (lexical + embedding signals).
        "retrieval_query":    english_query,
    }
