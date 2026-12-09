from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, model_validator

from app.core.constants import SPECIALIZATION_PATTERN, CaseStatus, Province, UserRole


class KYCAction(BaseModel):
    approved: bool
    rejection_reason: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _reason_for_rejection(self):
        # A lawyer told "Reason: Not specified" cannot fix anything. The
        # reason is shown to them in-app and by email.
        if not self.approved and len((self.rejection_reason or "").strip()) < 5:
            raise ValueError("Give the lawyer a reason for the rejection (at least 5 characters).")
        return self


class AnalyticsOverview(BaseModel):
    total_users: int
    users_by_role: dict[str, int]
    total_cases: int
    cases_by_type: dict[str, int]
    cases_by_status: dict[str, int]
    pending_kyc: int
    total_agreements: int
    total_documents: int


class AdminUserUpdate(BaseModel):
    # Same bounds as a user's own name (2026-12-08): an admin could save an
    # empty or 5,000-character name.
    full_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)] | None = None
    role: UserRole | None = None
    is_active: bool | None = None
    # Only read when this edit PROMOTES someone to admin: the same written
    # reason and acknowledgement the Add-a-user form asks for (enforced in
    # admin_service.update_user, so no client can skip them). Never stored on
    # the user; the reason goes to the audit log.
    reason: str | None = Field(default=None, max_length=500)
    confirm_access: bool | None = None


class AdminUserCreate(BaseModel):
    """No password: the new user sets their own from an emailed link, so no
    admin ever knows another person's password.

    Everything past name/email/role is optional for the service, but the
    form's rules are enforced here: a lawyer needs a bar number and at least
    one practice area (the same minimum the lawyer's own onboarding asks
    for), and a new admin needs a written reason and an explicit
    acknowledgement, both kept in the audit log. Saving a bar number does
    NOT verify anyone: KYC still waits for the lawyer's documents."""
    full_name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    role: UserRole = UserRole.CLIENT
    phone: str | None = Field(default=None, max_length=20, pattern=r"^\+?[0-9 \-]{7,20}$")
    province: Province | None = None
    # Lawyer only
    bar_number: str | None = Field(
        default=None, min_length=4, max_length=64,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9\-/ .]*[A-Za-z0-9]$")
    specializations: list[Annotated[str, Field(pattern=SPECIALIZATION_PATTERN)]] = Field(
        default_factory=list, max_length=10)
    experience_years: int | None = Field(default=None, ge=0, le=70)
    city: str | None = Field(default=None, max_length=80)
    address: str | None = Field(default=None, max_length=200)
    hourly_rate: int | None = Field(default=None, ge=0, le=10_000_000)
    bio: str | None = Field(default=None, max_length=1000)
    # Client only: how they reached us, and a note only admins see.
    source: Literal["office", "phone", "referral", "cannot_sign_up", "other"] | None = None
    note: str | None = Field(default=None, max_length=500)
    # Admin only
    reason: str | None = Field(default=None, max_length=500)
    confirm_access: bool = False

    @model_validator(mode="after")
    def _role_rules(self):
        if self.role == UserRole.LAWYER:
            if not self.bar_number:
                raise ValueError("A lawyer needs a bar license number.")
            if not self.specializations:
                raise ValueError("Pick at least one practice area for the lawyer.")
        if self.role == UserRole.ADMIN:
            if len((self.reason or "").strip()) < 10:
                raise ValueError("Say why this person needs admin access (at least 10 characters).")
            if not self.confirm_access:
                raise ValueError("Confirm that this person may see all users, cases and documents.")
        return self


class CaseEnd(BaseModel):
    """The ONE status change an admin may make: ending a case that the
    parties cannot (abuse, abandonment, a dispute decision). The reason is
    recorded and sent to both parties."""
    status: Literal["closed", "dismissed"]
    reason: str = Field(min_length=10, max_length=500)


class AdminCaseRow(BaseModel):
    """What the admin case list shows: who, what kind, which state, when.
    Deliberately NOT the client's description, facts, AI summary, documents or
    hearings: a lawyer-client matter is confidential, and overseeing the
    platform does not need its contents."""
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(alias="_id")
    case_number: str | None = None
    title: str | None = None
    case_type: str | None = None
    status: str | None = None
    province: str | None = None
    client_id: str | None = None
    client_name: str | None = None
    lawyer_id: str | None = None
    lawyer_name: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    closed_at: datetime | None = None


class LawyerMonitoringItem(BaseModel):
    """One row of the admin lawyer-monitoring table. The service builds this as
    an explicit flat allowlist (no raw user doc), so no embedding/hash can leak;
    ``specializations`` is ``list[str]`` (not the enum) to tolerate free-text."""
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(alias="_id")
    full_name: str | None = None
    email: str | None = None
    bar_number: str | None = None
    specializations: list[str] = Field(default_factory=list)
    kyc_verified: bool = False
    rating: float = 0.0
    total_reviews: int = 0
    experience_years: int = 0
    active_cases: int = 0
    completed_cases: int = 0
    is_active: bool = False
    # verified | waiting | rejected | not_submitted | closed (see admin_service._kyc_state)
    kyc_state: str = "not_submitted"
