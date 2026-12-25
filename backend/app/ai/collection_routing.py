"""Which statute collections one turn searches (2026-12-12).

Retrieval used to search exactly ONE collection, picked by the triage
case_type, although the classifier already computed `routing_mode="hybrid"`
for overlapping stories and the graph's edges assume "hybrid retrieval will
cover both collections" -- nothing ever read it. Measured on 15 everyday
stories (scratchpad deep_diag.py): an online scam, a fake Facebook account and
money held in trust were triaged "civil" at 0.8-0.95, and the civil collection
holds no PPC or PECA; "my brothers refuse my share" was triaged "family", and
the Succession Act lives in the civil collection. The answers then cited CPC
s.80 / the Divorce Act.

Rule: the primary collection stays the triage case_type. At most ONE more is
added, in this priority:
  1. criminal, when the story states a crime cue and the primary is not criminal;
  2. civil, when the story is about inheritance and the primary is not civil;
  3. the classifier's own type, when it disagrees with triage;
  4. the classifier's second category when it marked the turn hybrid (overlap).
Bounded at two so the fused list is not flooded and the cost stays one extra
retriever call per query variant. Each collection keeps its own province filter.
"""
from __future__ import annotations

import os
import re

ENABLED = os.environ.get("RETRIEVAL_MULTI_COLLECTION", "1") != "0"
MAX_COLLECTIONS = 2
_KNOWN = ("civil", "criminal", "family", "constitutional")

# Roman Urdu false friends (2026-12-16). Shared with classifier_node, which
# scored them as criminal too. Use inside a case-insensitive pattern.
#   "fir"  = "phir" (then); only the police report counts: FIR in capitals,
#            F.I.R, or "fir" + darj / katwai / lodge / register / file.
#   "chor" = "chhor" (leave) in "chor diya / chor kar / chor gaya"; only
#            "chori" (theft) and "chor"/"choron" not followed by such a verb.
POLICE_FIR = (r"(?-i:FIR)|f\.i\.r\.?|"
              r"fir\s+(?:darj|drj|dar[jz]|kat\w*|lodg\w*|regist\w*|file\w*|likh\w*)")
ROMAN_THEFT = (r"chori\w*|chor(?:on)?\b(?!\s+(?:diy?a|di|de|do|dein|dena|deta|deti|dete|"
               r"kar|ke|gay[ae]|gayi|chuk\w*|ja\w*))")

_CRIME_CUE = re.compile(
    r"\b(?:fraud\w*|cheat\w*|scam\w*|swindl\w*|dhok\w*|fake|forg\w*|threat\w*|blackmail\w*|"
    r"extort\w*|dhamki\w*|stole|stolen|steal\w*|theft|thief|" + ROMAN_THEFT + r"|robb\w*|snatch\w*|"
    # Police FIR only (2026-12-16): a bare "fir" also matched Roman Urdu "fir"
    # (= "phir", then), so ordinary stories gained the criminal collection and
    # an inheritance story lost the civil one (Succession Act) to it.
    r"police|than[ae]|" + POLICE_FIR + r"|arrest\w*|bail|beat\w*|assault\w*|injur\w*|hurt|accident|hit\s+(?:me|my|him|her)|"
    r"kill\w*|murder\w*|harass\w*|kidnap\w*|abduct\w*|rape|private\s+(?:pictures|photos|videos)|"
    r"refus\w*\s+to\s+return|ran\s+away|blocked\s+me|qabza|grabbed|illegally\s+occup\w*)\b",
    re.IGNORECASE)
_INHERITANCE_CUE = re.compile(
    r"\b(?:inherit\w*|wirasat|virasat|wirsa|warasat|succession|legal\s+heirs?|"
    # Roman Urdu (2026-12-16): "walid ka inteqal ho gaya ... mera hissa".
    r"inteq?al|intiqal|wafat|faut\s+ho\w*|jaidad|jaedad|tarka|"
    r"(?:father|mother|husband|parents?)\s+(?:died|passed\s+away|expired)|"
    r"share\s+in\s+(?:his|her|their|the|my\s+(?:father|mother)'?s?)\s+(?:house|land|property|estate))\b",
    re.IGNORECASE)


def _story(state: dict) -> str:
    from langchain_core.messages import HumanMessage
    prior = [m.content for m in (state.get("messages") or [])
             if isinstance(m, HumanMessage) and isinstance(m.content, str)][-3:]
    cur = state.get("query") or ""
    if cur and cur not in prior:
        prior.append(cur)
    return " ".join(prior)


def collections_for(state: dict) -> list[str]:
    """Case types to search, primary first. Never empty."""
    primary = state.get("case_type") if state.get("case_type") in _KNOWN else "civil"
    if not ENABLED:
        return [primary]
    story = _story(state)
    candidates: list[str] = []
    if primary != "criminal" and _CRIME_CUE.search(story):
        candidates.append("criminal")
    if primary != "civil" and _INHERITANCE_CUE.search(story):
        candidates.append("civil")
    clf = state.get("classifier_case_type")
    if clf in _KNOWN and clf != primary:
        candidates.append(clf)
    if state.get("routing_mode") == "hybrid":
        try:
            from app.ai.nodes.classifier_node import _OVERLAP_THRESHOLD, _score_query
            ranked = sorted(((ct.value, s) for ct, (s, _) in _score_query(story).items()),
                            key=lambda x: -x[1])
            candidates += [ct for ct, s in ranked if s > _OVERLAP_THRESHOLD and ct in _KNOWN]
        except Exception:
            pass
    out = [primary]
    for ct in candidates:
        if ct not in out:
            out.append(ct)
        if len(out) >= MAX_COLLECTIONS:
            break
    return out


class MultiCollectionRetriever:
    """Runs one retriever per collection and fuses them with RRF.

    Exposes `.invoke(query)` like a LangChain retriever, so every caller in
    retrieval_node (query variants, hop-2 text query) searches all of them."""

    def __init__(self, retrievers: list):
        self.retrievers = retrievers

    def invoke(self, query: str):
        from app.ai.pipelines.reranker import RRF
        lists = []
        for r in self.retrievers:
            try:
                lists.append(r.invoke(query))
            except Exception:
                lists.append([])
        lists = [x for x in lists if x]
        if not lists:
            return []
        return lists[0] if len(lists) == 1 else RRF(lists).rearrange(top_k=0)
