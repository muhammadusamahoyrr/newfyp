"""Real CPC identity for chunks retrieved from the BASE civil index (2026-12-11).

The base `civil_collection` files every First Schedule Order RULE under a bare
section number: chunk statutes_cpc_1908_1672 ("Agreement to be filed and
registered as suit", Order XXXVI Rule 3) is labelled "section 3", so chat and
research answers said "CPC Section 3 -- agreement to be filed as suit" and
"CPC Section 1 -- power to state a case" (Order XXXVI Rule 1).

The verified identity index `civil_collection__ident_v2` holds the SAME chunk
ids with `provision_kind` (section | order_rule | appendix) and
`provision_label` ("Order XXXVI Rule 3"). This module reads only its metadata,
once, and relabels this turn's copies of the chunks -- nothing is re-indexed:

  * order_rule / appendix -> section_number "" + provision_kind/label, so the
    prompt shows "CPC 1908 -- Order XXXVI Rule 3" and a "Section 3" citation
    cannot resolve to it (answer_citations already handles labelled chunks);
  * section -> the identity index's section number when it differs.

Fail-open: if the identity index is missing or unreadable, chunks pass
through unchanged (the old behaviour), logged once.
"""
from __future__ import annotations

import logging
import threading

logger = logging.getLogger(__name__)

IDENT_COLLECTION = "civil_collection__ident_v2"
_lock = threading.Lock()
_map: dict[str, tuple[str, str, str]] | None = None   # chunk_id -> (kind, label, section_number)
_failed = False


def _load() -> dict[str, tuple[str, str, str]]:
    global _map, _failed
    with _lock:
        if _map is not None:
            return _map
        if _failed:
            return {}
        try:
            from app.db.chroma import get_chroma
            got = get_chroma().get_collection(IDENT_COLLECTION).get(
                where={"statute": {"$eq": "CPC 1908"}}, include=["metadatas"])
            out = {}
            for md in got.get("metadatas") or []:
                cid = str((md or {}).get("chunk_id") or "")
                if cid:
                    out[cid] = (str(md.get("provision_kind") or "section"),
                                str(md.get("provision_label") or ""),
                                str(md.get("section_number") or ""))
            _map = out
            logger.info("cpc_identity: %d CPC chunk identities loaded", len(out))
            return out
        except Exception:
            _failed = True
            logger.exception("cpc_identity: identity index unavailable; CPC labels unchanged")
            return {}


def set_map(m: dict | None) -> None:
    """Install a map (tests) or clear the cache with None."""
    global _map, _failed
    with _lock:
        _map, _failed = m, False


def relabel(chunks: list[dict]) -> list[dict]:
    """This turn's copies of `chunks`, CPC ones under their real identity."""
    if not any(str(c.get("statute") or "").startswith("CPC") and not c.get("provision_kind") for c in chunks):
        return chunks
    ident = _load()
    if not ident:
        return chunks
    out = []
    for c in chunks:
        hit = (ident.get(str(c.get("chunk_id") or ""))
               if str(c.get("statute") or "").startswith("CPC") and not c.get("provision_kind") else None)
        if not hit:
            out.append(c)
            continue
        kind, label, sec = hit
        if kind in ("order_rule", "appendix") and label:
            out.append({**c, "section_number": "", "provision_kind": kind, "provision_label": label,
                        "section_label_from": c.get("section_number")})
        elif kind == "section" and sec and sec != str(c.get("section_number") or ""):
            out.append({**c, "section_number": sec, "section_label_from": c.get("section_number")})
        else:
            out.append(c)
    return out
