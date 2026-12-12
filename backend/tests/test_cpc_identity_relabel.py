"""CPC Order rules from the base index get their real identity (2026-12-11)."""
from app.ai import cpc_identity as ci

IDENT = {"statutes_cpc_1908_1672": ("order_rule", "Order XXXVI Rule 3", ""),
         "statutes_cpc_1908_0016": ("section", "16", "16"),
         "statutes_cpc_1908_0099": ("section", "20", "20")}


def setup_function():
    ci.set_map(dict(IDENT))


def teardown_function():
    ci.set_map(None)


def test_order_rule_loses_its_fake_section_number():
    c = {"statute": "CPC 1908", "section_number": "3", "chunk_id": "statutes_cpc_1908_1672", "content": "3. Agreement..."}
    out = ci.relabel([c])[0]
    assert out["section_number"] == ""
    assert out["provision_kind"] == "order_rule"
    assert out["provision_label"] == "Order XXXVI Rule 3"
    assert c["section_number"] == "3"            # the caller's copy is untouched


def test_real_section_is_unchanged_and_wrong_number_corrected():
    a = {"statute": "CPC 1908", "section_number": "16", "chunk_id": "statutes_cpc_1908_0016"}
    b = {"statute": "CPC 1908", "section_number": "2", "chunk_id": "statutes_cpc_1908_0099"}
    out = ci.relabel([a, b])
    assert out[0] is a
    assert out[1]["section_number"] == "20"


def test_other_statutes_and_unknown_ids_pass_through():
    ppc = {"statute": "PPC 1860", "section_number": "420", "chunk_id": "statutes_cpc_1908_1672"}
    unknown = {"statute": "CPC 1908", "section_number": "9", "chunk_id": "nope"}
    assert ci.relabel([ppc, unknown]) == [ppc, unknown]


def test_index_unavailable_fails_open(monkeypatch):
    ci.set_map(None)
    def boom():
        raise RuntimeError("no chroma")
    monkeypatch.setattr("app.db.chroma.get_chroma", boom)
    c = {"statute": "CPC 1908", "section_number": "3", "chunk_id": "statutes_cpc_1908_1672"}
    assert ci.relabel([c]) == [c]


def test_generation_prompt_shows_the_order_rule():
    from app.ai.nodes.generation_node import _format_statutes
    text = _format_statutes([{"kind": "statute", "id": "1", "statute": "CPC 1908", "section": "",
                              "label": "Order XXXVI Rule 3", "content": "3. Agreement..."}])
    assert "CPC 1908 — Order XXXVI Rule 3" in text and "Section 3" not in text
