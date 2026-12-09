from fastapi import APIRouter, Depends, File, Query, UploadFile
from pydantic import BaseModel, Field

from app.dependencies import require_admin
from app.schemas.admin import (
    AdminCaseRow,
    AdminUserCreate,
    AdminUserUpdate,
    AnalyticsOverview,
    CaseEnd,
    KYCAction,
    LawyerMonitoringItem,
)
from app.schemas.appointment_dispute import (
    DisputeQueue,
    DisputeSupportView,
    ResolveDisputeRequest,
)
from app.schemas.common import PaginatedResponse, StatusResponse
from app.schemas.user import UserProfileResponse
from app.services import admin_service
from app.services import appointment_disputes

router = APIRouter(prefix="/admin", tags=["admin"])


class AdminUserListItem(UserProfileResponse):
    """A Users-table row: the profile plus the sidebar modules this client or
    lawyer cannot open (None for admins, who have no modules)."""
    modules_off: list[str] | None = None


@router.get("/kyc/{lawyer_id}/documents/{kind}")
async def view_kyc_document(
    lawyer_id: str,
    kind: str,
    current_user: dict = Depends(require_admin),
):
    """A lawyer's uploaded KYC file, for the admin reviewing it. Shown inline,
    never cached: these are identity documents. Every view is recorded (which
    admin, whose document, which kind, when)."""
    from fastapi.responses import FileResponse
    from app.services import kyc_documents

    path, filename, mime = await kyc_documents.file_for(lawyer_id, kind)
    await admin_service._audit(current_user, "kyc.document_viewed", lawyer_id, {"kind": kind})
    return FileResponse(path, media_type=mime, filename=filename,
                        content_disposition_type="inline",
                        headers={"Cache-Control": "private, no-store"})


@router.get("/reviews/reported")
async def reported_reviews(current_user: dict = Depends(require_admin)):
    """Lawyer reviews a lawyer reported, waiting for support (2026-12-09)."""
    from app.services import lawyer_service
    return await lawyer_service.admin_reported_reviews()


class ReviewDecision(BaseModel):
    hide: bool


@router.post("/reviews/{review_id}/moderate", response_model=StatusResponse)
async def moderate_review(review_id: str, body: ReviewDecision, current_user: dict = Depends(require_admin)):
    from app.services import lawyer_service
    await lawyer_service.admin_moderate_review(review_id, current_user["_id"], body.hide)
    return StatusResponse(success=True, message="Review hidden" if body.hide else "Review kept")


@router.get("/kyc/pending", response_model=list[UserProfileResponse])
async def list_pending_kyc(current_user: dict = Depends(require_admin)):
    return await admin_service.list_pending_kyc()


def _cancelled_note(n) -> str:
    """What a support decision did to appointments, for the admin's toast."""
    if not n:
        return ""
    return f" · {n} upcoming appointment{'' if n == 1 else 's'} cancelled and the other side told"


@router.patch("/kyc/{lawyer_id}", response_model=StatusResponse)
async def process_kyc(
    lawyer_id: str,
    body: KYCAction,
    current_user: dict = Depends(require_admin),
):
    n = await admin_service.process_kyc(
        lawyer_id, body.approved, body.rejection_reason, actor=current_user)
    action = "approved" if body.approved else "rejected"
    return StatusResponse(success=True, message=f"KYC {action}{_cancelled_note(n)}")


@router.get("/appointment-disputes", response_model=DisputeQueue)
async def list_appointment_disputes(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    current_user: dict = Depends(require_admin),
):
    """Open reports awaiting a decision, oldest first.

    Paginated server-side. A support queue that silently showed the first fifty
    would be a queue whose tail is never worked — and the oldest complaint is
    the one that has been waiting longest.
    """
    return await appointment_disputes.list_open(page=page, page_size=page_size)


@router.get("/appointment-disputes/{dispute_id}",
            response_model=DisputeSupportView)
async def read_appointment_dispute(
    dispute_id: str,
    current_user: dict = Depends(require_admin),
):
    """The full support view, including the private note."""
    return await appointment_disputes.get_for_support(dispute_id)


@router.patch("/appointment-disputes/{dispute_id}",
              response_model=DisputeSupportView)
