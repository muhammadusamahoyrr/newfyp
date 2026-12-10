from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from app.core.client_ip import client_ip, ip_is_verifiable
from app.core.config import settings
from app.core.rate_limit import enforce_keyed_limit, limiter
from app.dependencies import get_current_user, require_lawyer
from app.schemas.agreement import (
    AgreementCreateAndSend,
    AgreementCreated,
    InvitationDecline,
    InvitationSign,
    InvitationToken,
    AgreementListItem,
    DraftCreate,
    DraftSignAndSend,
    DraftUpdate,
    AgreementDecline,
    AgreementOut,
    AgreementPrefill,
    AmendmentRequest,
    BodyPreview,
    BodyPreviewOut,
    SignatureSubmit,
)
from app.services import agreement_service

from app.schemas.common import PaginatedResponse, StatusResponse

from app.services.modules import module_guard

# Off for this user when the admin turned the module off (2026-12-06);
# signed-out callers pass through to the route's own auth.
router = APIRouter(prefix="/agreements", tags=["agreements"], dependencies=[Depends(module_guard("agreements"))])

# D6: sends only. See the note on the send route.
#
# From settings so it can be raised locally without touching this file.
# `agreement_send_rate_limit` defaults to "10/hour", which is the policy;
# an override in .env is a local decision and should be removed with the
# demo that needed it.
_LIMIT_SEND = settings.agreement_send_rate_limit


@router.post("", response_model=AgreementCreated)
@limiter.limit(_LIMIT_SEND)
async def create_agreement(
    body: AgreementCreateAndSend,
    request: Request,
    current_user: dict = Depends(get_current_user),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
):
    """Create, sign and send in ONE call.

    This route is the DIY contract builder's only entry point, and it is parked
    behind `agreements_diy_builder_enabled` (403 while off). Legacy engagement
    letters never came through here, and new engagements generate none
    (AGREEMENTS_PRODUCT_PLAN.md §17 R5-3); existing letters stay signable and
    declinable whatever this flag is set to.

    IT USED TO CREATE AN UNSIGNED AGREEMENT AND NOTIFY EVERYONE. The creator
    then signed in a second request, so between the two the counterparty held a
    document its sender had not signed — and the builder showed "SIGNED" on the
    strength of the first call returning. The signature is now part of this
    request and part of the same transaction, so that window does not exist.

    RATE LIMITED, like the drafts-send route and for the same reason (D6): this
    is an operation that reaches another person.
    """
    if not idempotency_key:
        raise HTTPException(status_code=422, detail={
            "code": "missing_idempotency_key",
            "message": "The Idempotency-Key header is required."})
    # The builder is the CLIENT's (2026-12-09). Any account could call it: a
    # lawyer -- even one whose verification was removed -- wrote, signed and
    # sent an agreement, though lawyers do not author in the app.
    if current_user.get("role") != "client":
        raise HTTPException(status_code=403, detail={
            "code": "clients_only",
            "message": "Only clients write and send agreements in the app."})
    return await agreement_service.create_and_send_agreement(
        title=body.title,
        body_html=body.body_html,
        body_format=body.body_format,
        parties=[p.model_dump() for p in body.party_ids],
        creator_id=current_user["_id"],
        method=body.method.value,
        signature_data=body.signature_data,
        consent=body.consent,
        idempotency_key=idempotency_key,
        case_id=body.case_id,
        ip_address=client_ip(request),
        ip_verifiable=ip_is_verifiable(request),
        derived_from=body.derived_from.model_dump() if body.derived_from else None,
    )


@router.post("/body-preview", response_model=BodyPreviewOut)
async def preview_body(body: BodyPreview, current_user: dict = Depends(get_current_user)):
    """The canonical form of a rich agreement body, for the builder's Review
    step: what is shown there is what will be hashed and signed. Writes
    nothing. Declared before every `/{agreement_id}` route."""
    return agreement_service.preview_body(body.body_html)


