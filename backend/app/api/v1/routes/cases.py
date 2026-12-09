from fastapi import APIRouter, Depends, Query, Request

from app.core.rate_limit import limiter
from pydantic import BaseModel, Field

from app.core.constants import CaseStatus
from app.dependencies import get_current_user, require_client, require_client_or_lawyer, require_lawyer
from app.schemas.case import (
    CaseConfirm,
    CaseCreate,
    CaseOut,
    CaseUpdate,
    HearingAdd,
    HearingCancel,
    HearingOutcome,
    HearingReschedule,
    WalkInCaseCreate,
    MessageAdd,
    MessageOut,
    MilestoneAdd,
    TaskAdd,
    TaskOut,
    TaskToggle,
    TimelineResponse,
)
from app.schemas.common import PaginatedResponse
from app.services import case_service

router = APIRouter(prefix="/cases", tags=["cases"])


@router.post("", response_model=CaseOut)
async def create_case(
    body: CaseCreate,
    # Clients only: the caller becomes the case's CLIENT. A lawyer creating
    # one here named themselves as client and then could not read it.
    # Lawyers open cases through /cases/walk-in.
    current_user: dict = Depends(require_client),
):
    return await case_service.create_case(current_user["_id"], body.model_dump())


@router.post("/walk-in", response_model=CaseOut, status_code=201)
async def create_walk_in_case(
    body: WalkInCaseCreate,
    current_user: dict = Depends(require_lawyer),
):
    """A lawyer opens a case for a client who is not on the platform."""
    return await case_service.create_walk_in_case(current_user["_id"], body.model_dump())


@router.get("", response_model=PaginatedResponse[CaseOut])
async def list_cases(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=50),
    # Optional, and validated against CaseStatus: an unknown value is a 422,
    # not an empty list. Omitted, the listing is exactly what it was before.
    status: CaseStatus | None = Query(None),
    # Clients and lawyers only (2026-12-09): an admin token listed every case's
    # content here. The admin panel has its own allowlisted /admin/cases.
    current_user: dict = Depends(require_client_or_lawyer),
):
    return await case_service.list_cases(
        current_user["_id"], current_user["role"], page, page_size,
        status=status.value if status else None,
    )


@router.get("/{case_id}", response_model=CaseOut)
async def get_case(
    case_id: str,
    current_user: dict = Depends(get_current_user),
):
    return await case_service.get_case(
        case_id, current_user["_id"], current_user["role"]
    )


@router.get("/{case_id}/intake")
async def case_intake(case_id: str, current_user: dict = Depends(require_lawyer)):
    """The client's intake behind this case, for the hired lawyer (2026-12-09)."""
    from app.services import intake_service
    return await intake_service.case_intake_for_lawyer(case_id, current_user["_id"])


@router.get("/{case_id}/intake/evidence/{file_id}")
async def case_intake_evidence(case_id: str, file_id: str, current_user: dict = Depends(require_lawyer)):
    """One file the client uploaded at intake, for the hired lawyer."""
    from fastapi.responses import FileResponse
    from app.services import intake_service
    path, filename, mime = await intake_service.case_evidence_file_for_lawyer(
        case_id, current_user["_id"], file_id)
    return FileResponse(path, media_type=mime, filename=filename)


@router.get("/{case_id}/summary.pdf")
async def case_summary_pdf(
    case_id: str,
    current_user: dict = Depends(get_current_user),
):
    """The structured case summary as a PDF (Module 2). Same access as the
    case itself: its client and its lawyer."""
    from fastapi import Response
    from app.services.case_summary_pdf import case_summary_pdf as build
    content, filename = await build(case_id, current_user["_id"], current_user["role"])
    return Response(content, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="{filename}"',
        "Cache-Control": "no-store",
    })


class CloseWalkInBody(BaseModel):
    note: str | None = Field(default=None, max_length=500)


@router.post("/{case_id}/close-walk-in", response_model=CaseOut)
async def close_walk_in_case(
    case_id: str,
    body: CloseWalkInBody | None = None,
    current_user: dict = Depends(require_lawyer),
):
    """The lawyer closes their own walk-in case (2026-12-09)."""
    return await case_service.close_walk_in_case(case_id, current_user["_id"], (body.note if body else None))


@router.patch("/{case_id}", response_model=CaseOut)
async def update_case(
    case_id: str,
    body: CaseUpdate,
    current_user: dict = Depends(get_current_user),
):
    # mode="json" so `case_type` arrives as the plain string the rest of the
    # code compares and stores, not as a CaseType member that only behaves like
    # one because the enum happens to subclass str.
    updates = body.model_dump(mode="json", exclude_none=True)
    return await case_service.update_case(
        case_id, updates, current_user["_id"], current_user["role"]
    )


@router.delete("/{case_id}")
async def delete_case(
    case_id: str,
    current_user: dict = Depends(require_client),
):
    """The client removes their own case that never went anywhere."""
    return await case_service.delete_case_for_client(case_id, current_user["_id"])


