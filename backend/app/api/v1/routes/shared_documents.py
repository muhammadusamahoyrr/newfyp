"""Opening a shared document link (Module 6). No sign-in: the link IS the
permission. Rate limited, never cached, never indexed. Any link that does not
work (unknown, expired, revoked) answers the same 404."""
from fastapi import APIRouter, Request, Response

from app.core.rate_limit import limiter

router = APIRouter(prefix="/share", tags=["share"])


@router.get("/{token}")
@limiter.limit("30/minute")
async def open_shared_document(token: str, request: Request):
    from app.services import share_links
    data, row = await share_links.open_link(token)
    return Response(content=data, media_type="application/pdf", headers={
        "Content-Disposition": 'inline; filename="shared-document.pdf"',
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "Referrer-Policy": "no-referrer",
    })
