"""The lawyers' template library from the server, under the admin's
choices (2026-12-09)."""
from __future__ import annotations

import pytest

from app.core.exceptions import AppValidationError
from app.services import lawyer_library as lib

ADMIN = {"_id": "ll-admin", "role": "admin"}
LAWYER = {"_id": "ll-lawyer", "role": "lawyer"}


def test_the_library_has_the_44_templates_with_bodies():
    items = lib.library()
    assert len(items) == 44
    assert all(isinstance(t["id"], int) and t["html"] and t["name"] for t in items)
    assert len({t["id"] for t in items}) == 44


@pytest.fixture
async def world(mongo):
    from app.services.template_access import _col
    await _col().delete_many({"_id": {"$regex": "^lib_"}, "updated_by": ADMIN["_id"]})
    yield
    await _col().delete_many({"_id": {"$regex": "^lib_"}, "updated_by": ADMIN["_id"]})


async def test_by_default_a_lawyer_gets_all_44_with_text(world):
    out = await lib.for_lawyer(LAWYER)
    assert len(out) == 44 and all(o["html"] and not o["locked"] for o in out)


async def test_hidden_is_left_out_and_a_plan_locks_the_text(world):
    await lib.set_flag(ADMIN, "lib_1", audience="hidden")
    await lib.set_flag(ADMIN, "lib_2", plan="firm")
    out = {o["id"]: o for o in await lib.for_lawyer(LAWYER)}
    assert 1 not in out, "hidden"
    assert out[2]["locked"] is True and out[2]["html"] is None and out[2]["plan"] == "firm"
    assert out[3]["html"], "others untouched"
    await lib.set_flag(ADMIN, "lib_1", audience="lawyers")
    assert 1 in {o["id"] for o in await lib.for_lawyer(LAWYER)}


async def test_flags_are_validated(world):
    with pytest.raises(AppValidationError):
        await lib.set_flag(ADMIN, "lib_999", audience="hidden")
    with pytest.raises(AppValidationError):
        await lib.set_flag(ADMIN, "lib_1", audience="everyone")
    with pytest.raises(AppValidationError):
        await lib.set_flag(ADMIN, "lib_1", plan="gold")


async def test_admin_list_has_the_library_rows(world):
    from app.services import template_access
    rows = [r for r in await template_access.admin_list() if r["source"] == "library"]
    assert len(rows) == 44 and all(r["audience"] == "lawyers" and r["plan"] == "free" for r in rows)


async def test_the_route_is_for_lawyers():
    from app.api.v1.routes import documents as droutes
    import inspect
    assert "require_lawyer" in inspect.getsource(droutes.list_lawyer_templates)