@router.get("", response_model=PaginatedResponse[AgreementListItem])
async def list_agreements(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=agreement_service.MAX_PAGE_SIZE),
    status: str | None = Query(None),
    archived: bool = Query(False),
    case_id: str | None = Query(None, min_length=1, max_length=64),
    # Only agreements on no matter (the list's "Not linked" filter, 2026-11-25).
    unlinked: bool = Query(False),
    current_user: dict = Depends(get_current_user),
):
    """One page of the agreements the current user may see, newest first.

    BREAKING: this returned a bare list and now returns
    `{items, total, page, page_size, pages}`, and the items carry no
    `body_html`. A list of forty agreements was forty full contracts on the
    wire to draw forty one-line rows. Open one to read it.
    """
    return await agreement_service.list_agreements(
        current_user["_id"], page=page, page_size=page_size, status=status,
        archived=archived, case_id=case_id, unlinked=unlinked)


@router.get("/capabilities")
async def agreement_capabilities(current_user: dict = Depends(get_current_user)):
    """What this server lets a user do with agreements -- read by the UI.

    ONE SOURCE OF TRUTH (2026-11-25). The client builder used to be switched
    on by a build-time frontend variable as well as this server setting, and
    the two could disagree: the button hidden while the server allowed it, or
    shown while the server refused the send with a 403 at the very last click.
    The UI now asks the server. Declared before `/{agreement_id}` so this path
    is never read as an agreement id.
    """
    from app.core.config import settings
    return {"diy_builder": bool(settings.agreements_diy_builder_enabled)}


# ── Step 4: invited signers, who have no account ─────────────────────────────
#
# THE TOKEN IS NEVER IN THE URL. A path or query parameter lands in access logs,
# browser history, referrer headers and any proxy in between -- and this token
# is the whole authority to sign. It travels in the request BODY, which is why
# viewing is a POST rather than the GET it would otherwise be.
#
# These are the only unauthenticated routes in the module. They carry their own
# rate limit because an unauthenticated endpoint that resolves a secret is worth
# slowing down independently of the signed-in limits.
#
# DECLARED BEFORE EVERY `/{agreement_id}` ROUTE, and that placement is load-
# bearing. FastAPI matches in declaration order, so while these sat below
# `/{agreement_id}/sign`, a POST to `/agreements/invitation/sign` matched THAT
# route with `agreement_id="invitation"` and never reached the handler below.
# The effect was invisible from the service layer, which is fully tested: an
# invited signer could open the agreement (nothing shadows `/invitation/view`)
# and then could not sign it, getting "Agreement not found" for an agreement
# they were looking at. `test_agreement_invitation_delivery.py` goes over HTTP
# precisely so that a reordering cannot quietly bring it back.

# 2026-12-09: the shared ceiling now counts only MISSES (tokens that resolve
# to no invitation). As one 600/hour bucket for every request, anyone could
# spend it with junk tokens and lock every real signer out; a real token never
# touches it now, and a guesser still meets it.
#
# THE REAL LIMIT IS PER INVITATION, not per IP (2026-11-30). Every browser
# request reaches the API through the Next proxy, which adds no forwarded
# header, so the IP is 127.0.0.1 for every visitor (core/rate_limit.py, "Keyed
# limits"). An IP-keyed "20/hour" was therefore one bucket shared by every
# invited signer in the world. The decorator stays as a loose global ceiling
# against token guessing; the keyed limit is what one invitation may use.
_LIMIT_INVITATION_GLOBAL = "600/hour"
_LIMIT_INVITATION_PER_TOKEN = "20/hour"


async def _limit_invitation(scope: str, token: str) -> None:
    # Keyed on the token's HASH: the raw bearer token must not become a key in
    # the rate-limit store (and its logs).
    from app.core import invitation_token as inv
    await enforce_keyed_limit(_LIMIT_INVITATION_PER_TOKEN, scope, inv.token_hash(token))


