from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, Header
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.core.exceptions import NotFoundError, AppValidationError
from app.dependencies import get_current_user, require_client, require_lawyer
from app.schemas.document import (
    DocumentExtract,
    DocumentExtractResult,
    DocumentGenerate,
    DocumentOut,
    DraftOut,
    QuickNoticeResult,
    ReviewQueueItem,
    SuccessResponse,
)
from app.services import document_service, template_registry

router = APIRouter(prefix="/documents", tags=["documents"])


class DocumentSubmit(BaseModel):
    lawyer_id: str | None = None   # optional — the case's assigned lawyer wins
    note: str | None = Field(default=None, max_length=2000)
    urgency: str = "normal"        # normal | priority | urgent


class DocumentReview(BaseModel):
    action: str                    # approve | return | reject
    note: str | None = Field(default=None, max_length=2000)


@router.post("/{doc_id}/submit", response_model=DocumentOut)
async def submit_document(
    doc_id: str,
    body: DocumentSubmit,
    current_user: dict = Depends(require_client),
):
    """Client sends a generated document to a lawyer for review — the lawyer
    is notified and the document appears in their review queue."""
    return await document_service.submit_for_review(
        doc_id, current_user["_id"], body.lawyer_id, body.note, body.urgency
    )


@router.patch("/{doc_id}/review", response_model=DocumentOut)
async def review_document(
    doc_id: str,
    body: DocumentReview,
    current_user: dict = Depends(require_lawyer),
):
    """Lawyer approves / returns / rejects a submitted document; the client
    is notified with the lawyer's note."""
    return await document_service.review_document(
        doc_id, current_user["_id"], body.action, body.note
    )


@router.get("/review-queue", response_model=list[ReviewQueueItem])
async def review_queue(current_user: dict = Depends(require_lawyer)):
    """All documents submitted to the current lawyer, newest first."""
    return await document_service.review_queue(current_user["_id"])


class DraftSave(BaseModel):
    draft_id: str | None = None    # set to update an existing draft
    title: str = Field(..., min_length=1, max_length=300)
    content: str = Field(..., min_length=1)
    template_name: str | None = Field(default=None, max_length=300)
    template_icon: str | None = Field(default=None, max_length=10)
    case_id: str | None = None


@router.post("/drafts", response_model=DraftOut)
async def save_draft(body: DraftSave, current_user: dict = Depends(require_lawyer)):
    """Save (or update) an in-progress draft from the Drafter editor."""
    return await document_service.save_draft(
        owner_id=current_user["_id"],
        title=body.title,
        content=body.content,
        template_name=body.template_name,
        template_icon=body.template_icon,
        case_id=body.case_id,
        draft_id=body.draft_id,
    )


@router.get("/drafts", response_model=list[DraftOut])
async def list_drafts(current_user: dict = Depends(require_lawyer)):
    """The current lawyer's saved editor drafts, newest first."""
    return await document_service.list_drafts(current_user["_id"])


@router.delete("/drafts/{draft_id}", response_model=SuccessResponse)
async def delete_draft(draft_id: str, current_user: dict = Depends(require_lawyer)):
    return await document_service.delete_draft(draft_id, current_user["_id"])


class QuickNoticeRequest(BaseModel):
    text: str = Field(..., min_length=10, max_length=3000)
    template_type: str = "legal_notice"
    fields: dict | None = None  # user-reviewed overrides; skips extraction when set


