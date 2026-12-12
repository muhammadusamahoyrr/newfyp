"""Statutes indexed as "federal" that do NOT apply in the provinces (2026-12-12).

The retriever admits province IN (query_province, "federal"), so a federal label
makes a text visible everywhere. That is wrong for the federal labour texts:
every province has replaced them with its own law (Punjab Labour Code /
Punjab texts, Sindh Payment of Wages Act 2015, KP Payment of Wages Act 2013,
Balochistan Payment of Wages Act 2021, and the provinces' Standing Orders
laws), so in practice the federal versions govern the Islamabad Capital
Territory. They are kept for a federal (Islamabad) or unspecified question and
dropped for a question from a named province.
"""
from __future__ import annotations

PROVINCES = frozenset({"punjab", "sindh", "kpk", "balochistan"})

FEDERAL_ONLY = frozenset({
    "Payment of Wages Act 1936 (Federal)",
    "Industrial and Commercial Employment (Standing Orders) Ordinance 1968 (Federal)",
})


def drop_out_of_scope(chunks: list[dict], province: str | None) -> tuple[list[dict], int]:
    """(chunks without federal-only texts when the asker is in a province, dropped count)."""
    if str(province or "").lower() not in PROVINCES:
        return chunks, 0
    kept = [c for c in chunks if str(c.get("statute") or "").strip() not in FEDERAL_ONLY]
    return kept, len(chunks) - len(kept)
