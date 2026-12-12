"""Punjab labour law ingest (2026-12-12): unpaid-wages concept, Punjab-only
pinning, and the commencement/repeal status stated at answer time."""
import asyncio

import pytest

from app.ai import statute_status
from app.ai.legal_terms import legal_concepts


def _concepts(t):
    return {c["concept"] for c in legal_concepts(t)}


@pytest.mark.parametrize("t", [
    "My employer, a private factory in Faisalabad, has not paid my salary for three months.",
    "teen maheene se tankhwah nahi mili",
    "my wages are pending since July",
    "company withheld my gratuity",
])
def test_unpaid_wages_detected(t):
    assert "unpaid_wages" in _concepts(t)


@pytest.mark.parametrize("t", ["what is the minimum salary in Punjab?", "my salary is 50,000",
                               "he has not paid the rent"])
def test_unpaid_wages_not_added(t):
    assert "unpaid_wages" not in _concepts(t)


def test_status_rider_only_when_labour_law_is_in_evidence():
    assert statute_status.rider([{"kind": "statute", "statute": "PPC 1860"}]) == ""
    for st in ("Punjab Labour Code 2026", "Payment of Wages Act 1936",
               "Industrial and Commercial Employment (Standing Orders) Ordinance 1968"):
        r = statute_status.rider([{"kind": "statute", "statute": st}])
        assert "NOT been verified" in r and "section 435" in r and "simply 'current'" in r
    assert "گزٹ" in statute_status.rider([{"statute": "Punjab Labour Code 2026"}], urdu=True)


def _pinned(monkeypatch, province):
    from app.ai import exact_provision
    from app.ai.nodes import retrieval_node as rn
    asked = []

    def fetch(cits):
        asked.extend((c.statute, c.section) for c in cits)
        return {}
    monkeypatch.setattr(exact_provision, "fetch", fetch)
    state = {"surface": "client", "province": province,
             "query": "My employer has not paid my salary for three months."}
    asyncio.run(rn.apply_concept_provisions(state, []))
    return asked


def test_wage_provisions_pinned_for_punjab_only(monkeypatch):
    got = _pinned(monkeypatch, "punjab")
    assert ("Payment of Wages Act 1936", "5") in got and ("Punjab Labour Code 2026", "293") in got
    assert not any(st == "Payment of Wages Act 1936" for st, _ in _pinned(monkeypatch, "sindh"))
    assert _pinned(monkeypatch, "unknown") == []


def test_sindh_and_balochistan_wage_provisions_pinned(monkeypatch):
    assert _pinned(monkeypatch, "sindh") == [("Sindh Payment of Wages Act 2015", "5"),
                                             ("Sindh Payment of Wages Act 2015", "15")]
    assert _pinned(monkeypatch, "balochistan") == [("Balochistan Payment of Wages Act 2021", "5"),
                                                   ("Balochistan Payment of Wages Act 2021", "16")]


def test_kp_wage_provisions_pinned_for_kp_only(monkeypatch):
    got = _pinned(monkeypatch, "kpk")
    assert got == [("Khyber Pakhtunkhwa Payment of Wages Act 2013", "5"),
                   ("Khyber Pakhtunkhwa Payment of Wages Act 2013", "15")]
    assert not any(st.startswith("Khyber") for st, _ in _pinned(monkeypatch, "punjab"))


def test_islamabad_gets_federal_wage_pins(monkeypatch):
    assert _pinned(monkeypatch, "federal") == [("Payment of Wages Act 1936 (Federal)", "5"),
                                               ("Payment of Wages Act 1936 (Federal)", "15")]


def test_federal_only_labour_texts_dropped_for_named_provinces():
    from app.ai import territorial_scope
    rows = [{"statute": "Payment of Wages Act 1936 (Federal)"},
            {"statute": "Industrial and Commercial Employment (Standing Orders) Ordinance 1968 (Federal)"},
            {"statute": "Sindh Payment of Wages Act 2015"}, {"statute": "PPC 1860"}]
    for prov in ("punjab", "sindh", "kpk", "balochistan"):
        kept, dropped = territorial_scope.drop_out_of_scope(rows, prov)
        assert dropped == 2 and all("(Federal)" not in r["statute"] for r in kept)
    for prov in ("federal", "unknown", None):
        assert territorial_scope.drop_out_of_scope(rows, prov) == (rows, 0)


