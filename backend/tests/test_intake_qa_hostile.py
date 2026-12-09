"""Legal intake, as a hostile QA tester would drive it (2026-12-08).

Wrong, odd and malicious inputs over real HTTP: every one must be refused
with a clear 4xx (never a 500) or accepted safely. Isolated test DB; no model.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timezone

import pytest
from httpx import ASGITransport, AsyncClient

pytestmark = pytest.mark.integration

PROPERTY = {"kind": "plot", "location": "Gulshan", "possession": "other_side",
            "other_side": "family_member", "papers": ["registry"], "wanted": ["possession_back"]}


def _step2(**over):
    base = {"case_type": "civil", "urgency": "medium", "category_source": "user", "subtype": "property",
            "form": {"form_id": "civil.property", "form_version": 1, "answers": dict(PROPERTY)}}
    base.update(over)
    return base


@pytest.fixture
async def world(mongo):
    from app.db.collections import get_cases_col, get_intakes_col, get_users_col
    tag = secrets.token_hex(4)
    cid, other = f"QA-C-{tag}", f"QA-O-{tag}"
    now = datetime.now(timezone.utc)
    await get_users_col().insert_many([
        {"_id": u, "role": "client", "is_active": True, "email": f"{u}@test.invalid",
         "full_name": "QA Client", "province": "punjab", "created_at": now} for u in (cid, other)])
    yield {"cid": cid, "other": other}
    await get_cases_col().delete_many({"client_id": {"$in": [cid, other]}})
    await get_intakes_col().delete_many({"client_id": {"$in": [cid, other]}})
    await get_users_col().delete_many({"_id": {"$in": [cid, other]}})


def _as(user_id):
    from app.dependencies import get_current_user, require_client
    from app.main import app
    who = {"_id": user_id, "role": "client"}
    app.dependency_overrides[require_client] = lambda: who
    app.dependency_overrides[get_current_user] = lambda: who
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test/api/v1")


@pytest.fixture(autouse=True)
def _clear():
    from app.main import app
    yield
    app.dependency_overrides.clear()


async def _new(http):
    r = await http.post("/intake/start")
    assert r.status_code == 200, r.text
    token = r.json()["session_token"]
    r = await http.patch(f"/intake/{token}/step/1", json={"data": {"province": "punjab", "party_role": "plaintiff"}})
    assert r.status_code == 200, r.text
    return token


def _form(form_id="civil.property", version=1, **answers):
    return {"form_id": form_id, "form_version": version, "answers": answers or dict(PROPERTY)}


BAD_STEP2 = [
    ("unknown category", _step2(case_type="banana")),
    ("sub-type from another category", _step2(subtype="khula")),
    ("sub-type with path characters", _step2(subtype="../../etc")),
    ("form of another sub-type", _step2(form=_form("family.khula", 1, nikah_date="2019"))),
    ("stale form version", _step2(form=_form(version=2))),
    ("unknown question", _step2(form=_form(**{**PROPERTY, "cnic": "x"}))),
    ("number instead of text", _step2(form=_form(**{**PROPERTY, "location": 5}))),
    ("null answer", _step2(form=_form(**{**PROPERTY, "location": None}))),
    ("option not offered", _step2(form=_form(**{**PROPERTY, "kind": "castle"}))),
    ("don't know mixed with an answer", _step2(form=_form(**{**PROPERTY, "papers": ["registry", "dont_know"]}))),
    ("text too long", _step2(form=_form(**{**PROPERTY, "location": "x" * 201}))),
    ("CNIC with dashes", _step2(form=_form(**{**PROPERTY, "location": "35202-1234567-1"}))),
    ("CNIC without dashes", _step2(form=_form(**{**PROPERTY, "location": "3520212345671"}))),
    ("whitespace-only required text", _step2(form=_form(**{**PROPERTY, "location": "   "}))),
    ("required answer missing", _step2(form=_form(kind="plot"))),
    ("answers as a list", _step2(form={"form_id": "civil.property", "form_version": 1, "answers": ["plot"]})),
    ("form without a sub-type", _step2(subtype=None)),
    ("unknown category source", _step2(category_source="hacker")),
    ("extra top-level key", {**_step2(), "is_admin": True}),
    ("draft for an unknown sub-type", _step2(form_drafts={"civil.castle": _form()})),
    ("too many drafts", _step2(form_drafts={f"civil.x{i}": _form() for i in range(13)})),
    ("draft with a wrong form", _step2(form_drafts={"family.khula": _form("civil.property", 1)})),
    ("city too long", _step2(city="x" * 81)),
    ("too many answers", _step2(form=_form(**{f"q{i}": "a" for i in range(31)}))),
    ("form_version not a number", _step2(form={"form_id": "civil.property", "form_version": "one", "answers": PROPERTY})),
]


@pytest.mark.parametrize("name,payload", BAD_STEP2, ids=[n for n, _ in BAD_STEP2])
async def test_bad_step2_is_refused_cleanly(world, name, payload):
    async with _as(world["cid"]) as http:
        token = await _new(http)
        r = await http.patch(f"/intake/{token}/step/2", json={"data": payload})
    assert r.status_code in (400, 422), f"{name}: {r.status_code} {r.text[:200]}"
    assert r.status_code != 500


GOOD_STEP2 = [
    ("valid property form", _step2()),
    ("script tag is stored as plain text", _step2(form=_form(**{**PROPERTY, "location": "<script>alert(1)</script>"}))),
    ("Urdu answers", _step2(form=_form(**{**PROPERTY, "location": "گلشن اقبال، کراچی"}))),
    ("don't know everywhere it is allowed", _step2(form=_form(kind="dont_know", location="dont_know", possession="dont_know",
                                                               other_side="dont_know", papers=["dont_know"], wanted=["dont_know"]))),
    ("duplicate multi choices are folded", _step2(form=_form(**{**PROPERTY, "wanted": ["possession_back", "possession_back"]}))),
    ("unsure: general form under the AI category", {"case_type": "family", "category_source": "ai", "subtype": "other",
        "form": {"form_id": "general", "form_version": 1, "answers": {"started_when": "x", "against_whom": "person",
                                                                    "deadline": "no", "wanted_text": "my share"}}}),
    ("legacy step 2 with no form", {"case_type": "civil", "urgency": "high"}),
]


@pytest.mark.parametrize("name,payload", GOOD_STEP2, ids=[n for n, _ in GOOD_STEP2])
async def test_odd_but_valid_step2_is_accepted(world, name, payload):
    async with _as(world["cid"]) as http:
        token = await _new(http)
        r = await http.patch(f"/intake/{token}/step/2", json={"data": payload})
        assert r.status_code == 200, f"{name}: {r.status_code} {r.text[:200]}"
        saved = (await http.get(f"/intake/{token}")).json()["steps"]["2"]
    if name.startswith("duplicate"):
        assert saved["form"]["answers"]["wanted"] == ["possession_back"]


async def test_a_hidden_question_is_dropped_not_stored(world):
    money = {"amount": "PKR 5", "due_when": "Jan", "notice_sent": "no", "purpose": "loan",
             "proof": ["nothing"], "wanted": ["money_back"], "partnership_registered": "yes"}
    async with _as(world["cid"]) as http:
        token = await _new(http)
        r = await http.patch(f"/intake/{token}/step/2", json={"data": _step2(
            subtype="money_owed", form=_form("civil.money_owed", 1, **money))})
        assert r.status_code == 200, r.text
        saved = (await http.get(f"/intake/{token}")).json()["steps"]["2"]["form"]["answers"]
    assert "partnership_registered" not in saved


BAD_STEP4 = [
    ("unknown document", {"document_answers": {"nikah_nama": "have"}}),
    ("unknown state", {"document_answers": {"cnic": "yes"}}),
    ("document hidden by the answers", {"document_answers": {"death_certificate": "have"}}),
    ("too many answers", {"document_answers": {f"d{i}": "have" for i in range(31)}}),
]


@pytest.mark.parametrize("name,payload", BAD_STEP4, ids=[n for n, _ in BAD_STEP4])
async def test_bad_document_answers_are_refused(world, name, payload):
    async with _as(world["cid"]) as http:
        token = await _new(http)
        # occupier, not family member: no inheritance documents on the list
        await http.patch(f"/intake/{token}/step/2", json={"data": _step2(
            form=_form(**{**PROPERTY, "other_side": "occupier"}))})
        r = await http.patch(f"/intake/{token}/step/4", json={"data": payload})
    assert r.status_code in (400, 422), f"{name}: {r.status_code} {r.text[:200]}"


async def test_someone_else_cannot_touch_my_intake(world):
    async with _as(world["cid"]) as http:
        token = await _new(http)
    async with _as(world["other"]) as http:
        r1 = await http.patch(f"/intake/{token}/step/2", json={"data": _step2()})
        r2 = await http.post(f"/intake/{token}/category-check", json={"story": "x" * 40})
        r3 = await http.get(f"/intake/{token}")
    assert {r1.status_code, r2.status_code, r3.status_code} <= {403, 404}


async def test_category_check_bounds(world):
    async with _as(world["cid"]) as http:
        token = await _new(http)
        await http.patch(f"/intake/{token}/step/2", json={"data": _step2()})
        short = await http.post(f"/intake/{token}/category-check", json={"story": "hi"})
        empty = await http.post(f"/intake/{token}/category-check", json={"story": ""})
        huge = await http.post(f"/intake/{token}/category-check", json={"story": "x" * 20001})
        extra = await http.post(f"/intake/{token}/category-check", json={"story": "x" * 30, "force": True})
    assert short.status_code == 200 and short.json()["suggestion"] is None
    assert empty.status_code == 422 and huge.status_code == 422 and extra.status_code == 422


async def test_forms_registry_is_served(world):
    async with _as(world["cid"]) as http:
        r = await http.get("/intake/forms")
    assert r.status_code == 200 and r.json()["forms"]["civil.property"]["version"] == 1


async def test_changing_subtype_does_not_carry_old_document_answers_onto_the_case(world, monkeypatch):
    """Answer documents for Property, then switch to Rent and convert: the case
    must not keep the property documents as if they belonged to rent."""
    from app.services import intake_service

    async def classify(d, u):
        return u, False

    async def run_ai(**kw):
        return {"summary": "s", "applicable_laws": [], "recommended_actions": [], "risk_level": "low",
                "grounded": False, "grounding_status": "stubbed_in_test"}
    monkeypatch.setattr(intake_service, "_ai_classify_case_type", classify)
    monkeypatch.setattr(intake_service, "_run_intake_ai", run_ai)
    rent = {"you_are": "tenant", "property_kind": "house", "written_agreement": "no",
            "problem": ["deposit"], "wanted": ["deposit_back"]}
    async with _as(world["cid"]) as http:
        token = await _new(http)
        await http.patch(f"/intake/{token}/step/2", json={"data": _step2()})
        r = await http.patch(f"/intake/{token}/step/4", json={"data": {"document_answers": {"ownership_papers": "have", "cnic": "have"}}})
        assert r.status_code == 200, r.text
        await http.patch(f"/intake/{token}/step/2", json={"data": _step2(subtype="rent", form=_form("civil.rent", 1, **rent))})
        await http.patch(f"/intake/{token}/step/3", json={"data": {"incident_description": "My landlord kept my deposit after I moved out."}})
        await http.patch(f"/intake/{token}/step/5", json={"data": {"desired_outcome": "Deposit back"}})
        out = await http.post(f"/intake/{token}/convert", json={"language": "en"})
        assert out.status_code == 200, out.text
    from app.db.collections import get_cases_col
    case = await get_cases_col().find_one({"_id": out.json()["case_id"]})
    assert case["subtype"] == "rent"
    assert "ownership_papers" not in (case.get("document_answers") or {}), \
        "a property document answer was carried onto a rent case"


async def test_nothing_can_be_saved_after_conversion(world, monkeypatch):
    from app.services import intake_service

    async def classify(d, u):
        return u, False

    async def run_ai(**kw):
        return {"summary": "s", "applicable_laws": [], "recommended_actions": [], "risk_level": "low",
                "grounded": False, "grounding_status": "stubbed_in_test"}
    monkeypatch.setattr(intake_service, "_ai_classify_case_type", classify)
    monkeypatch.setattr(intake_service, "_run_intake_ai", run_ai)
    async with _as(world["cid"]) as http:
        token = await _new(http)
        await http.patch(f"/intake/{token}/step/2", json={"data": _step2()})
        await http.patch(f"/intake/{token}/step/3", json={"data": {"incident_description": "Brothers took the plot."}})
        await http.patch(f"/intake/{token}/step/5", json={"data": {"desired_outcome": "My share"}})
        await http.post(f"/intake/{token}/convert", json={"language": "en"})
        r = await http.patch(f"/intake/{token}/step/2", json={"data": _step2(subtype="rent")})
    assert r.status_code in (400, 409, 422)


async def test_a_cnic_in_the_city_box_is_refused(world):
    async with _as(world["cid"]) as http:
        token = await _new(http)
        r1 = await http.patch(f"/intake/{token}/step/2", json={"data": _step2(city="35202-1234567-1")})
        r2 = await http.patch(f"/intake/{token}/step/2", json={"data": _step2(last_lived_together="3520212345671", case_type="civil")})
    assert r1.status_code == 422 and r2.status_code == 422


class _Up:
    def __init__(self):
        import io
        self._b, self.filename, self.content_type = io.BytesIO(b"%PDF-1.4\n" + b"0" * 900), "x.pdf", "application/pdf"

    async def read(self, size: int = -1):
        return self._b.read(size if size and size > 0 else None)


async def test_attaching_before_any_category_is_saved_leaves_no_bogus_label(world):
    from app.services import intake_service
    async with _as(world["cid"]) as http:
        token = await _new(http)          # step 1 only: "I'm not sure", no step 2 yet
    up = await intake_service.upload_evidence(token, world["cid"], _Up(), doc_id="any_papers")
    assert up["doc_id"] == "any_papers" and "doc_for" not in up, up
    detail = await intake_service.get_intake(token, world["cid"])
    assert "doc_for" not in detail["evidence_files"][0]
    await intake_service.delete_evidence_file(token, world["cid"], up["file_id"])


INCOMPLETE_CHOICE = [
    ("user category without a sub-type", {"case_type": "civil", "category_source": "user"}),
    ("user category with a sub-type but no form", {"case_type": "civil", "category_source": "user", "subtype": "property"}),
    ("not sure without the general form", {"case_type": "civil", "category_source": "ai", "subtype": "other"}),
    ("not sure under a specific sub-type", {"case_type": "civil", "category_source": "ai", "subtype": "property",
                                            "form": {"form_id": "civil.property", "form_version": 1, "answers": PROPERTY}}),
]


@pytest.mark.parametrize("name,payload", INCOMPLETE_CHOICE, ids=[n for n, _ in INCOMPLETE_CHOICE])
async def test_a_chosen_category_must_arrive_complete(world, name, payload):
    """The server trusts a user-chosen category at conversion, so it must not
    accept one without its sub-type and form (QA finding, 2026-12-08)."""
    async with _as(world["cid"]) as http:
        token = await _new(http)
        r = await http.patch(f"/intake/{token}/step/2", json={"data": payload})
    assert r.status_code == 422, f"{name}: {r.status_code} {r.text[:200]}"
