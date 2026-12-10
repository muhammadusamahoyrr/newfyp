import hashlib
import logging

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response

from app.core.config import settings
from app.core.exceptions import AuthError
from app.core.security import decode_token
from app.core.rate_limit import enforce_keyed_limit, limiter
from app.dependencies import get_current_user
from app.schemas.auth import (
    ForgotPasswordRequest,
    AuthSessionList,
    LoginRequest,
    RefreshResponse,
    RegisterRequest,
    ResendVerificationRequest,
    ResetPasswordRequest,
    TokenResponse,
    VerifyEmailRequest,
    VerifyEmailCodeRequest,
    SessionsRevoked,
)
from app.schemas.common import StatusResponse
from app.services import auth_service
from pydantic import BaseModel


class WsTicketResponse(BaseModel):
    ticket: str

router = APIRouter(prefix="/auth", tags=["auth"])
logger = logging.getLogger(__name__)

_REFRESH_MAX_AGE = settings.refresh_token_expire_days * 24 * 3600

# Behind the Next proxy every visitor shares one IP (see app/core/rate_limit.py),
# so the decorator limits on the pre-auth routes below are a loose GLOBAL
# ceiling, and the real per-person limit is keyed on the email or token.


def _bearer_token(request: Request) -> str | None:
    value = request.headers.get("Authorization", "")
    return value[7:] if value.startswith("Bearer ") else None


def _current_session_id(request: Request) -> str | None:
    token = _bearer_token(request)
    payload = decode_token(token) if token else None
    return payload.get("sid") if payload else None


def _set_refresh_cookie(response: Response, token: str) -> None:
    """Set the refresh-token cookie. `secure` is relaxed in local development
    so the cookie is stored/sent over http://localhost."""
    response.set_cookie(
        key="refresh_token",
        value=token,
        httponly=True,
        secure=settings.app_env != "development",
        samesite="strict",
        max_age=_REFRESH_MAX_AGE,
    )


@router.post("/register", response_model=StatusResponse)
@limiter.limit("30/minute")
async def register(request: Request, body: RegisterRequest, background: BackgroundTasks):
    await enforce_keyed_limit("3/minute", "register", body.email)
    user = await auth_service.register(body)
    if user.get("email_verified") is False:
        # After the response, like forgot-password: SMTP takes seconds.
        background.add_task(_send_verification_quietly, user["email"])
        return StatusResponse(success=True, message="verify_email")
    return StatusResponse(success=True, message="Account created successfully")


async def _send_verification_quietly(email: str) -> None:
    try:
        await auth_service.send_email_verification(email)
    except Exception as exc:  # noqa: BLE001 - a background task has no response to fail
        logger.warning("verification email task failed; error_type=%s", type(exc).__name__)


@router.post("/verify-email", response_model=StatusResponse)
@limiter.limit("60/minute")
async def verify_email(request: Request, body: VerifyEmailRequest):
    await enforce_keyed_limit("5/minute", "verify-email", body.token)
    await auth_service.verify_email(body.token)
    return StatusResponse(success=True, message="Email confirmed")


@router.post("/verify-email-code", response_model=StatusResponse)
@limiter.limit("30/minute")
async def verify_email_code(request: Request, body: VerifyEmailCodeRequest):
    # Keyed on the address: a code is six digits, so guesses must be slow
    # per account as well as capped at five per code.
    await enforce_keyed_limit("5/minute", "verify-email-code", body.email)
    await auth_service.verify_email_code(body.email, body.code)
    return StatusResponse(success=True, message="Email confirmed")


@router.post("/resend-verification", response_model=StatusResponse)
@limiter.limit("30/minute")
async def resend_verification(request: Request, body: ResendVerificationRequest,
                              background: BackgroundTasks):
    await enforce_keyed_limit("3/minute", "resend-verification", body.email)
    # Same answer and timing for every address (see forgot-password).
    background.add_task(_send_verification_quietly, body.email)
    return StatusResponse(success=True,
                          message="If that account still needs confirming, a new link has been sent")


@router.post("/login", response_model=TokenResponse)
@limiter.limit("60/minute")
async def login(request: Request, body: LoginRequest, response: Response):
    # 15 tries a minute per email (2026-12-08, owner's choice; was 5): a
    # person mistyping on a phone was locked out too fast. Still per email, so
    # one account's guesses never block another's sign-in.
    await enforce_keyed_limit("15/minute", "login", body.email)
    result = await auth_service.login(
        body.email,
        body.password,
        user_agent=request.headers.get("user-agent", ""),
    )
    _set_refresh_cookie(response, result["refresh_token"])
    return TokenResponse(
        access_token=result["access_token"],
        role=result["role"],
        user_id=result["user_id"],
    )


