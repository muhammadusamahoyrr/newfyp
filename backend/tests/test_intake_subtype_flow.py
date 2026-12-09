"""The client owns the category; the sub-type form reaches the case (2026-12-08).

Real database writes on the isolated test DB; the classifier and the analysis
are stubbed so the test controls what "the AI thinks".
"""
from __future__ import annotations

import secrets
from datetime import datetime, timezone

import pytest

from app.core.exceptions import AppValidationError
from app.services import case_service, intake_service

pytestmark = pytest.mark.integration

GOOD = {"summary": "A property dispute.", "applicable_laws": [], "recommended_actions": [],
        "risk_level": "medium", "grounded": False, "grounding_status": "stubbed_in_test"}
PROPERTY = {"form_id": "civil.property", "form_version": 1, "answers": {
    "kind": "plot", "location": "Gulshan, Karachi", "possession": "other_side",
    "other_side": "family_member", "papers": ["dont_know"], "wanted": ["possession_back"]}}
KHULA_DRAFT = {"form_id": "family.khula", "form_version": 1, "answers": {"nikah_date": "2019"}}


@pytest.fixture
async def client(app_indexes):
    from app.db.collections import get_cases_col, get_intakes_col, get_users_col
    cid = f"ST-C-{secrets.token_hex(4)}"
    await get_users_col().insert_one({"_id": cid, "role": "client", "is_active": True,
                                      "email": f"{cid}@test.invalid", "full_name": cid,
                                      "province": "sindh", "created_at": datetime.now(timezone.utc)})
    yield cid
    await get_cases_col().delete_many({"client_id": cid})
    await get_intakes_col().delete_many({"client_id": cid})
    await get_users_col().delete_many({"_id": cid})


@pytest.fixture
def ai(monkeypatch):
    state = {"ai_says": "family", "query": None}

    async def classify(description, user_selected):
        return state["ai_says"], state["ai_says"] != user_selected

    async def run_ai(**kw):
        state["query"] = kw["query"]
        state["case_type"] = kw["case_type"]
        return dict(GOOD)

    monkeypatch.setattr(intake_service, "_ai_classify_case_type", classify)
    monkeypatch.setattr(intake_service, "_run_intake_ai", run_ai)
    return state


def _step2(**over):
    base = {"case_type": "civil", "urgency": "medium", "category_source": "user",
            "subtype": "property", "form": PROPERTY, "city": "Karachi East"}
    return {**base, **over}


async def _fill(cid, step2, docs=None):
    token = (await intake_service.start_intake(cid))["session_token"]
    await intake_service.save_step(token, 1, {"province": "sindh", "party_role": "plaintiff"}, cid)
    await intake_service.save_step(token, 2, step2, cid)
    await intake_service.save_step(token, 3, {"incident_description":
                                              "After my father died my brothers took the house and plot."}, cid)
    await intake_service.save_step(token, 4, {"has_evidence": False, **({"document_answers": docs} if docs else {})}, cid)
    await intake_service.save_step(token, 5, {"desired_outcome": "My share"}, cid)
    return token


async def _case(case_id):
    from app.db.collections import get_cases_col
    return await get_cases_col().find_one({"_id": case_id})


async def test_the_ai_cannot_change_a_category_the_client_chose(client, ai):
    token = await _fill(client, _step2(), docs={"ownership_papers": "no", "fard": "unsure", "cnic": "have"})
    out = await intake_service.convert_to_case(token, client)
    assert out["ai_case_type"] == "civil" and out["type_was_corrected"] is False
    case = await _case(out["case_id"])
    assert case["case_type"] == "civil" and case["category_source"] == "user"
    assert case["user_selected_category"] == "civil"
    assert case["ai_suggested_category"] == "family", "the AI's view should be kept as a note"
    assert case["subtype"] == "property"
    assert case["intake_form"]["form_id"] == "civil.property"
    assert case["intake_form"]["answers"]["location"] == "Gulshan, Karachi"
    assert case["papers_readiness"]["basis"] == "papers_only"
    assert ai["case_type"] == "civil"