@router.post("/quick-notice", response_model=QuickNoticeResult)
async def quick_notice(
    body: QuickNoticeRequest,
    current_user: dict = Depends(get_current_user),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
):
    """One-sentence fast path: describe the grievance, get a ready legal document.

    No existing case required. Extraction runs over the free text; pass
    `fields` back (after user review) to regenerate with corrections.
    """
    allowed = {"legal_notice", "fir_application", "complaint_154_3", "petition_22a", "fia_cybercrime"}
    if body.template_type not in allowed:
        raise AppValidationError(f"template_type must be one of {sorted(allowed)}")
    from app.services.template_access import assert_usable, assert_visible
    await assert_visible(current_user, body.template_type)     # "Shown to" (2026-12-09)
    await assert_usable(current_user, body.template_type)

    from app.services import document_writer
    fp = document_writer.request_fingerprint("quick-notice", body.model_dump())
    # BEFORE extraction: the model can fill the fields differently on a second
    # run, so a retry is answered from what the first run produced.
    doc = await document_writer.replay_owned_document(current_user["_id"], idempotency_key, fp)
    if doc:
        return {"doc_id": doc["_id"], "title": doc["title"], "fields": doc["fields"],
                "revision_id": doc["revision_id"], "pdf_sha256": doc["pdf_sha256"]}

    fields = body.fields
    if not fields:
        fields = await document_service.extract_fields_from_text(body.text, body.template_type)
        if not fields:
            raise AppValidationError("Could not understand the description — please add more detail")

    doc = await document_writer.generate_owned_document(
        current_user["_id"], body.template_type, fields,
        idempotency_key=idempotency_key, request_fingerprint=fp)
    return {"doc_id": doc["_id"], "title": doc["title"], "fields": fields,
            "revision_id": doc["revision_id"], "pdf_sha256": doc["pdf_sha256"]}


@router.post("/extract", response_model=DocumentExtractResult)
async def extract_document_fields(
    body: DocumentExtract,
    current_user: dict = Depends(get_current_user),
):
    """
    Step 1 — AI reads the case description and returns pre-filled fields
    for the requested template. Client shows these to the user for review/edit.
    """
    return await document_service.extract_fields(
        case_id=body.case_id,
        client_id=current_user["_id"],
        template_type=body.template_type.value,
    )


@router.post("/generate", response_model=DocumentOut)
async def generate_document(
    body: DocumentGenerate,
    current_user: dict = Depends(get_current_user),
):
    """
    Step 2 — generate PDF from (user-reviewed) fields.
    Pass fields={} to auto-extract from case description.
    """
    from app.services.template_access import assert_usable, assert_visible
    await assert_visible(current_user, body.template_type.value)   # "Shown to" (2026-12-09)
    await assert_usable(current_user, body.template_type.value)
    return await document_service.generate_document(
        case_id=body.case_id,
        client_id=current_user["_id"],
        template_type=body.template_type.value,
        fields=body.fields,
    )


@router.get("/case/{case_id}", response_model=list[DocumentOut])
async def list_documents(
    case_id: str,
    current_user: dict = Depends(get_current_user),
):
    return await document_service.list_documents(case_id, current_user["_id"], current_user.get("role", "client"))


@router.get("/{doc_id}/download")
async def download_document(
    doc_id: str,
    current_user: dict = Depends(get_current_user),
):
    doc = await document_service.get_document(doc_id, current_user["_id"], current_user.get("role", "client"))
    file_path = doc.get("file_path")
    if not file_path or not Path(file_path).exists():
        raise NotFoundError("Document file")

    return FileResponse(
        path=file_path,
        media_type="application/pdf",
        filename=f"{doc.get('title', 'document')}.pdf",
    )


class TemplateSpec(BaseModel):
    """One entry in the drafting catalogue."""
    template_type: str
    label: str
    category: str
    description: str
    # The top-level keys this template's builder reads. Derived from the
    # builder source, so a form built from this cannot ask for a field the
    # renderer ignores, nor miss one it reads.
    fields: list[str]
    # Of those, the ones the builder receives as an object or list. A text
    # input here collects a string and the document renders an empty table.
    structured_fields: list[str]
    # Free unless the admin marked it Paid; `locked` = Paid and this user
    # has no paid plan (Module 6, 2026-12-05).
    paid: bool = False
    locked: bool = False
    plan: str = "free"          # free | professional | firm
    plan_name: str = "Free"     # as the website names the plans
    system_issued: bool
    # Free prose written by a lawyer rather than a named instrument. Held back
    # from the template picker: listing it among twenty named documents would
    # imply the system knows what it produces, and it does not.
    lawyer_authored: bool
    # How the generic client drafting screen can collect this builder's input.
    # "ai" has a case extractor, "manual" uses the declared scalar fields, and
    # "dedicated" requires a calculator/form that can safely build nested data.
    drafting_mode: Literal["ai", "manual", "dedicated"]
    # An admin-uploaded template (2026-12-08): drafted through
    # POST /documents/v2/uploaded-templates/{id}/draft, not createDocumentV2.
    uploaded: bool = False


