"""Sub-type short forms: the registry, validation, documents and readiness (2026-12-08).

Pure tests: no database, no model.
"""
from __future__ import annotations

import pytest

from app.ai.intake_understanding import build_understanding, ledger_sections, retrieval_text
from app.services import intake_forms as F

KHULA_OK = {"nikah_date": "March 2019", "living_together": "separated", "children": "yes",
            "children_ages": "4 and 2", "wanted": ["end_marriage", "maintenance"]}
PROPERTY_OK = {"kind": "plot", "location": "Gulshan, Karachi", "possession": "other_side",
               "other_side": "family_member", "papers": ["registry"], "wanted": ["possession_back"]}


def test_every_subtype_points_at_a_registered_form_with_documents():
    for cat in F.CATEGORIES:
        ids = [s["id"] for s in cat["subtypes"]]
        assert len(ids) == len(set(ids)), f"duplicate sub-type in {cat['id']}"
        assert "other" in ids, f"{cat['id']} has no 'Something else'"
        for s in cat["subtypes"]:
            assert s["form_id"] in F.FORMS, s
            assert s["form_id"] in F.DOCUMENTS or s["form_id"] == "general", s


def test_every_field_and_document_has_english_and_urdu_labels():
    for form in F.FORMS.values():
        for f in form["fields"]:
            assert f["label"]["en"] and f["label"]["ur"], f["id"]
            for o in f["options"]:
                assert o["label"]["en"] and o["label"]["ur"], (f["id"], o["id"])
    for items in F.DOCUMENTS.values():
        for d in items:
            assert d["label"]["en"] and d["label"]["ur"] and d["why"]["en"] and d["why"]["ur"], d["id"]


def test_show_if_refers_to_real_fields_and_options():
    for key, form in F.FORMS.items():
        by_id = {f["id"]: f for f in form["fields"]}
        conds = [f["show_if"] for f in form["fields"] if f.get("show_if")]
        conds += [d["show_if"] for d in F.DOCUMENTS.get(key, []) if d.get("show_if")]
        for c in conds:
            for one in (c if isinstance(c, list) else [c]):
                field = by_id.get(one["field"])
                assert field, (key, one)
                ids = {o["id"] for o in field["options"]}
                assert set(one["any"]) <= ids, (key, one)


def test_valid_answers_pass_and_come_back_clean():
    out = F.validate_answers("family", "khula", "family.khula", 1, {**KHULA_OK, "nikah_date": "  March 2019 "})
    assert out["nikah_date"] == "March 2019"
    assert out["wanted"] == ["end_marriage", "maintenance"]


def test_a_family_form_is_refused_under_a_property_subtype():
    with pytest.raises(F.FormError, match="does not match"):
        F.validate_answers("civil", "property", "family.khula", 1, KHULA_OK)


def test_a_subtype_from_another_category_is_refused():
    with pytest.raises(F.FormError, match="does not belong"):
        F.validate_answers("criminal", "khula", "family.khula", 1, KHULA_OK)


def test_a_stale_form_version_is_refused():
    with pytest.raises(F.FormError, match="does not match"):
        F.validate_answers("family", "khula", "family.khula", 2, KHULA_OK)


def test_unknown_questions_and_options_are_refused():
    with pytest.raises(F.FormError, match="Unknown question"):
        F.validate_answers("civil", "property", "civil.property", 1, {**PROPERTY_OK, "cnic": "x"})
    with pytest.raises(F.FormError, match="not one of its choices"):
        F.validate_answers("civil", "property", "civil.property", 1, {**PROPERTY_OK, "kind": "castle"})


def test_missing_required_answer_is_refused_but_drafts_may_be_partial():
    partial = {"kind": "plot"}
    with pytest.raises(F.FormError, match="Please answer"):
        F.validate_answers("civil", "property", "civil.property", 1, partial)
    assert F.validate_answers("civil", "property", "civil.property", 1, partial, partial=True) == partial


def test_dont_know_counts_as_an_answer_but_not_mixed_with_one():
    ans = {**PROPERTY_OK, "papers": [F.DONT_KNOW], "possession": F.DONT_KNOW}
    assert F.validate_answers("civil", "property", "civil.property", 1, ans)["possession"] == F.DONT_KNOW
    with pytest.raises(F.FormError, match="both"):
        F.validate_answers("civil", "property", "civil.property", 1, {**PROPERTY_OK, "papers": ["registry", F.DONT_KNOW]})


def test_hidden_questions_are_dropped_not_stored():
    ans = {**KHULA_OK, "children": "no"}  # children_ages is hidden now
    out = F.validate_answers("family", "khula", "family.khula", 1, ans)
    assert "children_ages" not in out


def test_business_questions_only_when_business_is_chosen():
    base = {"amount": "PKR 5", "due_when": "Jan", "notice_sent": "no", "proof": ["nothing"],
            "wanted": ["money_back"]}
    loan = F.validate_answers("civil", "money_owed", "civil.money_owed", 1,
                              {**base, "purpose": "loan", "partnership_registered": "yes"})
    assert "partnership_registered" not in loan
    with pytest.raises(F.FormError, match="partnership_registered"):
        F.validate_answers("civil", "money_owed", "civil.money_owed", 1, {**base, "purpose": "business"})


def test_a_cnic_number_in_free_text_is_refused():
    with pytest.raises(F.FormError, match="CNIC"):
        F.validate_answers("civil", "property", "civil.property", 1,
                           {**PROPERTY_OK, "location": "35202-1234567-1 house"})


