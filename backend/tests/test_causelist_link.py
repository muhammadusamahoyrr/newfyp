"""A cause-list watch can be linked to one of the lawyer's own cases (2026-12-04).

The page's "Open case" button needs the watch's case. Linking is only allowed
to a case the lawyer is on, and the listings already found for the watch
follow the link, so their "Open case" opens the same case.
"""
import secrets

import pytest

from app.core.exceptions import AppValidationError, NotFoundError

pytestmark = pytest.mark.integration


@pytest.fixture
async def paid(mongo, monkeypatch):
    from app.services import subscription_service

    async def _is_paid(_lawyer_id):
        return True

    monkeypatch.setattr(subscription_service, "is_paid", _is_paid)
    yield
    # Leave nothing behind: a stray case here would also hold a case_number
    # (unique index) that a later test's insert could collide with.
    from app.db.collections import (
        get_cases_col, get_causelist_entries_col, get_causelist_watches_col)
    mine = {"$regex": "^CL-L-"}
    await get_cases_col().delete_many({"lawyer_id": mine})
    await get_causelist_watches_col().delete_many({"lawyer_id": mine})
    await get_causelist_entries_col().delete_many({"lawyer_id": mine})


async def _case(lawyer_id: str) -> str:
    from app.db.collections import get_cases_col
    cid = f"CL-C-{secrets.token_hex(4)}"
    # case_number is unique in the real schema; give each probe its own.
    await get_cases_col().insert_one({"_id": cid, "case_number": cid,
                                      "lawyer_id": lawyer_id, "title": "Bail matter"})
    return cid


async def _entry(watch: dict, lawyer_id: str, day: str) -> str:
    from app.db.collections import get_causelist_entries_col
    eid = f"CL-E-{secrets.token_hex(4)}"
    await get_causelist_entries_col().insert_one({
        "_id": eid, "watch_id": watch["_id"], "lawyer_id": lawyer_id, "case_id": None,
        "case_no": watch["case_no"], "hearing_date": day, "source": "lhc_regular"})
    return eid


async def test_linking_a_watch_moves_its_listings_with_it_and_unlinking_clears_both(paid):
    from app.db.collections import get_causelist_entries_col, get_causelist_watches_col
    from app.services import causelist_service as svc
    lawyer = f"CL-L-{secrets.token_hex(4)}"
    case_id = await _case(lawyer)
    watch = await svc.create_watch(lawyer, "39043/26")
    eid = await _entry(watch, lawyer, "2099-01-05")

    out = await svc.link_watch(watch["_id"], lawyer, case_id)
    assert out["case_id"] == case_id
    assert (await get_causelist_watches_col().find_one({"_id": watch["_id"]}))["case_id"] == case_id
    assert (await get_causelist_entries_col().find_one({"_id": eid}))["case_id"] == case_id

    await svc.link_watch(watch["_id"], lawyer, None)
    assert (await get_causelist_watches_col().find_one({"_id": watch["_id"]}))["case_id"] is None
    assert (await get_causelist_entries_col().find_one({"_id": eid}))["case_id"] is None


async def test_a_watch_cannot_be_linked_to_someone_elses_case_or_by_someone_else(paid):
    from app.db.collections import get_causelist_watches_col
    from app.services import causelist_service as svc
    lawyer, other = f"CL-L-{secrets.token_hex(4)}", f"CL-L-{secrets.token_hex(4)}"
    theirs = await _case(other)
    mine = await _case(lawyer)
    watch = await svc.create_watch(lawyer, "18211/25")

    with pytest.raises(AppValidationError):
        await svc.link_watch(watch["_id"], lawyer, theirs)
    with pytest.raises(NotFoundError):
        await svc.link_watch(watch["_id"], other, mine)
    with pytest.raises(NotFoundError):
        await svc.link_watch("no-such-watch", lawyer, mine)
    assert (await get_causelist_watches_col().find_one({"_id": watch["_id"]}))["case_id"] is None
