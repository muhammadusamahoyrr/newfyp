from datetime import datetime

from app.core.exceptions import AppValidationError
from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from pydantic import BaseModel, Field

from app.core.rate_limit import limiter

from app.dependencies import get_current_user, require_admin, require_lawyer
from app.schemas.user import (
    LawyerProfileUpdate,
    MessageResponse,
    MyProfileResponse,
    PasswordChange,
    UserProfileResponse,
    UserUpdate,
)
from app.services import kyc_documents, user_service

router = APIRouter(prefix="/users", tags=["users"])


# ── Notification preferences and reminders (Module 7, 2026-12-05) ──────────
class NotificationPrefsIn(BaseModel):
    muted: list[str]


class ReminderIn(BaseModel):
    title: str
    remind_at: datetime
    note: str = ""
    case_id: str | None = None


@router.get("/me/notification-preferences")
async def my_notification_prefs(current_user: dict = Depends(get_current_user)):
    from app.services import notification_prefs
    return await notification_prefs.get_prefs(current_user["_id"])


@router.put("/me/notification-preferences")
async def set_my_notification_prefs(body: NotificationPrefsIn, current_user: dict = Depends(get_current_user)):
    from app.services import notification_prefs
    return await notification_prefs.set_muted(current_user["_id"], body.muted)


@router.get("/me/modules")
async def my_modules(current_user: dict = Depends(get_current_user)):
    """Which sidebar modules are on for this user (admin defaults + overrides)."""
    from app.services import modules
    return {"role": current_user.get("role"), "modules": await modules.for_user(current_user)}


@router.get("/me/chat-usage")
async def my_chat_usage(current_user: dict = Depends(get_current_user)):
    """Today's AI questions against the admin's free daily limit (Module 9)."""
    from app.services import platform_settings
    return await platform_settings.chat_usage(str(current_user["_id"]))


@router.get("/me/reminders")
async def my_reminders(current_user: dict = Depends(get_current_user)):
    from app.services import reminders
    return {"items": await reminders.list_mine(current_user["_id"])}


@router.post("/me/reminders")
async def add_reminder(body: ReminderIn, current_user: dict = Depends(get_current_user)):
    from app.services import reminders
    return await reminders.create(current_user["_id"], current_user["role"], body.title, body.remind_at,
                                  body.note, body.case_id)


@router.delete("/me/reminders/{reminder_id}")
async def cancel_reminder(reminder_id: str, current_user: dict = Depends(get_current_user)):
    from app.services import reminders
    await reminders.cancel(current_user["_id"], reminder_id)
    return {"success": True}


@router.get("/me", response_model=MyProfileResponse)
async def get_me(current_user: dict = Depends(get_current_user)):
    return await user_service.get_profile(current_user["_id"])


def _apply_clears(updates: dict, current: dict, protected: dict[str, str],
                  keep_quiet: set[str] = frozenset()) -> dict:
    """Turn the explicit nulls of a PATCH into real clears (2026-12-08).

    `exclude_none` used to drop every null, so a lawyer who emptied their bio,
    fee or address saw "Profile updated" and got the old value back on reload.
    Now a null CLEARS the field -- except:
      * `protected` fields (what matching or verification depends on): a null
        is refused with the message given, when a value is stored -- the
        caller is told why instead of being silently ignored. When nothing is
        stored yet the null is a no-op (onboarding sends nulls for blanks);
      * `keep_quiet` fields: a null means "not sent" and is dropped.
    An empty list counts as a null for a protected list field.
    """
    out = {}
    for key, value in updates.items():
        empty = value is None or value == []
        if empty and key in protected:
            if current.get(key):
                raise AppValidationError(protected[key])
            continue
        if value is None and key in keep_quiet:
            continue
        out[key] = value
    return out


@router.patch("/me", response_model=MyProfileResponse)
async def update_me(
    body: UserUpdate,
    current_user: dict = Depends(get_current_user),
):
    protected = {}
    if current_user.get("role") == "lawyer":
        protected["province"] = (
            "Choose your province. Clients are matched to lawyers by province "
            "(pick Federal (Islamabad) for a nationwide practice).")
    updates = _apply_clears(body.model_dump(exclude_unset=True), current_user,
                            protected, keep_quiet={"full_name"})
    if "date_of_birth" in updates:      # stored as text: a date, not a moment
        updates["date_of_birth"] = updates["date_of_birth"].isoformat()
    return await user_service.update_profile(current_user["_id"], updates)