async def resolve_appointment_dispute(
    dispute_id: str,
    body: ResolveDisputeRequest,
    current_user: dict = Depends(require_admin),
):
    """Decide a report.

    `expected_version` is required. Two officers working the same queue will
    sometimes decide one complaint at the same moment; the pin makes the loser
    re-read rather than silently overwrite a decision a client has already been
    told about.
    """
    return await appointment_disputes.resolve_dispute(
        dispute_id=dispute_id,
        actor_id=current_user["_id"],
        actor_role=current_user["role"],
        expected_version=body.expected_version,
        decision=body.decision,
        explanation=body.resolution_explanation,
        support_note=body.support_note,
    )


@router.get("/analytics/overview", response_model=AnalyticsOverview)
async def get_analytics(current_user: dict = Depends(require_admin)):
    return await admin_service.get_analytics()


@router.post("/lawyers/embed-all", response_model=StatusResponse)
async def embed_all_lawyers(current_user: dict = Depends(require_admin)):
    """Batch-embed all KYC-verified active lawyer profiles into ChromaDB. Admin-only."""
    from app.ai.lawyer_embeddings import embed_all_lawyers as _embed_all
    count = await _embed_all()
    return StatusResponse(success=True, message=f"Embedded {count} lawyer profiles")


# ── User management ───────────────────────────────────────────────────────────

# ── Sidebar modules on/off (2026-12-06) ──────────────────────────────────────
@router.get("/modules")
async def admin_module_defaults(current_user: dict = Depends(require_admin)):
    from app.services import modules
    return await modules.admin_defaults_view()


@router.put("/modules")
async def admin_set_module_default(body: dict, current_user: dict = Depends(require_admin)):
    from app.services import modules
    return await modules.set_role_default(current_user, body.get("role"), body.get("key"), body.get("on"))


@router.get("/users/{user_id}/modules")
async def admin_user_modules(user_id: str, current_user: dict = Depends(require_admin)):
    from app.services import modules
    return await modules.admin_user_view(user_id)


@router.put("/users/{user_id}/modules")
async def admin_set_user_module(user_id: str, body: dict, current_user: dict = Depends(require_admin)):
    from app.services import modules
    return await modules.set_user_override(current_user, user_id, body.get("key"), body.get("value"))


# ── Free / Paid templates (Module 6, 2026-12-05) ────────────────────────────
@router.get("/templates")
async def admin_templates(current_user: dict = Depends(require_admin)):
    from app.services import template_access
    return {"items": await template_access.admin_list()}


# Uploaded templates (2026-12-08). Registered BEFORE /templates/{template_type}
# so "uploaded" and "parse" are never read as a template type.
@router.post("/templates/parse")
async def admin_parse_template(file: UploadFile = File(...), current_user: dict = Depends(require_admin)):
    """Read a .docx and return its text and fields. Nothing is saved."""
    from app.services import uploaded_templates as up
    name = (file.filename or "").lower()
    if not name.endswith(".docx"):
        from app.core.exceptions import AppValidationError
        raise AppValidationError("Upload a Word file (.docx).")
    data = await file.read(up.MAX_FILE_BYTES + 1)
    html = up.parse_docx(data)
    return {"filename": (file.filename or "")[:120], "body_html": html, "fields": up.fields_in(html)}


class UploadedTemplateIn(BaseModel):
    label: str = Field(min_length=3, max_length=120)
    category: str
    audience: str = "hidden"
    plan: str = "free"
    body_html: str = Field(min_length=1, max_length=400_000)
    filename: str | None = Field(default=None, max_length=120)


class UploadedTemplatePatch(BaseModel):
    label: str | None = Field(default=None, min_length=3, max_length=120)
    category: str | None = None
    audience: str | None = None
    plan: str | None = None
    body_html: str | None = Field(default=None, min_length=1, max_length=400_000)


@router.post("/templates/uploaded", status_code=201)
async def admin_create_uploaded_template(body: UploadedTemplateIn, current_user: dict = Depends(require_admin)):
    from app.services import uploaded_templates as up
    return await up.create(current_user, label=body.label, category=body.category, audience=body.audience,
                           plan=body.plan, body_html=body.body_html, filename=body.filename)