async def _by_invitation(call):
    """Run one invitation call; a token that matches no invitation counts
    against the shared ceiling, a real one never does."""
    from app.core.exceptions import NotFoundError
    try:
        return await call
    except NotFoundError:
        await enforce_keyed_limit(_LIMIT_INVITATION_GLOBAL, "invitation-miss", "all")
        raise


@router.post("/invitation/view")
async def view_by_invitation(body: InvitationToken, request: Request):
    """What an invited signer may read. No account, no session."""
    await _limit_invitation("invitation-view", body.token)
    return await _by_invitation(agreement_service.agreement_by_invitation(body.token))


@router.post("/invitation/sign")
async def sign_by_invitation(body: InvitationSign, request: Request):
    """An invited signer signs their own slot."""
    await _limit_invitation("invitation-sign", body.token)
    return await _by_invitation(agreement_service.sign_by_invitation(
        token=body.token,
        method=body.method.value,
        signature_data=body.signature_data,
        consent=body.consent,
        ip_address=client_ip(request),
        ip_verifiable=ip_is_verifiable(request),
    ))


@router.post("/invitation/decline")
async def decline_by_invitation(body: InvitationDecline, request: Request):
    """An invited signer declines, with a reason the sender is told."""
    await _limit_invitation("invitation-decline", body.token)
    return await _by_invitation(agreement_service.decline_by_invitation(
        token=body.token,
        reason=body.reason,
        ip_address=client_ip(request),
        ip_verifiable=ip_is_verifiable(request),
    ))


@router.post("/invitation/executed-pdf")
async def executed_pdf_by_invitation(body: InvitationToken, request: Request):
    """An invited signer downloads the executed copy (2026-12-09)."""
    await _limit_invitation("invitation-pdf", body.token)
    pdf, filename = await _by_invitation(agreement_service.executed_pdf_by_invitation(
        body.token, ip_address=client_ip(request),
        ip_verifiable=ip_is_verifiable(request)))
    return Response(content=pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"',
                             "Cache-Control": "no-store"})


