import logging
from datetime import datetime

import aiosmtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from app.core.config import settings

logger = logging.getLogger(__name__)


async def _send(to: str, subject: str, html: str) -> bool:
    """Send an email. Returns False (and logs a warning) when SMTP is not
    configured; raises on a real delivery failure so callers can decide
    whether the operation must fail loudly."""
    if not settings.smtp_user:
        logger.warning("SMTP not configured; email was not sent")
        return False

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = settings.email_from
    msg["To"] = to
    msg.attach(MIMEText(html, "html"))

    try:
        await aiosmtplib.send(
            msg,
            hostname=settings.smtp_host,
            port=settings.smtp_port,
            username=settings.smtp_user,
            password=settings.smtp_password,
            start_tls=True,
        )
    except Exception as exc:
        # Recipient addresses are personal data and SMTP errors can expose host
        # details. Callers need the exception; logs need only a safe category.
        logger.error("Email delivery failed; error_type=%s", type(exc).__name__)
        raise
    return True


async def send_verification_email(email: str, token: str, code: str | None = None) -> bool:
    # Fragment for the same reason as the reset link: never sent to a server.
    url = f"{settings.frontend_url}/verify-email#token={token}"
    code_part = "" if not code else f"""
    <p>Or enter this code on the sign-in page:</p>
    <p style="font-size:26px;font-weight:700;letter-spacing:6px;font-family:monospace">{code}</p>
    """
    html = f"""
    <h2>Confirm your email — Attorney.AI</h2>
    <p>Click the link below to confirm this is your email address. The link and code expire in 24 hours.</p>
    <a href="{url}">{url}</a>
    {code_part}
    <p>If you did not create an Attorney.AI account, ignore this email.</p>
    """
    return await _send(email, "Confirm your Attorney.AI email", html)


async def send_password_reset_email(email: str, token: str) -> bool:
    # Fragment, not query string: a fragment is never sent to a server, so the
    # secret stays out of access/proxy logs and Referer headers (the page reads
    # it and then strips it from the address bar). Same pattern as /sign links.
    reset_url = f"{settings.frontend_url}/reset-password#token={token}"
    html = f"""
    <h2>Password Reset — Attorney.AI</h2>
    <p>Click the link below to reset your password. This link expires in 1 hour.</p>
    <a href="{reset_url}">{reset_url}</a>
    <p>If you did not request this, ignore this email.</p>
    """
    return await _send(email, "Reset your Attorney.AI password", html)


def classify_delivery_error(exc: Exception) -> str:
    """A stable, non-identifying reason code for a failed send.

    The caller stores this and the UI renders it, so it must never carry the
    SMTP text: that names the recipient and the relay host. What it must carry
    is the DIFFERENCE between failures, because they need different actions.
    "delivery_failed" for everything told the sender nothing -- a provider's
    daily cap, a temporary deferral and a permanent rejection all looked the
    same, and the first two resolve by waiting while the third never does.
    """
    code = getattr(exc, "code", None)
    text = str(getattr(exc, "message", "") or exc)

    # 550 5.4.5 from Gmail: the account has sent as much as it may today.
    # Nothing is wrong with the message or the address.
    if "5.4.5" in text or "sending limit" in text.lower():
        return "provider_daily_limit"
    # 4xx is SMTP for "try later".
    if isinstance(code, int) and 400 <= code < 500:
        return "provider_temporarily_unavailable"
    if isinstance(code, int) and 500 <= code < 600:
        return "rejected_by_provider"
    return "delivery_failed"


async def send_agreement_notification_email(
    email: str,
    *,
    title: str,
    sender_name: str,
    recipient_name: str | None = None,
) -> bool:
    """Tell a REGISTERED party that an agreement is waiting for them.

    NO TOKEN, AND THAT IS THE POINT. This person has an account, so the way in
    is their own login. Emailing a bearer link to somebody who can already
    authenticate would create a second, weaker path to the same signature --
    one that works for anyone who reads their inbox, and that the audit trail
    would record as an unverified signer.

    It exists because an in-app notification only arrives if the recipient
    happens to log in. Nothing prompts them to. A counterparty can sit unaware
    of an agreement for days, which reads as the product having done nothing.

    Returns False when SMTP is unconfigured; raises on a real delivery failure.
    The caller treats both as non-fatal: the in-app notification is the record
    of record, and this is the nudge towards it.
    """
    link = f"{settings.frontend_url}/agreements"
    greeting = f"Hello {_esc(recipient_name)}," if recipient_name else "Hello,"
    html = f"""
    <h2>An agreement is waiting for your signature</h2>
    <p>{greeting}</p>
    <p><strong>{_esc(sender_name)}</strong> has sent you
       &ldquo;{_esc(title)}&rdquo; to sign on Attorney.AI.</p>
    <p><a href="{link}">Open your Agreements page</a></p>
    <p>Sign in with your usual account to read it and sign. This message
       contains no signing link, so forwarding it gives nobody access.</p>
    """
    return await _send(
        email, f"{sender_name} sent you “{title}” to sign", html)