def test_documents_follow_the_answers():
    with_kids = {d["id"] for d in F.documents_for("family", "khula", KHULA_OK)}
    assert "children_bform" in with_kids
    no_kids = {d["id"] for d in F.documents_for("family", "khula", {**KHULA_OK, "children": "no"})}
    assert "children_bform" not in no_kids
    inherited = {d["id"] for d in F.documents_for("civil", "property", PROPERTY_OK)}
    assert {"death_certificate", "heirs_list"} <= inherited
    bought = {d["id"] for d in F.documents_for("civil", "property", {**PROPERTY_OK, "other_side": "occupier"})}
    assert "death_certificate" not in bought


def test_the_cnic_is_never_an_upload():
    for items in F.DOCUMENTS.values():
        for d in items:
            if d["id"] == "cnic":
                assert d["upload"] is False


def test_document_answers_must_belong_to_the_list():
    assert F.clean_document_answers("family", "khula", KHULA_OK, {"nikah_nama": "have"}) == {"nikah_nama": "have"}
    with pytest.raises(F.FormError, match="Unknown document"):
        F.clean_document_answers("family", "khula", {**KHULA_OK, "children": "no"}, {"children_bform": "no"})
    with pytest.raises(F.FormError, match="have, no or unsure"):
        F.clean_document_answers("family", "khula", KHULA_OK, {"nikah_nama": "maybe"})


def test_readiness_counts_papers_only():
    docs = {"nikah_nama": "have", "cnic": "have", "husband_address": "have", "children_bform": "no",
            "separation_proof": "unsure"}
    r = F.papers_readiness("family", "khula", KHULA_OK, docs)
    assert r["level"] == "partly_ready" and (r["usual_have"], r["usual_total"]) == (3, 4)
    assert r["missing"] == ["children_bform"] and "separation_proof" in r["to_check"]
    assert r["basis"] == "papers_only"
    assert F.papers_readiness("family", "khula", KHULA_OK, {})["level"] == "not_started"
    all_have = {k: "have" for k in ("nikah_nama", "cnic", "husband_address", "children_bform")}
    assert F.papers_readiness("family", "khula", KHULA_OK, all_have)["level"] == "ready"
    one = {"nikah_nama": "have", "cnic": "no", "husband_address": "no", "children_bform": "no"}
    assert F.papers_readiness("family", "khula", KHULA_OK, one)["level"] == "needs_documents"


def test_form_answers_enter_the_ledger_with_their_question_ids():
    ans = {**PROPERTY_OK, "papers": [F.DONT_KNOW]}
    facts = F.form_facts("civil", "property", ans)
    ids = {f["question_id"] for f in facts}
    assert "form:civil.property:location" in ids
    u = build_understanding(story="My brothers took the plot.", form_facts=facts)
    stated = {a["question_id"]: a["answer"] for a in u["form_answers"]}
    assert stated["form:civil.property:kind"] == "Plot"
    assert any(x["question_id"] == "form:civil.property:papers" for x in u["unknown_facts"])
    text = "\n".join(ledger_sections(u))
    assert "Where is it?: Gulshan, Karachi" in text
    assert "Which papers do you have?" in text  # named as unknown, not guessed


def test_choice_labels_never_reach_retrieval_only_free_text_does():
    ans = {"amount": "PKR 850,000", "due_when": "January", "notice_sent": "no", "purpose": "loan",
           "proof": ["nothing"], "wanted": ["money_back"]}
    u = build_understanding(story="He borrowed money.",
                            form_facts=F.form_facts("civil", "money_owed", ans))
    rt = retrieval_text(u)
    assert "PKR 850,000" in rt
    assert "Legal notice" not in rt and "legal notice" not in rt


def test_registry_is_serialisable():
    import json
    json.dumps(F.registry())


# ── lawyer matching: the sub-type is an ordering signal, never a filter ─────

def test_subtype_moves_a_listing_lawyer_up_and_says_why():
    from app.services.lawyer_service import _apply_subtype_signal
    prop = {"lawyer_profile": {"specializations": ["Civil", "Property"]}}
    general = {"lawyer_profile": {"specializations": ["Civil"]}}
    s1, r1 = _apply_subtype_signal(prop, "property", 0.6, "Same province")
    s2, r2 = _apply_subtype_signal(general, "property", 0.6, "Same province")
    assert s1 > s2 and r1.startswith("Lists property")
    assert (s2, r2) == (0.6, "Same province"), "a general lawyer keeps their score and reason"
    assert _apply_subtype_signal(prop, None, 0.6, "x") == (0.6, "x")
    assert _apply_subtype_signal(prop, "property", 0.99, "x")[0] == 1.0


def test_every_subtype_with_a_form_has_a_matching_signal():
    from app.services.lawyer_service import _SUBTYPE_TERMS
    for cat in F.CATEGORIES:
        for s in cat["subtypes"]:
            if s["id"] != "other":
                assert s["id"] in _SUBTYPE_TERMS, s["id"]


def test_frontend_fixture_matches_the_registry():
    """frontend/tests/fixtures/intake_forms_registry.json is the browser tests'
    copy of this registry. Regenerate it when the forms change:
        python -c "import json; from app.services.intake_forms import registry; json.dump(registry(), open('../frontend/tests/fixtures/intake_forms_registry.json','w',encoding='utf-8'), ensure_ascii=False, indent=1)"
    """
    import json
    from pathlib import Path
    path = Path(__file__).resolve().parents[2] / "frontend" / "tests" / "fixtures" / "intake_forms_registry.json"
    if not path.exists():
        pytest.skip("frontend checkout not present")
    assert json.loads(path.read_text(encoding="utf-8")) == json.loads(json.dumps(F.registry())), \
        "the frontend fixture is stale - regenerate it (see docstring)"