async def test_form_answers_reach_the_analysis_and_dont_know_is_named_unknown(client, ai):
    token = await _fill(client, _step2())
    await intake_service.convert_to_case(token, client)
    q = ai["query"]
    assert "Where is it?: Gulshan, Karachi" in q
    assert "Unknown to the client" in q and "Which papers do you have?" in q


async def test_missing_documents_are_told_to_the_analysis(client, ai):
    token = await _fill(client, _step2(), docs={"ownership_papers": "no", "cnic": "have"})
    await intake_service.convert_to_case(token, client)
    assert "do NOT have" in ai["query"] and "Registry / sale deed" in ai["query"]


async def test_drafts_are_kept_but_never_sent(client, ai):
    token = await _fill(client, _step2(form_drafts={"family.khula": KHULA_DRAFT}))
    detail = await intake_service.get_intake(token, client)
    assert detail["steps"]["2"]["form_drafts"]["family.khula"]["answers"] == {"nikah_date": "2019"}
    out = await intake_service.convert_to_case(token, client)
    case = await _case(out["case_id"])
    assert "2019" not in ai["query"], "a draft from another sub-type reached the analysis"
    assert case["intake_form"]["form_id"] == "civil.property"


async def test_a_mismatched_form_is_refused_at_save(client, ai):
    token = (await intake_service.start_intake(client))["session_token"]
    await intake_service.save_step(token, 1, {"province": "sindh"}, client)
    with pytest.raises(AppValidationError, match="does not match"):
        await intake_service.save_step(token, 2, _step2(form={**KHULA_DRAFT,
                                                              "answers": {"nikah_date": "2019"}}), client)
    with pytest.raises(AppValidationError, match="does not belong"):
        await intake_service.save_step(token, 2, _step2(subtype="khula"), client)


async def test_document_answers_are_checked_against_the_saved_subtype(client, ai):
    token = (await intake_service.start_intake(client))["session_token"]
    await intake_service.save_step(token, 1, {"province": "sindh"}, client)
    await intake_service.save_step(token, 2, _step2(), client)
    with pytest.raises(AppValidationError, match="Unknown document"):
        await intake_service.save_step(token, 4, {"document_answers": {"nikah_nama": "have"}}, client)


async def test_old_intakes_without_category_source_keep_the_old_rule(client, ai):
    token = await _fill(client, {"case_type": "civil", "urgency": "medium"})
    out = await intake_service.convert_to_case(token, client)
    assert out["ai_case_type"] == "family" and out["type_was_corrected"] is True


async def test_not_sure_keeps_the_general_answers_under_the_ai_category(client, ai):
    general = {"form_id": "general", "form_version": 1, "answers": {
        "started_when": "3 months", "against_whom": "person", "deadline": "no", "wanted_text": "my share"}}
    token = await _fill(client, _step2(category_source="ai", subtype="other", form=general))
    out = await intake_service.convert_to_case(token, client)
    case = await _case(out["case_id"])
    assert case["case_type"] == "family" and case["subtype"] == "other"
    assert case["intake_form"]["answers"]["wanted_text"] == "my share"


async def test_confirm_records_the_confirmed_category(client, ai):
    token = await _fill(client, _step2())
    out = await intake_service.convert_to_case(token, client)
    await case_service.confirm_case(out["case_id"], client)
    case = await _case(out["case_id"])
    assert case["confirmed_category"] == "civil" and case["subtype"] == "property"


async def test_changing_category_at_confirm_drops_the_old_subtype(client, ai):
    token = await _fill(client, _step2())
    out = await intake_service.convert_to_case(token, client)
    await case_service.confirm_case(out["case_id"], client, case_type="family")
    case = await _case(out["case_id"])
    assert case["confirmed_category"] == "family"
    assert case["subtype"] is None and case["intake_form"] is None