async def send_document_pdf_email(to: str, *, name: str | None, title: str,
                                  version: int | str, pdf: bytes, filename: str) -> bool:
    """The owner's own copy of one document version, PDF attached (2026-12-10).
    Same contract as `_send`: False when SMTP is not configured."""
    if not settings.smtp_user:
        logger.warning("SMTP not configured; email was not sent")
        return False
    from email.mime.application import MIMEApplication
    msg = MIMEMultipart("mixed")
    msg["Subject"] = f"Your document: {title} (version {version})"[:200]
    msg["From"] = settings.email_from
    msg["To"] = to
    body = (f"<p>Assalam-o-Alaikum {_esc(name or '')},</p>"
            f"<p>Attached is <b>{_esc(title)}</b>, version {_esc(str(version))}, as you asked from Attorney.AI.</p>"
            "<p>This is a draft unless it has been signed and completed as the law requires. "
            "Have a lawyer check it before you rely on it.</p>")
    msg.attach(MIMEText(body, "html"))
    part = MIMEApplication(pdf, _subtype="pdf")
    part.add_header("Content-Disposition", "attachment", filename=filename)
    msg.attach(part)
    try:
        await aiosmtplib.send(msg, hostname=settings.smtp_host, port=settings.smtp_port,
                              username=settings.smtp_user, password=settings.smtp_password, start_tls=True)
    except Exception as exc:
        logger.error("Email delivery failed; error_type=%s", type(exc).__name__)
        raise
    return True


def _esc(value: str | None) -> str:
    """Escape a value before it goes into the HTML body.

    Every field below is attacker-influenced: a signer's name and an agreement
    title are typed by a user, and this template is HTML. Without escaping, a
    title containing a tag would be rendered as markup in someone else's inbox.
    """
    from html import escape
    return escape(value or "", quote=True)


async def send_agreement_invitation_email(
    email: str,
    *,
    token: str,
    title: str,
    sender_name: str,
    signer_name: str | None = None,
    expires_at: "datetime | None" = None,
) -> bool:
    """Invite someone with no account to sign one agreement.

    THE AGREEMENT TEXT IS NOT IN HERE, deliberately. This carries the title, who
    is asking, and a one-time link. The instrument itself stays behind that
    link, where the token is single-use and the read is recorded -- an emailed
    copy would be a second version of a legal document, in a channel that
    forwards and archives it, with no relationship to the one actually signed.

    THE LINK IS BEARER AUTHORITY. Anyone holding it can sign that slot, which is
    why the message says so plainly rather than implying the recipient is
    identified. `invitation_token.DEFAULT_TTL_DAYS` bounds the exposure.

    Returns False when SMTP is unconfigured (the caller falls back to handing
    the link to the sender); raises on a real delivery failure.
    """
    # A fragment is never sent to the frontend server or in an HTTP referrer.
    # The signing page reads it once and immediately scrubs the address bar.
    link = f"{settings.frontend_url}/sign#token={token}"
    greeting = f"Hello {_esc(signer_name)}," if signer_name else "Hello,"
    expiry_line = ""
    if expires_at:
        # Pakistan's date (2026-12-09), not UTC's.
        from datetime import timezone as _tz
        from app.core.pkt import PKT
        at = expires_at if expires_at.tzinfo else expires_at.replace(tzinfo=_tz.utc)
        expiry_line = (f"<p>This link stops working for signing on "
                       f"{at.astimezone(PKT).strftime('%d %b %Y')}.</p>")
    html = f"""
    <h2>An agreement is waiting for your signature</h2>
    <p>{greeting}</p>
    <p><strong>{_esc(sender_name)}</strong> has asked you to sign
       &ldquo;{_esc(title)}&rdquo; on Attorney.AI.</p>
    <p><a href="{link}">Review and sign the agreement</a></p>
    <p>You do not need an account. Opening the link shows you the agreement and
       lets you sign your part of it.</p>
    {expiry_line}
    <p>Anyone with this link can sign in your name, so do not forward it. We do
       not verify the identity of whoever signs.</p>
    <p>If you were not expecting this, you can ignore this email and nothing
       will be signed.</p>
    """
    return await _send(
        email, f"{sender_name} asked you to sign “{title}”", html)


async def send_agreement_executed_email(email: str, *, title: str,
                                        signer_name: str | None = None) -> bool:
    """Tell an invited (no-account) signer the agreement is fully signed.

    No link and no document here, as with the invitation: the copy stays behind
    the signing link they already hold, which keeps working for reading and
    downloading once they have signed."""
    greeting = f"Hello {_esc(signer_name)}," if signer_name else "Hello,"
    html = f"""
    <h2>Your agreement is fully signed</h2>
    <p>{greeting}</p>
    <p>Everyone has now signed &ldquo;{_esc(title)}&rdquo; on Attorney.AI.</p>
    <p>Open the signing link from your earlier email to read it and download
       the signed copy. It keeps working for that after the signing window.</p>
    """
    return await _send(email, f"“{title}” is fully signed", html)


async def send_kyc_result_email(
    email: str, approved: bool, reason: str | None = None
) -> bool:
    if approved:
        html = """
        <h2>KYC Approved — Attorney.AI</h2>
        <p>Your lawyer profile has been verified. You can now receive cases on the platform.</p>
        """
        subject = "Your Attorney.AI lawyer profile is verified"
    else:
        html = f"""
        <h2>KYC Rejected — Attorney.AI</h2>
        <p>Your verification could not be completed.</p>
        <p><strong>Reason:</strong> {reason or 'Not specified'}</p>
        <p>Please update your profile and resubmit.</p>
        """
        subject = "Attorney.AI verification update"

    return await _send(email, subject, html)