@router.get("/templates/uploaded/{tid}")
async def admin_get_uploaded_template(tid: str, current_user: dict = Depends(require_admin)):
    from app.services import uploaded_templates as up
    return await up.admin_get(tid[:40])


@router.put("/templates/uploaded/{tid}")
async def admin_update_uploaded_template(tid: str, body: UploadedTemplatePatch,
                                         current_user: dict = Depends(require_admin)):
    from app.services import uploaded_templates as up
    return await up.update(current_user, tid[:40], body.model_dump(exclude_none=True))


@router.delete("/templates/uploaded/{tid}")
async def admin_delete_uploaded_template(tid: str, current_user: dict = Depends(require_admin)):
    from app.services import uploaded_templates as up
    return await up.remove(current_user, tid[:40])


@router.post("/templates/{template_type}/copy", status_code=201)
async def admin_copy_template(template_type: str, current_user: dict = Depends(require_admin)):
    """An uploaded copy (Hidden) of any template, to edit and show to anyone."""
    from app.services import uploaded_templates as up
    return await up.copy_from(current_user, template_type[:64])


@router.put("/templates/{template_type}")
async def admin_set_template_paid(template_type: str, body: dict, current_user: dict = Depends(require_admin)):
    from app.services import template_access
    if template_type.startswith("lib_"):
        # The lawyers' library (2026-12-09).
        from app.services import lawyer_library
        return await lawyer_library.set_flag(current_user, template_type[:12],
                                             audience=body.get("audience"), plan=body.get("plan"))
    if template_type.startswith("up_"):
        # An uploaded template: plan / shown-to live on its own record.
        from app.services import uploaded_templates as up
        patch = {k: body[k] for k in ("plan", "audience") if k in body}
        return await up.update(current_user, template_type[:40], patch)
    if "audience" in body:  # who sees a built-in template (2026-12-08)
        return await template_access.set_audience(current_user, template_type[:64], body.get("audience"))
    if "plan" in body:      # Free / Professional / Firm (2026-12-06); "paid" is the older yes/no
        return await template_access.set_plan(current_user, template_type[:64], body.get("plan"))
    return await template_access.set_paid(current_user, template_type[:64], body.get("paid"))


# ── System settings (Module 9, 2026-12-05) ───────────────────────────────────
@router.get("/settings")
async def get_platform_settings(current_user: dict = Depends(require_admin)):
    from app.services import platform_settings
    return await platform_settings.admin_view()


@router.put("/settings")
async def put_platform_settings(body: dict, current_user: dict = Depends(require_admin)):
    from app.services import platform_settings
    return await platform_settings.update(current_user, body)


@router.get("/users", response_model=PaginatedResponse[AdminUserListItem])
async def list_users(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    role: str | None = Query(None),
    search: str | None = Query(None),
    current_user: dict = Depends(require_admin),
):
    return await admin_service.list_users(page, page_size, role, search)


@router.post("/users", response_model=UserProfileResponse)
async def create_user(
    body: AdminUserCreate,
    current_user: dict = Depends(require_admin),
):
    details = body.model_dump(exclude={"full_name", "email", "role", "confirm_access"}, exclude_none=True)
    return await admin_service.create_user(
        body.full_name, str(body.email), body.role, actor=current_user, details=details)


@router.patch("/users/{user_id}", response_model=UserProfileResponse)
async def update_user(
    user_id: str,
    body: AdminUserUpdate,
    current_user: dict = Depends(require_admin),
):
    return await admin_service.update_user(
        user_id, body.model_dump(exclude_none=True), actor=current_user)


@router.post("/users/{user_id}/reset-password", response_model=StatusResponse)
async def reset_user_password(
    user_id: str,
    current_user: dict = Depends(require_admin),
):
    """Sign the user out everywhere and email them a link to set a new
    password. The admin never chooses or sees the password."""
    sent = await admin_service.reset_user_password(user_id, actor=current_user)
    return StatusResponse(
        success=sent,
        message=("Signed out everywhere. A reset link was emailed to the user." if sent
                 else "The reset email could not be sent, so nothing was changed. "
                      "Check the email settings and try again."))