async def test_category_check_only_suggests_when_the_model_agrees(client, monkeypatch):
    token = (await intake_service.start_intake(client))["session_token"]
    await intake_service.save_step(token, 1, {"province": "sindh"}, client)
    await intake_service.save_step(token, 2, _step2(case_type="family", subtype="other",
                                                    form={"form_id": "general", "form_version": 1, "answers": {
                                                        "started_when": "x", "against_whom": "person",
                                                        "deadline": "no", "wanted_text": "y"}}), client)
    replies = {"text": '{"fits": false, "category": "civil", "subtype": "property"}'}

    class FakeLLM:
        def invoke(self, messages):
            return type("R", (), {"content": replies["text"]})()

    import app.ai.llm as llm_mod
    monkeypatch.setattr(llm_mod, "get_fast_llm", lambda **k: FakeLLM())
    story = "My neighbour built a wall on my plot and took possession of the property land."
    out = await intake_service.check_category(token, client, story)
    assert out["suggestion"]["category"] == "civil" and out["suggestion"]["subtype"] == "property"
    replies["text"] = '{"fits": true}'
    assert (await intake_service.check_category(token, client, story))["suggestion"] is None
    replies["text"] = "garbage"
    assert (await intake_service.check_category(token, client, story))["suggestion"] is None
    # Nothing in the story points elsewhere: the model is not even asked.
    replies["text"] = '{"fits": false, "category": "civil"}'
    assert (await intake_service.check_category(token, client, "We argue a lot at home about small things."))["suggestion"] is None


# ── a file attached for a checklist item keeps that link (2026-12-08) ──────

class _Upload:
    def __init__(self, content=b"%PDF-1.4\n" + b"0" * 2000, filename="registry.pdf"):
        import io
        self._buf, self.filename, self.content_type = io.BytesIO(content), filename, "application/pdf"

    async def read(self, size: int = -1) -> bytes:
        return self._buf.read(size if size and size > 0 else None)


async def _property_intake(client):
    token = (await intake_service.start_intake(client))["session_token"]
    await intake_service.save_step(token, 1, {"province": "sindh"}, client)
    await intake_service.save_step(token, 2, _step2(), client)
    return token


async def test_a_file_attached_for_a_document_keeps_its_link_after_reload(client, ai):
    token = await _property_intake(client)
    up = await intake_service.upload_evidence(token, client, _Upload(), doc_id="ownership_papers")
    assert up["doc_id"] == "ownership_papers"
    detail = await intake_service.get_intake(token, client)
    files = {f["file_id"]: f for f in detail["evidence_files"]}
    assert files[up["file_id"]]["doc_id"] == "ownership_papers", "the link was lost on reload"
    plain = await intake_service.upload_evidence(token, client, _Upload(filename="other.pdf"))
    assert "doc_id" not in plain
    await intake_service.delete_evidence_file(token, client, up["file_id"])
    await intake_service.delete_evidence_file(token, client, plain["file_id"])


async def test_a_document_not_on_the_list_or_the_cnic_cannot_be_attached(client, ai):
    token = await _property_intake(client)
    with pytest.raises(AppValidationError, match="not on this case"):
        await intake_service.upload_evidence(token, client, _Upload(), doc_id="nikah_nama")
    with pytest.raises(AppValidationError, match="not uploaded"):
        await intake_service.upload_evidence(token, client, _Upload(), doc_id="cnic")
    detail = await intake_service.get_intake(token, client)
    assert detail["evidence_files"] == [], "a refused upload left a file behind"


async def test_a_linked_file_remembers_its_subtype_and_can_become_general_evidence(client, ai):
    token = await _property_intake(client)
    up = await intake_service.upload_evidence(token, client, _Upload(), doc_id="ownership_papers")
    assert up["doc_for"] == "civil.property"
    detail = await intake_service.get_intake(token, client)
    assert detail["evidence_files"][0]["doc_for"] == "civil.property"
    await intake_service.unlink_evidence_document(token, client, up["file_id"])
    detail = await intake_service.get_intake(token, client)
    f = detail["evidence_files"][0]
    assert f["file_id"] == up["file_id"], "keeping it as general evidence removed the file"
    assert f.get("doc_id") is None and f.get("doc_for") is None
    await intake_service.delete_evidence_file(token, client, up["file_id"])
