"""A Bar number already used by another lawyer is a clear 409, not a 500
"Internal server error" at the end of the profile wizard (2026-12-10)."""
import secrets
from datetime import datetime, timezone

import pytest

from app.core.exceptions import ConflictError

pytestmark = pytest.mark.integration


async def test_a_taken_bar_number_is_refused_with_a_reason(app_indexes):
    from app.db.collections import get_users_col
    from app.services import user_service

    tag = secrets.token_hex(4)
    a, b = f"BAR-A-{tag}", f"BAR-B-{tag}"
    bar = f"TST-{tag}".upper()
    now = datetime.now(timezone.utc)
    await get_users_col().insert_many([
        {"_id": a, "role": "lawyer", "is_active": True, "email": f"bar-a-{tag}@test.invalid",
         "full_name": "Adv A", "created_at": now, "lawyer_profile": {"bar_number": bar}},
        {"_id": b, "role": "lawyer", "is_active": True, "email": f"bar-b-{tag}@test.invalid",
         "full_name": "Adv B", "created_at": now, "lawyer_profile": {}},
    ])
    try:
        with pytest.raises(ConflictError) as e:
            await user_service.update_lawyer_profile(b, {"bar_number": bar})
        assert e.value.status_code == 409
        assert "Bar number is already registered" in e.value.detail
        row = await get_users_col().find_one({"_id": b})
        assert not (row.get("lawyer_profile") or {}).get("bar_number"), "the clash was written"
    finally:
        await get_users_col().delete_many({"_id": {"$in": [a, b]}})


async def test_the_wizard_can_ask_before_the_last_step(app_indexes):
    from app.db.collections import get_users_col
    from app.services import user_service

    tag = secrets.token_hex(4)
    a, b = f"BARC-A-{tag}", f"BARC-B-{tag}"
    bar = f"CHK-{tag}".upper()
    now = datetime.now(timezone.utc)
    await get_users_col().insert_many([
        {"_id": a, "role": "lawyer", "is_active": True, "email": f"barc-a-{tag}@test.invalid",
         "full_name": "Adv A", "created_at": now, "lawyer_profile": {"bar_number": bar}},
        {"_id": b, "role": "lawyer", "is_active": True, "email": f"barc-b-{tag}@test.invalid",
         "full_name": "Adv B", "created_at": now, "lawyer_profile": {}},
    ])
    try:
        assert await user_service.bar_number_taken(b, bar) is True
        assert await user_service.bar_number_taken(a, bar) is False, "my own number counted as taken"
        assert await user_service.bar_number_taken(b, f"FREE-{tag}") is False
    finally:
        await get_users_col().delete_many({"_id": {"$in": [a, b]}})