def test_long_statute_names_get_distinct_ingest_ids():
    import importlib.util, pathlib
    p = pathlib.Path(__file__).resolve().parents[1] / "scripts" / "ingest_statutes.py"
    spec = importlib.util.spec_from_file_location("ingest_statutes_under_test", p)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    a = mod._slug("Industrial and Commercial Employment (Standing Orders) Ordinance 1968")
    b = mod._slug("Industrial and Commercial Employment (Standing Orders) Ordinance 1968 (Federal)")
    assert a != b and len(a) <= 60 and len(b) <= 60
    assert mod._slug("Payment of Wages Act 1936") == "payment_of_wages_act_1936"


def test_federal_suffix_is_part_of_the_cited_name():
    from app.ai.answer_citations import extract_citations, normalise_statute
    got = extract_citations("Section 5 of the Payment of Wages Act 1936 (Federal) applies.")
    assert [(c.statute, c.section) for c in got] == [("Payment of Wages Act 1936 (Federal)", "5")]
    assert got[0].key[0] == normalise_statute("Payment of Wages Act 1936 (Federal)")
    assert extract_citations("Section 5 of the Payment of Wages Act 1936 applies.")[0].statute == \
        "Payment of Wages Act 1936"


def test_unspecified_province_still_gets_punjab_notice():
    pb = "Under Section 5 of the Payment of Wages Act 1936 wages are due."
    assert "Status of the law:" in statute_status.with_notice(pb, province="unknown")
    assert statute_status.with_notice(pb, province="federal") == pb


def test_punjab_notice_never_added_outside_punjab():
    kp = "Under Section 15 of the Khyber Pakhtunkhwa Payment of Wages Act 2013 you may claim."
    assert statute_status.with_notice(kp) == kp
    for other in ("Sindh Payment of Wages Act 2015", "Balochistan Payment of Wages Act 2021"):
        a = f"Under Section 5 of the {other} wages are due."
        assert statute_status.with_notice(a) == a
    pb = "Under Section 5 of the Payment of Wages Act 1936 wages are due."
    assert statute_status.with_notice(pb, province="sindh") == pb
    assert "Status of the law:" in statute_status.with_notice(pb, province="punjab")


def test_other_provinces_labour_texts_are_work_gated_hubs():
    from app.ai import hub_chunks
    for st in ("Khyber Pakhtunkhwa Payment of Wages Act 2013",
               "Sindh Terms of Employment (Standing Orders) Act 2015",
               "Balochistan Industrial and Commercial Employment (Standing Orders) Act 2021",
               "Sindh Payment of Wages Act 2015", "Balochistan Payment of Wages Act 2021"):
        rows = [{"statute": st, "section_number": "3", "content": "x"}] + [
            {"statute": "Illegal Dispossession Act 2005", "section_number": str(n), "content": "x"} for n in range(1, 10)]
        out, demoted = hub_chunks.demote(rows, "my neighbour occupied my plot")
        assert out[0]["statute"].startswith("Illegal") and demoted
        out, demoted = hub_chunks.demote(rows, "my employer has not paid my salary")
        assert out[0]["statute"] == st and not demoted


def test_finalizer_notice_added_once_when_labour_law_relied_on():
    a = "Under Section 5 of the Payment of Wages Act 1936 wages are due by the 7th day."
    out = statute_status.with_notice(a)
    assert "Status of the law:" in out and out.count("Status of the law:") == 1
    assert statute_status.with_notice(out) == out
    assert statute_status.with_notice("Section 420 PPC applies.") == "Section 420 PPC applies."
    assert "Status of the law:" in statute_status.with_notice(
        "See [1].", [{"statute": "Punjab Labour Code 2026", "section": "293"}])


def test_labour_texts_leave_top_window_for_non_work_stories():
    from app.ai import hub_chunks
    rows = [{"statute": "Punjab Labour Code 2026", "section_number": "433", "content": "x"}] + [
        {"statute": "Illegal Dispossession Act 2005", "section_number": str(n), "content": "x"} for n in range(1, 10)]
    out, demoted = hub_chunks.demote(rows, "my neighbour occupied my plot")
    assert out[0]["statute"].startswith("Illegal") and demoted
    out, demoted = hub_chunks.demote(rows, "my employer has not paid my salary")
    assert out[0]["statute"] == "Punjab Labour Code 2026" and not demoted