@router.patch("/me/password", response_model=MessageResponse)
async def change_password(
    body: PasswordChange,
    current_user: dict = Depends(get_current_user),
):
    await user_service.change_password(current_user["_id"], body.current_password, body.new_password)
    return {"message": "Password updated successfully"}


class AccountClosure(BaseModel):
    # Required. Closure is irreversible and is precisely what someone with a
    # borrowed session would do for spite.
    password: str


@router.post("/me/close")
async def close_account(
    body: AccountClosure,
    current_user: dict = Depends(get_current_user),
):
    """Close your own account: revoke access and erase personal details.

    Replaces a UI button that announced "Your account has been deleted" after a
    two-second timer and called nothing at all.

    This does NOT hard-delete. Payments are financial records, provenance is an
    audit trail, and a lawyer's case history evidences obligations to clients who
    did not ask for anything to be erased — so the identifying data is
    overwritten and the skeleton kept, rather than the row removed and every
    reference to it orphaned. Refuses while engagements or payments are still
    live, and says which.
    """
    return await user_service.close_account(current_user["_id"], body.password)


@router.patch("/me/lawyer-profile", response_model=UserProfileResponse)
async def update_lawyer_profile(
    body: LawyerProfileUpdate,
    current_user: dict = Depends(require_lawyer),  # lawyers only — not clients
):
    updates = _apply_clears(
        body.model_dump(exclude_unset=True),
        current_user.get("lawyer_profile") or {},
        {"bar_number": "Your Bar enrolment number can't be removed. Edit it instead "
                       "(a new number is checked again by an admin).",
         "specializations": "Keep at least one practice area. Clients and case "
                            "matching find you by your practice areas."},
        keep_quiet={"availability"},
    )
    return await user_service.update_lawyer_profile(current_user["_id"], updates)


class BarNumberCheck(BaseModel):
    bar_number: str = Field(min_length=1, max_length=64)


@router.post("/me/lawyer-profile/bar-number-check")
@limiter.limit("30/minute")
async def check_bar_number(
    request: Request,
    body: BarNumberCheck,
    current_user: dict = Depends(require_lawyer),
):
    """Is this Bar number free for me? (2026-12-10) Lawyers only, rate-limited.
    Bar numbers are shown on public profiles, so this reveals nothing new."""
    taken = await user_service.bar_number_taken(current_user["_id"], body.bar_number)
    return {"available": not taken,
            "message": None if not taken else "This Bar number is already registered to another lawyer."}


@router.post("/me/kyc/resubmit", response_model=UserProfileResponse)
async def resubmit_kyc(
    current_user: dict = Depends(require_lawyer),  # lawyers only
):
    """Ask for verification to be reviewed again after a rejection.

    Rejection is terminal on its own — otherwise a rejected profile reappears in
    the admin queue forever. This is the only way back to pending, and it is a
    deliberate action rather than a side effect of editing the profile.
    """
    return await user_service.resubmit_kyc(current_user["_id"])


@router.get("/me/kyc/documents")
async def list_my_kyc_documents(current_user: dict = Depends(require_lawyer)):
    """What this lawyer has uploaded for verification, by kind (metadata only)."""
    return await kyc_documents.list_documents(current_user["_id"])


@router.post("/me/kyc/documents")
@limiter.limit("20/minute")
async def upload_my_kyc_document(
    request: Request,
    kind: str = Form(...),
    file: UploadFile = File(...),
    current_user: dict = Depends(require_lawyer),  # lawyers only
):
    """Upload (or replace) one KYC file: `photo`, `bar_certificate`,
    `education` or `professional`. Type is checked from the bytes; 5 MB max."""
    return await kyc_documents.upload(current_user["_id"], kind, file)


# Registered after the /me/* routes so the bare path parameter cannot swallow
# them.
@router.get("/{user_id}", response_model=UserProfileResponse)
async def get_user(
    user_id: str,
    current_user: dict = Depends(require_admin),  # admin-only: was leaking any user's contact info
):
    # Clients/lawyers view each other through the public /lawyers/{id} endpoint;
    # this full-profile route is restricted to admins.
    return await user_service.get_profile(user_id)