# THE REAL LIMIT IS PER REFRESH TOKEN (2026-12-02). The decorator's key falls
# back to the IP whenever the access token does not decode -- and an EXPIRED
# access token, the normal reason to refresh, does not -- while every browser
# request arrives through the Next proxy as 127.0.0.1. So "20/minute" was one
# bucket for every user: twenty refreshes a minute site-wide (or one script)
# and everyone's refresh got 429 and they were signed out. The decorator stays
# as a loose global ceiling; the keyed limit is what one session may use.
_REFRESH_GLOBAL = "600/minute"
_REFRESH_PER_TOKEN = "20/minute"


@router.post("/refresh", response_model=RefreshResponse)
@limiter.limit(_REFRESH_GLOBAL)
async def refresh(request: Request, response: Response):
    token = request.cookies.get("refresh_token")
    if not token:
        raise AuthError("Refresh token missing")
    # Keyed on a HASH: the bearer secret itself never becomes a store key.
    await enforce_keyed_limit(_REFRESH_PER_TOKEN, "refresh",
                              hashlib.sha256(token.encode()).hexdigest())
    result = await auth_service.refresh(token, _bearer_token(request))
    _set_refresh_cookie(response, result["refresh_token"])
    return RefreshResponse(access_token=result["access_token"])


@router.post("/ws-ticket", response_model=WsTicketResponse)
@limiter.limit("20/minute")
async def ws_ticket(request: Request, current_user: dict = Depends(get_current_user)):
    """Exchange a valid access token for a one-time, 60-second WebSocket ticket."""
    from app.core.ws_ticket import create_ticket
    return {"ticket": await create_ticket(
        current_user["_id"], current_user, _current_session_id(request))}


@router.post("/logout", response_model=StatusResponse)
async def logout(request: Request, response: Response):
    token = request.cookies.get("refresh_token")
    try:
        await auth_service.logout(token, _bearer_token(request))
    finally:
        # Local cleanup must happen even if durable revocation is unavailable.
        response.delete_cookie("refresh_token")
    return StatusResponse(success=True, message="Logged out")


@router.get("/sessions", response_model=AuthSessionList)
async def sessions(request: Request, current_user: dict = Depends(get_current_user)):
    from app.services import auth_sessions
    items = await auth_sessions.list_active(current_user["_id"], _current_session_id(request))
    # The list stops at 100; the count is every active session.
    total = await auth_sessions.count_active(current_user["_id"])
    return {"items": items, "total": max(total, len(items))}


@router.post("/sessions/revoke-all", response_model=SessionsRevoked)
async def revoke_all_sessions(
    response: Response,
    current_user: dict = Depends(get_current_user),
):
    revoked = await auth_service.logout_all(current_user["_id"])
    response.delete_cookie("refresh_token")
    return {"revoked": revoked}


@router.delete("/sessions/{session_id}", response_model=StatusResponse)
async def revoke_session(
    session_id: str,
    request: Request,
    response: Response,
    current_user: dict = Depends(get_current_user),
):
    from app.services import auth_sessions
    await auth_sessions.revoke_owned(session_id, current_user["_id"])
    if session_id == _current_session_id(request):
        response.delete_cookie("refresh_token")
    return StatusResponse(success=True, message="Session revoked")


async def _forgot_password_quietly(email: str) -> None:
    # A background task has no response to fail, so log instead of raising.
    try:
        await auth_service.forgot_password(email)
    except Exception as exc:  # noqa: BLE001 — never surface, never crash the worker
        logger.warning("forgot-password background task failed; error_type=%s", type(exc).__name__)


@router.post("/forgot-password", response_model=StatusResponse)
@limiter.limit("30/minute")
async def forgot_password(request: Request, body: ForgotPasswordRequest, background: BackgroundTasks):
    await enforce_keyed_limit("3/minute", "forgot-password", body.email)
    # The lookup, token write and SMTP send run AFTER the response is sent.
    # Awaiting them here returned instantly for unknown emails and slowly for
    # real accounts, so the response time revealed who has an account even
    # though the text is identical.
    background.add_task(_forgot_password_quietly, body.email)
    return StatusResponse(
        success=True,
        message="If that email exists, a reset link has been sent",
    )


@router.post("/reset-password", response_model=StatusResponse)
@limiter.limit("60/minute")
async def reset_password(request: Request, body: ResetPasswordRequest):
    await enforce_keyed_limit("5/minute", "reset-password", body.token)
    await auth_service.reset_password(body.token, body.new_password)
    return StatusResponse(success=True, message="Password updated successfully")
