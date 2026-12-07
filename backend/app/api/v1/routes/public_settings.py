"""What every visitor may know about the platform's settings (Module 9):
the admin's announcement and whether sign-ups are open. No sign-in needed."""
from fastapi import APIRouter

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("/public")
async def public_settings():
    from app.services import platform_settings
    return await platform_settings.public_view()
