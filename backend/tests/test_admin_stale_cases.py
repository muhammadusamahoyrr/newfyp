"""Admin "not moving" cases (2026-12-05).

The dashboard counted "9 cases not moving" from its first 100 cases (open,
in progress, waiting for a lawyer) while Case tracking said "10" for one page
of rows, drafts included. The server now answers with one definition: a live
case (not a draft, not ended) with no update for 30+ days.
"""
import secrets
from datetime import datetime, timedelta, timezone

import pytest


def test_the_route_takes_the_stale_filter():
    from app.api.v1.routes.admin import router
    route = next(r for r in router.routes if getattr(r, "path", "") .endswith("/cases") and "GET" in r.methods)
    assert any(p.name == "stale" for p in route.dependant.query_params)


@pytest.mark.integration
async def test_stale_means_live_and_untouched_for_30_days(mongo):
    from app.db.collections import get_cases_col
    from app.services import admin_service
    t = secrets.token_hex(4)
    now = datetime.now(timezone.utc)
    old, fresh = now - timedelta(days=45), now - timedelta(days=3)
    row = lambda n, status, updated, created=None: {
        "_id": f"STALE-{n}-{t}", "case_number": f"STL-{t}-{n}", "title": f"stale probe {t} {n}",
        "status": status, "updated_at": updated, "created_at": created or updated, "client_id": "C"}
    rows = [
        row(1, "open", old), row(2, "in_progress", old), row(3, "pending_lawyer", old),   # counted
        row(4, "open", fresh),                                                         # moved recently
        row(5, "draft", old),                                                          # a client's draft
        row(6, "closed", old), row(7, "dismissed", old),                               # ended
        row(8, "open", None, created=old),                                             # never updated, filed long ago
    ]
    await get_cases_col().insert_many(rows)
    try:
        got = await admin_service.list_admin_cases(1, 100, None, f"stale probe {t}", stale=True)
        assert sorted(c["_id"] for c in got["items"]) == sorted(f"STALE-{n}-{t}" for n in (1, 2, 3, 8))
        assert got["total"] == 4

        # With a status: only that live status, and an ended one is never stale.
        opened = await admin_service.list_admin_cases(1, 100, "open", f"stale probe {t}", stale=True)
        assert sorted(c["_id"] for c in opened["items"]) == [f"STALE-1-{t}", f"STALE-8-{t}"]
        closed = await admin_service.list_admin_cases(1, 100, "closed", f"stale probe {t}", stale=True)
        assert closed["total"] == 0

        # Without the filter nothing is hidden.
        every = await admin_service.list_admin_cases(1, 100, None, f"stale probe {t}")
        assert every["total"] == 8
    finally:
        await get_cases_col().delete_many({"_id": {"$in": [r["_id"] for r in rows]}})