@router.get("/templates", response_model=list[TemplateSpec])
async def list_templates(
    include_system: bool = False,
    include_lawyer_authored: bool = False,
    current_user: dict = Depends(get_current_user),
):
    """Every document this system can actually render.

    NOT gated behind DOCUMENTS_V2. It describes the PDF builders, which both the
    legacy and V2 generation paths call, and the problem it fixes — two frontend
    screens each hardcoding their own list, offering documents nothing could
    render — exists today, on the legacy path, with the flag off.

    Authenticated because the catalogue names the jurisdiction-specific
    instruments this product builds, which is not something to hand to anyone
    who asks. Nothing in it is user-specific, so no per-user filtering applies.
    """
    items = template_registry.listing(
        include_system=include_system,
        include_lawyer_authored=include_lawyer_authored)
    for item in items:
        if item["structured_fields"]:
            item["drafting_mode"] = "dedicated"
        elif document_service.supports_field_extraction(item["template_type"]):
            item["drafting_mode"] = "ai"
        else:
            item["drafting_mode"] = "manual"
    from app.services.template_access import _RANK, PLAN_NAMES, annotate, builtin_visible, user_plan
    # A built-in the admin hid from clients is not listed (2026-12-08).
    items = [i for i in items if await builtin_visible(current_user, i["template_type"])]
    out = await annotate(items, current_user)
    # The admin's uploaded templates this user's role is shown.
    from app.services import uploaded_templates
    ups = await uploaded_templates.visible_for(current_user)
    mine = await user_plan(current_user) if ups else "free"
    lawyer = current_user.get("role") == "lawyer"
    for u in ups:
        need = u["plan"] if lawyer else "free"     # a plan gates lawyers only
        out.append({
            "template_type": u["template_type"], "label": u["label"], "category": u["category"],
            "description": ("From the lawyers' templates. Have a lawyer check it before you sign or file it."
                            if u.get("source") == "library" else
                            "Uploaded by the admin. Have a lawyer check it before you sign or file it."),
            "fields": [f["key"] for f in u["fields"]], "structured_fields": [],
            "system_issued": False, "lawyer_authored": False, "drafting_mode": "manual",
            "uploaded": True, "plan": need, "plan_name": PLAN_NAMES[need], "paid": need != "free",
            "locked": need != "free" and _RANK[mine] < _RANK[need],
        })
    return out


@router.get("/lawyer-templates")
async def list_lawyer_templates(current_user: dict = Depends(require_lawyer)):
    """The lawyers' template library as the admin left it (2026-12-09):
    hidden templates are not listed; one on a plan above this lawyer's is
    listed locked, without its text. The drafting page falls back to its own
    copy of the library only when this cannot be reached."""
    from app.services import lawyer_library
    return {"items": await lawyer_library.for_lawyer(current_user)}


@router.get("/uploaded-templates")
async def list_uploaded_templates(current_user: dict = Depends(get_current_user)):
    """The admin's uploaded templates this user's role is shown, with their
    text (`[Field]` placeholders) -- the lawyers' Legal Drafting lists these
    beside its own library (2026-12-08)."""
    from app.services import uploaded_templates
    from app.services.template_access import _RANK, user_plan
    ups = await uploaded_templates.visible_for(current_user)
    mine = await user_plan(current_user) if ups else "free"
    def locked(u):    # the same rule as uploaded_templates.assert_plan: lawyers only
        return u["plan"] != "free" and current_user.get("role") == "lawyer" and _RANK[mine] < _RANK[u["plan"]]
    return {"items": [{
        "id": u["template_type"], "label": u["label"], "category": u["category"],
        "plan": u["plan"], "locked": locked(u), "fields": u["fields"], "source": u.get("source", "uploaded"),
        # Body only when it can be used: a locked template shows its name.
        "body_html": None if locked(u) else u["body_html"],
    } for u in ups]}


