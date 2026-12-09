"""Read receipts for appointment threads. See services/appointment_thread_reads."""
from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from app.dependencies import get_current_user
from app.services import appointment_thread_reads

# Its own prefix, so it cannot collide with a parameter of /appointments.
router = APIRouter(prefix="/appointment-threads", tags=["appointment-threads"])


@router.get("/summary")
async def thread_summary(ids: str = Query("", max_length=4000), current_user: dict = Depends(get_current_user)):
    return await appointment_thread_reads.summary([i.strip() for i in ids.split(",")], current_user)


class ReadBody(BaseModel):
    # The newest message the reader had loaded (2026-12-09); optional.
    up_to: datetime | None = None


@router.post("/{appointment_id}/read")
async def mark_thread_read(appointment_id: str, body: ReadBody | None = None,
                           current_user: dict = Depends(get_current_user)):
    return await appointment_thread_reads.mark_read(
        appointment_id, current_user, up_to=(body.up_to if body else None))