@router.patch("/{case_id}/confirm", response_model=CaseOut)
async def confirm_case(
    case_id: str,
    body: CaseConfirm = CaseConfirm(),
    current_user: dict = Depends(get_current_user),
):
    """Promote the client's draft case to open.

    The end of the intake. Until this call the case exists only so the analysis
    had something real to run against — it cannot be sent to a lawyer, matched,
    or booked against. Safe to call twice: a second press returns the same
    already-open case rather than an error.
    """
    return await case_service.confirm_case(
        case_id,
        current_user["_id"],
        body.case_type.value if body.case_type is not None else None,
        title=body.title,
    )


@router.get("/{case_id}/timeline", response_model=TimelineResponse)
async def get_timeline(
    case_id: str,
    current_user: dict = Depends(get_current_user),
):
    case = await case_service.get_case(
        case_id, current_user["_id"], current_user["role"]
    )
    return {
        "case_id": case_id,
        "milestones": case.get("milestones", []),
        "hearing_dates": case.get("hearing_dates", []),
    }


@router.post("/{case_id}/milestones", response_model=CaseOut)
async def add_milestone(
    case_id: str,
    body: MilestoneAdd,
    current_user: dict = Depends(require_lawyer),
):
    return await case_service.add_milestone(
        case_id, body.model_dump(), current_user["_id"]
    )


@router.post("/{case_id}/hearings", response_model=CaseOut)
async def add_hearing(
    case_id: str,
    body: HearingAdd,
    current_user: dict = Depends(require_lawyer),
):
    return await case_service.add_hearing(
        case_id, body.model_dump(), current_user["_id"]
    )


@router.patch("/{case_id}/hearings/{hearing_id}", response_model=CaseOut)
async def record_hearing_outcome(
    case_id: str,
    hearing_id: str,
    body: HearingOutcome,
    current_user: dict = Depends(require_lawyer),
):
    """Peshi tracker — record what happened at a hearing; the client is
    notified in plain language and the next date is auto-scheduled."""
    return await case_service.record_hearing_outcome(
        case_id, hearing_id, body.model_dump(exclude_none=True), current_user["_id"]
    )


@router.patch("/{case_id}/hearings/{hearing_id}/reschedule", response_model=CaseOut)
async def reschedule_hearing(
    case_id: str,
    hearing_id: str,
    body: HearingReschedule,
    current_user: dict = Depends(require_lawyer),
):
    """Move an upcoming hearing to a new date; the client is notified and the
    old date is kept on the hearing's reschedule history."""
    return await case_service.reschedule_hearing(
        case_id, hearing_id, body.model_dump(), current_user["_id"]
    )


@router.post("/{case_id}/hearings/{hearing_id}/cancel", response_model=CaseOut)
async def cancel_hearing(
    case_id: str,
    hearing_id: str,
    body: HearingCancel,
    current_user: dict = Depends(require_lawyer),
):
    """Take an upcoming hearing (no outcome yet) off the schedule; the client
    is notified and a copy is kept on the case."""
    return await case_service.cancel_hearing(
        case_id, hearing_id, body.model_dump(), current_user["_id"]
    )


@router.get("/{case_id}/hearing-outcomes", response_model=dict[str, str])
async def hearing_outcome_options(current_user: dict = Depends(get_current_user)):
    """Outcome keys + labels for the recording UI."""
    return {k: v["label"] for k, v in case_service.HEARING_OUTCOMES.items()}


@router.get("/{case_id}/messages", response_model=list[MessageOut])
async def list_messages(
    case_id: str,
    current_user: dict = Depends(get_current_user),
):
    return await case_service.list_messages(
        case_id, current_user["_id"], current_user["role"]
    )


@router.post("/{case_id}/messages", response_model=MessageOut)
@limiter.limit("30/minute")   # 2026-12-09: no limit let one side flood the other
async def send_message(
    request: Request,
    case_id: str,
    body: MessageAdd,
    current_user: dict = Depends(get_current_user),
):
    return await case_service.send_message(
        case_id,
        current_user["_id"],
        current_user["role"],
        current_user.get("full_name", "Unknown"),
        body.text,
        client_key=body.client_key,
    )


@router.get("/{case_id}/tasks", response_model=list[TaskOut])
async def list_tasks(
    case_id: str,
    current_user: dict = Depends(get_current_user),
):
    return await case_service.list_tasks(
        case_id, current_user["_id"], current_user["role"]
    )


@router.post("/{case_id}/tasks", response_model=TaskOut)
async def add_task(
    case_id: str,
    body: TaskAdd,
    current_user: dict = Depends(require_lawyer),
):
    return await case_service.add_task(
        case_id, body.model_dump(), current_user["_id"]
    )


@router.patch("/{case_id}/tasks/{task_id}", response_model=CaseOut)
async def toggle_task(
    case_id: str,
    task_id: str,
    body: TaskToggle,
    current_user: dict = Depends(require_lawyer),
):
    return await case_service.toggle_task(
        case_id, task_id, body.done, current_user["_id"]
    )