@router.post("/{agreement_id}/archive", response_model=AgreementOut)
async def archive_agreement(
    agreement_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Remove this agreement from the caller's own list.

    NOT a delete. `DELETE /drafts/{id}` removes an unsent draft and refuses
    anything else, because a sent agreement is a record the other parties hold
    too. This writes the caller's id into `archived_by` and changes nothing
    else -- their list, and only theirs.
    """
    return await agreement_service.set_archived(
        agreement_id=agreement_id, user_id=current_user["_id"], archived=True)


@router.post("/{agreement_id}/unarchive", response_model=AgreementOut)
async def unarchive_agreement(
    agreement_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Put it back. Archiving is reversible by construction."""
    return await agreement_service.set_archived(
        agreement_id=agreement_id, user_id=current_user["_id"], archived=False)


@router.get("/{agreement_id}/pdf")
async def executed_pdf(
    agreement_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """Download the executed agreement with its signature record.

    Declared BEFORE `/{agreement_id}` would otherwise be reached for this
    path -- FastAPI matches in declaration order, and a route registered after
    a bare `/{id}` still wins here only because the suffix makes it more
    specific. Kept adjacent so the two are read together.

    Returns application/pdf. The body, signatures and audit log are read and
    rendered server-side; none of them travels as JSON.
    """
    ip = client_ip(request)
    pdf, filename = await agreement_service.executed_pdf(
        agreement_id, current_user["_id"],
        ip_address=ip, ip_verifiable=ip_is_verifiable(request))

    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={
            # `inline` so a party can read it without a round trip through
            # their downloads folder; the filename is still offered for saving.
            "Content-Disposition": f'inline; filename="{filename}"',
            "Cache-Control": "private, no-store",
        },
    )


@router.get("/{agreement_id}", response_model=AgreementOut)
async def get_agreement(
    agreement_id: str,
    current_user: dict = Depends(get_current_user),
):
    return await agreement_service.get_agreement(agreement_id, current_user["_id"])


@router.post("/{agreement_id}/sign", response_model=AgreementOut)
async def sign_agreement(
    agreement_id: str,
    body: SignatureSubmit,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    # D8: resolved through `client_ip`, never off the socket. Behind a proxy
    # the peer address is the PROXY's, and this value is written into the audit
    # log that the evidence certificate prints as the signer's origin.
    return await agreement_service.submit_signature(
        agreement_id=agreement_id,
        user_id=current_user["_id"],
        method=body.method.value,
        signature_data=body.signature_data,
        consent=body.consent,
        ip_address=client_ip(request),
        ip_verifiable=ip_is_verifiable(request),
    )


class _WithdrawBody(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


@router.post("/{agreement_id}/withdraw", response_model=AgreementOut)
async def withdraw_agreement(
    agreement_id: str,
    body: _WithdrawBody | None = None,
    current_user: dict = Depends(get_current_user),
):
    """The sender takes back an agreement still waiting for signatures (2026-12-09)."""
    return await agreement_service.withdraw_agreement(
        agreement_id, current_user["_id"], (body.reason if body else None))


@router.post("/{agreement_id}/decline", response_model=AgreementOut)
async def decline_agreement(
    agreement_id: str,
    body: AgreementDecline,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """Refuse to sign, ending the agreement.

    The counterpart to /sign. Without it a party could only sign or ignore, and
    `AgreementStatus.CANCELLED` was unreachable despite the UI rendering it.
    """
    # D8, as for /sign: a decline is recorded like a signature, so its origin
    # is held to the same standard.
    return await agreement_service.decline_agreement(
        agreement_id=agreement_id,
        user_id=current_user["_id"],
        reason=body.reason,
        ip_address=client_ip(request),
        ip_verifiable=ip_is_verifiable(request),
        changes=[c.model_dump() for c in body.changes] if body.changes else None,
    )


@router.post("/{agreement_id}/amendment-request", response_model=AgreementOut)
@limiter.limit(_LIMIT_SEND)
async def request_amendment(
    agreement_id: str,
    body: AmendmentRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """Ask the author to amend an EXECUTED agreement (2026-12-08).

    Nothing about the agreement changes; the author is notified and can send
    an "Amendment to ..." agreement that every party signs. Rate limited like
    a send, because it reaches another person."""
    return await agreement_service.request_amendment(
        agreement_id=agreement_id, user_id=current_user["_id"],
        changes=[c.model_dump() for c in body.changes], note=body.note)


@router.get("/{agreement_id}/prefill", response_model=AgreementPrefill)
async def prefill_followup(
    agreement_id: str,
    mode: str = Query(..., pattern="^(revise|amend)$"),
    current_user: dict = Depends(get_current_user),
):
    """The builder's starting point for a revision or an amendment."""
    return await agreement_service.prefill_followup(
        agreement_id=agreement_id, user_id=current_user["_id"], mode=mode)


@router.post("/{agreement_id}/invitations/{party_id}/reissue",
             response_model=AgreementCreated)
@limiter.limit(_LIMIT_SEND)
async def reissue_invitation(
    agreement_id: str,
    party_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """Issue a fresh link for an invited signer, and email it again.

    RATE LIMITED under the same allowance as sending, because it does the same
    outward thing: it puts a message in somebody's inbox. Without that, an
    account throttled to ten sends an hour could reissue without limit and mail
    the same person indefinitely.

    Returns the new token once, exactly as create-and-send does, and reports
    whether the email actually went out. The previous link stops working.
    """
    return await agreement_service.reissue_invitation(
        agreement_id=agreement_id, party_id=party_id,
        actor_id=current_user["_id"])


@router.post("/{agreement_id}/invitations/{party_id}/revoke",
             response_model=AgreementOut)
async def revoke_invitation(
    agreement_id: str,
    party_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Withdraw an invitation. A signature already made is not undone."""
    return await agreement_service.revoke_invitation(
        agreement_id=agreement_id, party_id=party_id,
        actor_id=current_user["_id"])


# ── Gate 3C: lawyer draft lifecycle ──────────────────────────────────────────
#
# These are the first routes that reach `create_lawyer_agreement`'s family, and
# they are deliberately NOT behind `agreements_diy_builder_enabled`. That flag
# parks the CLIENT wizard (Product B), whose templates are withdrawn; this is
# Product C, a lawyer writing their own wording for a client on their own case.
# Reading that flag here would re-couple two products parking exists to separate.
#
# `require_lawyer` is the coarse gate; the service re-checks KYC (D5) and the
# case relationship (D2) on BOTH create and send, because drafting and sending
# are separated in time and either can lapse in between.

def _require_lawyer_authoring() -> None:
    """Lawyer authoring is off (2026-12-09): it was off only in the frontend."""
    if not settings.agreements_lawyer_authoring_enabled:
        raise HTTPException(status_code=403, detail={
            "code": "lawyer_authoring_off",
            "message": "Lawyers do not write agreements in the app."})


@router.post("/drafts", response_model=AgreementOut, status_code=201)
async def create_draft(
    body: DraftCreate,
    current_user: dict = Depends(require_lawyer),
):
    _require_lawyer_authoring()
    return await agreement_service.create_draft(
        title=body.title,
        body_html=body.body_html,
        client_id=body.client_id,
        creator_id=current_user["_id"],
        case_id=body.case_id,
    )


@router.patch("/drafts/{agreement_id}", response_model=AgreementOut)
async def update_draft(
    agreement_id: str,
    body: DraftUpdate,
    current_user: dict = Depends(require_lawyer),
):
    """Autosave. DELIBERATELY NOT RATE-LIMITED (D6).

    The abuse boundary is sending, not editing: a draft reaches nobody.
    Throttling autosave would lose the lawyer's work for no safety gain.
    """
    return await agreement_service.update_draft(
        agreement_id=agreement_id,
        creator_id=current_user["_id"],
        expected_version=body.expected_version,
        title=body.title,
        body_html=body.body_html,
    )


@router.delete("/drafts/{agreement_id}", response_model=StatusResponse)
async def delete_draft(
    agreement_id: str,
    current_user: dict = Depends(require_lawyer),
):
    await agreement_service.delete_draft(
        agreement_id=agreement_id, creator_id=current_user["_id"])
    # Must match response_model. A bare {"status": ...} failed validation
    # AFTER the delete had run, so the lawyer saw a 500 for a draft that was gone.
    return StatusResponse(success=True, message="Draft deleted")


@router.post("/drafts/{agreement_id}/send", response_model=AgreementOut)
@limiter.limit(_LIMIT_SEND)
async def sign_and_send_draft(
    agreement_id: str,
    body: DraftSignAndSend,
    request: Request,
    current_user: dict = Depends(require_lawyer),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
):
    _require_lawyer_authoring()
    """Sign and send in ONE call.

    The parked wizard did this in two -- create, then sign -- and a failure
    between them left the counterparty holding an agreement its sender never
    signed, with a retry that made a second one. This is one transaction.

    RATE LIMITED HERE AND ONLY HERE (D6): this is the operation that reaches
    another person.
    """
    if not idempotency_key:
        raise HTTPException(status_code=422, detail={
            "code": "missing_idempotency_key",
            "message": "The Idempotency-Key header is required."})
    # D8: the sender's own signature is captured here, so the same resolution
    # applies as on /sign.
    return await agreement_service.sign_and_send_draft(
        agreement_id=agreement_id,
        creator_id=current_user["_id"],
        expected_version=body.expected_version,
        expected_body_sha256=body.expected_body_sha256,
        method=body.method.value,
        signature_data=body.signature_data,
        consent=body.consent,
        idempotency_key=idempotency_key,
        ip_address=client_ip(request),
        ip_verifiable=ip_is_verifiable(request),
    )