@router.delete("/users/{user_id}", response_model=StatusResponse)
async def delete_user(
    user_id: str,
    current_user: dict = Depends(require_admin),
):
    n = await admin_service.delete_user(user_id, actor=current_user)
    return StatusResponse(success=True, message=f"User deleted{_cancelled_note(n)}")


# ── Case management ───────────────────────────────────────────────────────────

@router.get("/cases", response_model=PaginatedResponse[AdminCaseRow])
async def list_admin_cases(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: str | None = Query(None),
    search: str | None = Query(None),
    stale: bool = Query(False, description="Only live cases with no update for 30+ days"),
    lawyer_id: str | None = Query(None, max_length=64, description="Only this lawyer's cases"),
    client_id: str | None = Query(None, max_length=64, description="Only this client's cases"),
    current_user: dict = Depends(require_admin),
):
    return await admin_service.list_admin_cases(page, page_size, status, search, stale, lawyer_id, client_id)


@router.post("/cases/{case_id}/end", response_model=StatusResponse)
async def end_case(
    case_id: str,
    body: CaseEnd,
    current_user: dict = Depends(require_admin),
):
    """Close or dismiss a case, with a reason both parties are sent. The only
    case status an admin can change."""
    out = await admin_service.end_case(case_id, body.status, body.reason, actor=current_user)
    return StatusResponse(success=True, message=f"Case {body.status}{_cancelled_note(out.get('cancelled_appointments'))}")


# ── Lawyer monitoring ─────────────────────────────────────────────────────────

@router.get("/lawyers/monitoring", response_model=list[LawyerMonitoringItem])
async def list_lawyers_monitoring(
    current_user: dict = Depends(require_admin),
):
    return await admin_service.list_lawyers_monitoring()


@router.get("/provenance/health")
async def provenance_health(current_user: dict = Depends(require_admin)):
    """Is every answered turn reaching the audit trail?

    Counts and an age only — no request ids and no user content. A provenance
    record holds the question a client asked and the advice they were given,
    and a request id is the key that opens it, so neither belongs on a metrics
    endpoint that exists to be scraped and dashboarded.

    Alert on `status`: "fail" means at least one turn has no audit record at
    all, "warn" means the backlog is older than the relay could explain, and
    "unknown" means the collection could not be read — which is not the same as
    healthy and must not be alerted as if it were.
    """
    from app.services.provenance_outbox import health

    return await health()


# ── retention and legal holds ────────────────────────────────────────────────
#
# Admins only, by decision: one privileged action, audited with who and why. A
# lawyer needing a hold asks an admin — the narrower surface also avoids a
# lawyer freezing data about their own conduct.

class HoldRequest(BaseModel):
    scope: str = Field(pattern="^(user|case)$")
    target_id: str = Field(min_length=1, max_length=128)
    reason: str = Field(min_length=1, max_length=500)


@router.get("/retention/policy")
async def retention_policy(current_user: dict = Depends(require_admin)):
    """The periods, as they are actually configured.

    Read from the module rather than restated here, so a policy page and the
    code cannot drift — a documented period that no longer matches the one being
    enforced is worse than no documentation.
    """
    from app.services.retention import describe

    return describe()


@router.get("/retention/plan")
async def retention_plan(current_user: dict = Depends(require_admin)):
    """A DRY RUN: what a sweep would remove, and what a hold is protecting.

    Counts only — no session ids, no user ids, no content. This report is read
    on a dashboard and pasted into tickets, and the one thing it must not become
    is a listing of whose data is about to expire.

    Deletes nothing, and there is no parameter here that changes that.
    """
    from app.services.retention import plan

    return await plan()


@router.post("/retention/intakes/purge")
async def purge_intakes(
    dry_run: bool = Query(True),
    limit: int | None = Query(None, ge=1),
    current_user: dict = Depends(require_admin),
):
    """Apply the intake retention policy. DRY RUN BY DEFAULT.

    TWO INDEPENDENT SWITCHES have to agree before anything is destroyed: this
    call must pass `dry_run=false`, AND `intake_deletion_enabled` must be on in
    configuration. Either left alone and the sweep counts eligible records and
    destroys nothing.

    That is deliberate rather than belt-and-braces. A dry-run default protects
    against the mistyped call; the configuration flag protects against the
    correctly typed one made against the wrong environment. The first observable
    effect of a wrong retention number is that a client's evidence is gone, and
    no single mistake should be enough to produce it.

    A legal hold is re-read per record immediately before destruction, so a hold
    placed after this sweep started still protects.
    """
    return await admin_service.purge_intake_retention(
        dry_run=dry_run, limit=limit, actor=current_user)


