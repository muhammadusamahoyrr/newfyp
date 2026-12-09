from datetime import date, datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.core.constants import Province


class UserProfileResponse(BaseModel):
    """Sanitised user profile returned by /users/me, /users/{id}, and profile
    updates. Top-level fields are whitelisted (defense-in-depth: internal fields
    like password_hash / cnic_encrypted / the specialization embedding are never
    exposed). Scalar types are intentionally loose so a legacy/out-of-enum value
    can't 500 a profile fetch. `lawyer_profile` is a dynamic, wide sub-document
    (bar/specs/address/fees/hours/…) read with dynamic keys by the frontend, so
    it is passed through as a dict rather than a strict model that would silently
    drop fields."""
    id: str = Field(alias="_id")
    role: str
    email: str | None = None
    full_name: str | None = None
    phone: str | None = None
    province: str | None = None
    avatar_url: str | None = None
    is_active: bool = True
    # A deleted (closed, anonymised) account. The admin list shows it as
    # such and offers no actions on it.
    is_closed: bool = False
    # Set only on the admin create-user response: whether the email with the
    # set-your-password link actually went.
    setup_link_sent: bool | None = None
    # Made by an admin and not yet activated by its owner (no first sign-in).
    activation_pending: bool = False
    # Set only on an admin update: appointments a deactivation cancelled.
    cancelled_appointments: int | None = None
    lawyer_profile: dict | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = {"populate_by_name": True}


# Profile keys that never leave the server in the public directory: KYC files,
# review outcomes and internal markers (all `kyc_*` but the approved badge),
# identity numbers and search embeddings.
def _private_profile_key(key: str) -> bool:
    k = key.lower()
    return ((k.startswith("kyc_") and k != "kyc_verified")
            or "cnic" in k or "embedding" in k or k.endswith("_hash") or k in ("documents",))


class LawyerDirectoryEntry(UserProfileResponse):
    """A lawyer as any signed-in user sees them in the directory (2026-12-08).

    The directory used to send every lawyer's email and phone number, and the
    whole stored profile (KYC file records, a rejection reason) to every
    client. Contact details are shared through the platform once there is an
    appointment or an engagement, not handed out to browse."""
    email: str | None = Field(default=None, exclude=True)
    phone: str | None = Field(default=None, exclude=True)
    # Flows the admin turned off for this lawyer ("appointments", "documents",
    # "cases"): the client's buttons for them are disabled (2026-12-08).
    modules_off: list[str] = []

    @field_validator("lawyer_profile")
    @classmethod
    def _public_profile(cls, v: dict | None) -> dict | None:
        if not v:
            return v
        return {k: val for k, val in v.items() if not _private_profile_key(k)}


class MyProfileResponse(UserProfileResponse):
    """The signed-in user's OWN profile (/users/me only). Date of birth and
    gender are personal: they are not on UserProfileResponse, which the public
    lawyer directory and the admin lists also return (Module 1, 2026-12-05)."""
    date_of_birth: str | None = None     # YYYY-MM-DD
    gender: str | None = None


class MessageResponse(BaseModel):
    message: str


Gender = Literal["male", "female", "other", "prefer_not_to_say"]


class UserUpdate(BaseModel):
    # Capped (2026-12-08): a 3,000-character name was accepted and then
    # printed on every PDF, notice and list that shows the account.
    full_name: str | None = Field(default=None, min_length=2, max_length=100)
    phone: str | None = None
    province: Province | None = None
    date_of_birth: date | None = None
    gender: Gender | None = None

    @field_validator("date_of_birth")
    @classmethod
    def _real_birth_date(cls, v: date | None) -> date | None:
        if v is None:
            return v
        if v > datetime.now(timezone.utc).date():
            raise ValueError("Date of birth cannot be in the future")
        if v < date(1900, 1, 1):
            raise ValueError("Enter a real date of birth")
        return v

    @field_validator("phone")
    @classmethod
    def _pk_phone(cls, v: str | None) -> str | None:
        # Checked and stored as +92... (2026-12-08); any text used to pass.
        # Blank clears it (None).
        from app.utils.validators import normalize_pk_phone
        return normalize_pk_phone(v)


class PasswordChange(BaseModel):
    current_password: str
    new_password: str


class LawyerProfileUpdate(BaseModel):
    # Shape only. This CANNOT establish that the number is real, that it belongs
    # to this person, or that they are in good standing — only the Bar Council
    # can, and nothing in this system talks to one. It rejects blanks and
    # obvious junk so the admin reviewing a KYC request is at least looking at
    # something of the right form. Deliberately permissive on the format itself:
    # enrolment numbers differ by provincial bar, and rejecting a valid lawyer's
    # real number would be a worse failure than accepting a well-formed fake.
    bar_number: str | None = Field(
        None, min_length=4, max_length=64,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9\-/ .]*[A-Za-z0-9]$",
    )
    specializations: list[str] | None = None
    availability: bool | None = None
    bio: str | None = None
    # Same bounds the onboarding wizard and the Profile page enforce: whole
    # years 0-70, and no negative fee.
    experience_years: int | None = Field(None, ge=0, le=70)
    hourly_rate: int | None = Field(None, ge=0)
    address: str | None = None
