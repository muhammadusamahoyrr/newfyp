"""Dashboard calendar (2026-12-05): appointments per day of one month.

Counts only, inside the month's edges (December rolls into the next year),
and the route is admin-only.
"""
import secrets
from datetime import datetime, timezone

import pytest


def test_the_route_is_admin_only_and_checks_the_month():
    from app.api.v1.routes.admin import router
    from app.dependencies import require_admin
    route = next(r for r in router.routes if getattr(r, "path", "").endswith("/appointments/per-day"))
    assert any(d.call is require_admin for d in route.dependant.dependencies)
    import re
    pattern = next(p for p in route.dependant.query_params if p.name == "month")
    rx = next(m.pattern for m in pattern.field_info.metadata if hasattr(m, "pattern"))
    assert re.match(rx, "2026-12") and not re.match(rx, "2026-13") and not re.match(rx, "26-1")


@pytest.mark.integration
async def test_counts_per_day_inside_the_month_only(mongo):
    from app.db.collections import get_appointments_col
    from app.services import admin_service
    t = secrets.token_hex(4)
    U = lambda *a: datetime(*a, tzinfo=timezone.utc)
    rows = [
        {"_id": f"APD-1-{t}", "scheduled_at": U(2031, 12, 4, 10), "status": "confirmed", "notes": "private", "client_id": "C"},
        {"_id": f"APD-2-{t}", "scheduled_at": U(2031, 12, 4, 15), "status": "pending", "notes": "private", "client_id": "C"},
        {"_id": f"APD-3-{t}", "scheduled_at": U(2031, 12, 31, 23, 30), "status": "pending"},
        {"_id": f"APD-4-{t}", "scheduled_at": U(2032, 1, 1, 0, 0), "status": "pending"},
        {"_id": f"APD-5-{t}", "scheduled_at": U(2031, 11, 30, 23, 59), "status": "pending"},
        {"_id": f"APD-6-{t}", "scheduled_at": U(2032, 2, 10, 9), "status": "pending"},
    ]
    for r in rows:   # active rows need their own slot (uniq_appointment_lawyer_slot)
        r["occupied_slots"] = [r["_id"]]
    await get_appointments_col().insert_many(rows)
    try:
        dec = await admin_service.appointments_per_day(2031, 12)
        assert dec == {"2031-12-04": 2, "2031-12-31": 1}
        jan = await admin_service.appointments_per_day(2032, 1)
        assert jan == {"2032-01-01": 1}
        assert all(isinstance(v, int) for v in dec.values())
    finally:
        await get_appointments_col().delete_many({"_id": {"$in": [r["_id"] for r in rows]}})