@router.get("/retention/holds")
async def list_holds(
    include_lifted: bool = Query(False),
    current_user: dict = Depends(require_admin),
):
    """Standing holds, newest first. Lifted ones on request.

    Lifted holds are kept rather than deleted: what was frozen, by whom, and
    for how long is itself the kind of thing an auditor asks about.
    """
    from app.services.legal_holds import listing

    return await listing(include_lifted=include_lifted)


@router.post("/retention/holds")
async def place_hold(
    body: HoldRequest,
    current_user: dict = Depends(require_admin),
):
    """Freeze a user's or a case's data. Nothing in scope expires, and the
    user's own Delete button stops removing.

    Idempotent: two admins reacting to one dispute produce one hold, enforced by
    a partial-unique index rather than by a check that they could race.
    """
    from app.services.legal_holds import place

    return await place(body.scope, body.target_id, reason=body.reason,
                       placed_by=str(current_user["_id"]))


@router.delete("/retention/holds/{scope}/{target_id}")
async def lift_hold(
    scope: str,
    target_id: str,
    current_user: dict = Depends(require_admin),
):
    """Release a hold. The record is kept, marked lifted, with who lifted it."""
    from app.services.legal_holds import lift

    lifted = await lift(scope, target_id, lifted_by=str(current_user["_id"]))
    return StatusResponse(
        success=True,
        message=("Hold lifted. This data resumes expiring on the normal "
                 "schedule." if lifted else "No standing hold on that target."))


@router.get("/payments")
async def list_payments(
    days: int = Query(365, ge=0, le=3650),
    current_user: dict = Depends(require_admin),
):
    """Every fee and lawyer plan asked or paid in the last `days` days
    (0 = all time). An admin moves no money: a refund made through the
    gateway is RECORDED here (below), never initiated."""
    from app.services import payment_service

    return await payment_service.admin_list_payments(days or None)


class _RefundBody(BaseModel):
    note: str = Field(..., min_length=5, max_length=500)
    # "full": the payment was refunded; "duplicate": only an extra charge was (2026-12-09).
    scope: str = Field(default="full", pattern="^(full|duplicate)$")


@router.post("/payments/{payment_id}/refund")
async def record_payment_refund(payment_id: str, body: _RefundBody,
                                current_user: dict = Depends(require_admin)):
    """Record a refund made through the gateway's dashboard (2026-12-09)."""
    from app.services import payment_service
    out = await payment_service.admin_record_refund(payment_id, current_user["_id"], body.note, scope=body.scope)
    await admin_service._audit(current_user, "payment.refund_recorded", payment_id, {"scope": body.scope})
    return out


@router.post("/payments/{payment_id}/review-done")
async def clear_payment_review(payment_id: str, current_user: dict = Depends(require_admin)):
    """A flagged payment has been looked at (2026-12-09)."""
    from app.services import payment_service
    out = await payment_service.admin_clear_review(payment_id, current_user["_id"])
    await admin_service._audit(current_user, "payment.review_cleared", payment_id)
    return out


@router.get("/payments/{payment_id}/receipt")
async def payment_receipt(
    payment_id: str,
    current_user: dict = Depends(require_admin),
):
    """The same receipt the client gets. Each download is recorded."""
    from app.api.v1.routes.payments import receipt_response
    from app.services import payment_service

    payment = await payment_service.admin_get_payment(payment_id)
    response = receipt_response(payment, payment_id)
    await admin_service._audit(current_user, "payment.receipt_viewed", payment_id)
    return response


@router.get("/appointments/per-day")
async def appointments_per_day(
    month: str = Query(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
    current_user: dict = Depends(require_admin),
):
    """Appointments per day of one month (YYYY-MM), for the dashboard calendar.
    Counts only."""
    year, mon = (int(x) for x in month.split("-"))
    return {"month": month, "days": await admin_service.appointments_per_day(year, mon)}