@router.get("/requirements/{template_type}")
async def pleading_requirements(
    template_type: str,
    current_user: dict = Depends(get_current_user),
):
    """What the Code requires of an instrument, as a checklist to confirm.

    For the lawyer's prose drafts, which the field-based compliance check
    cannot judge. Every item is `to_confirm`; nothing is marked satisfied.
    Uncovered types answer `covered: false` rather than 404 — "no rules encoded"
    is a normal answer, not a missing resource.
    """
    from app.services import pleading_rules
    return pleading_rules.requirements_for(template_type[:64])


def _template_text(template_type: str) -> str | None:
    from app.services.pdf_generator import template_html
    try:
        return document_service._clean_draft_html(
            template_html(template_type, {}, mark_all=True))
    except Exception:   # a builder that cannot compose blank must not 500 the preview
        return None


@router.get("/templates/{template_type}/text")
async def template_text(
    template_type: str,
    current_user: dict = Depends(get_current_user),
):
    """A template's own wording, every detail shown as `[[FIELD_NAME]]`.

    The client preview and "Edit wording first" showed only an outline of the
    template (its title and field names), so every document looked empty
    although the builder holds the full text (2026-10-19). This is that text,
    composed by the same builder the PDF uses, with no file made and nothing
    saved. `text_html` is null for a template whose output is not prose (a
    computed table, the Urdu pleading): the PDF is the only faithful view.
    """
    import asyncio
    if template_type.startswith(("up_", "lib_", "reg_")):
        # An uploaded template, or one switched over from the other side
        # (2026-12-09): its text with each [Field] as [[FIELD]].
        from app.services import uploaded_templates as up
        doc = await up.get_visible(current_user, template_type[:40])
        # Its text IS the template: a plan that locks it locks the text too.
        await up.assert_plan(current_user, doc)
        return {"template_type": doc["_id"],
                "text_html": up.token_html(doc.get("body_html") or "", doc.get("fields") or [])}
    if (not template_registry.known(template_type)
            or template_type in template_registry.SYSTEM_ISSUED
            or template_type in template_registry.FREEFORM):
        raise NotFoundError("Template")
    from app.services.template_access import assert_usable, builtin_visible
    if not await builtin_visible(current_user, template_type):
        raise NotFoundError("Template")
    # Its text IS the template: a plan that locks it locks the text (2026-12-09).
    await assert_usable(current_user, template_type)
    html = None
    if template_registry.text_editable(template_type):
        html = await asyncio.to_thread(_template_text, template_type)
    return {"template_type": template_type, "text_html": html}


# Registered LAST on purpose. FastAPI matches in registration order, so this
# bare path parameter must sit below /review-queue, /drafts and /case/{case_id}
# or it would swallow them.
@router.get("/{doc_id}", response_model=DocumentOut)
async def get_document(
    doc_id: str,
    current_user: dict = Depends(get_current_user),
):
    """One document record, including its compliance and verification findings.

    There was no way to read a single document. `GET /case/{case_id}` covers
    documents attached to a case, but every document produced by the standalone
    path carries `case_id: None` and so appeared in no listing at all — which
    meant the citation-verification record those documents already stored, and
    the compliance record they now store, were written and never readable.

    Authorization is `document_service.get_document`: the creator, the
    assigned lawyer, or the lawyer it was submitted to (not an admin).
    """
    return await document_service.get_document(
        doc_id, current_user["_id"], current_user.get("role", "client")
    )
