"""Admin "Add a user" form (2026-12-05): the details it may carry.

- a lawyer needs a bar number and a practice area, like their own onboarding;
- a new admin needs a written reason and an explicit acknowledgement;
- a client needs only name and email;
- the profile details are saved where the app reads them, a bar number does
  not verify the lawyer, and why the account was made goes to the audit log.
"""
import secrets

import pytest
from pydantic import ValidationError

from app.schemas.admin import AdminUserCreate

ADMIN = {"_id": "create-admin", "role": "admin"}


def _email() -> str:
    return f"cu-{secrets.token_hex(4)}@example.com"


def test_a_lawyer_needs_a_bar_number_and_a_practice_area():
    with pytest.raises(ValidationError, match="bar license"):
        AdminUserCreate(full_name="A", email=_email(), role="lawyer", specializations=["civil"])
    with pytest.raises(ValidationError, match="practice area"):
        AdminUserCreate(full_name="A", email=_email(), role="lawyer", bar_number="PBC/1234/2019")
    with pytest.raises(ValidationError):
        AdminUserCreate(full_name="A", email=_email(), role="lawyer", bar_number="PBC/1234/2019",
                        specializations=["astrology"])
    ok = AdminUserCreate(full_name="A", email=_email(), role="lawyer", bar_number="PBC/1234/2019",
                         specializations=["civil"])
    assert ok.specializations == ["civil"]


def test_a_new_admin_needs_a_reason_and_an_acknowledgement():
    with pytest.raises(ValidationError, match="admin access"):
        AdminUserCreate(full_name="A", email=_email(), role="admin", reason="short", confirm_access=True)
    with pytest.raises(ValidationError, match="Confirm"):
        AdminUserCreate(full_name="A", email=_email(), role="admin", reason="Reviews KYC requests daily")
    AdminUserCreate(full_name="A", email=_email(), role="admin", reason="Reviews KYC requests daily",
                    confirm_access=True)


def test_a_client_needs_only_name_and_email():
    c = AdminUserCreate(full_name="A", email=_email(), role="client")
    assert c.phone is None and c.source is None
    with pytest.raises(ValidationError):
        AdminUserCreate(full_name="A", email=_email(), role="client", source="facebook")


@pytest.mark.integration
async def test_details_are_saved_and_the_reason_goes_to_the_audit_log(mongo, monkeypatch):
    from app.db.collections import get_admin_audit_col, get_users_col
    from app.services import admin_service, auth_service

    async def fake_link(email):
        return True
    monkeypatch.setattr(auth_service, "issue_reset_link", fake_link)

    body = AdminUserCreate(full_name="Adv. Test Person", email=_email(), role="lawyer",
                           phone="+92 300 1234567", province="punjab", bar_number="PBC/1234/2019",
                           specializations=["civil", "family"], experience_years=6, city="Lahore",
                           address="14 Fane Road", hourly_rate=5000, bio="First meeting reviews documents.")
    details = body.model_dump(exclude={"full_name", "email", "role", "confirm_access"}, exclude_none=True)
    out = await admin_service.create_user(body.full_name, str(body.email), body.role, actor=ADMIN, details=details)
    try:
        u = await get_users_col().find_one({"_id": out["_id"]})
        lp = u["lawyer_profile"]
        assert u["phone"] == "+92 300 1234567" and u["province"] == "punjab"
        assert lp["bar_number"] == "PBC/1234/2019" and lp["specializations"] == ["civil", "family"]
        assert lp["experience_years"] == 6 and lp["hourly_rate"] == 5000
        assert lp["address"] == "14 Fane Road, Lahore"
        assert lp["bio"] == "First meeting reviews documents."
        # A bar number typed by an admin verifies nobody: the KYC state is
        # exactly what a self sign-up gets under the current policy.
        from app.services.auth_service import initial_kyc_fields
        for k, v in initial_kyc_fields().items():
            assert lp.get(k) == v, k
        assert "kyc_documents" not in lp
    finally:
        await get_users_col().delete_one({"_id": out["_id"]})

    admin_body = AdminUserCreate(full_name="New Admin", email=_email(), role="admin",
                                 reason="Will review KYC requests", confirm_access=True)
    d2 = admin_body.model_dump(exclude={"full_name", "email", "role", "confirm_access"}, exclude_none=True)
    out2 = await admin_service.create_user(admin_body.full_name, str(admin_body.email), admin_body.role,
                                           actor=ADMIN, details=d2)
    try:
        u2 = await get_users_col().find_one({"_id": out2["_id"]})
        assert u2["lawyer_profile"] is None
        entry = await get_admin_audit_col().find_one({"action": "user.created", "target_id": out2["_id"]})
        assert entry is not None
        detail = entry.get("detail") or entry.get("details") or {}
        assert detail.get("reason") == "Will review KYC requests"
    finally:
        await get_users_col().delete_one({"_id": out2["_id"]})
        await get_admin_audit_col().delete_many({"target_id": out2["_id"]})
