"""My Cases offers Delete on a row (2026-12-04).

A client may delete only their own case that never went anywhere: no lawyer,
nothing linked (hire request, meeting, fee, document, agreement), no messages
or hearings, and not closed. Anything with a history stays a record.
"""
from __future__ import annotations

import pytest

from app.core.exceptions import ConflictError, NotFoundError
from app.db import collections as cols
from app.services import case_service

CLIENT = "client-1"
CASE_ID = "case-1"


class FakeCaseRepo:
    def __init__(self, case):
        self.cases = {case["_id"]: case}
        self.deletes = []

    async def find_by_id(self, case_id):
        case = self.cases.get(case_id)
        return dict(case) if case else None

    async def delete_one(self, filter):
        self.deletes.append(filter)
        case = self.cases.get(filter["_id"])
        if not case or case.get("client_id") != filter["client_id"] or case.get("lawyer_id"):
            return False
        del self.cases[filter["_id"]]
        return True


class FakeCol:
    def __init__(self, rows=()):
        self.rows = list(rows)

    async def find_one(self, filter, projection=None):
        return next((r for r in self.rows if r.get("case_id") == filter.get("case_id")), None)


@pytest.fixture
def linked(monkeypatch):
    """Every linked collection, empty unless a test puts a row in one."""
    store = {name: FakeCol() for _, name in case_service._CASE_LINKED}
    for name, col in store.items():
        monkeypatch.setattr(cols, name, lambda col=col: col)
    return store


def make_repo(monkeypatch, **over):
    case = {"_id": CASE_ID, "client_id": CLIENT, "lawyer_id": None, "status": "draft", "title": "no", **over}
    repo = FakeCaseRepo(case)
    monkeypatch.setattr(case_service, "case_repo", repo)
    return repo


async def test_a_bare_case_is_deleted(monkeypatch, linked):
    repo = make_repo(monkeypatch, status="open")
    assert await case_service.delete_case_for_client(CASE_ID, CLIENT) == {"deleted": True, "id": CASE_ID}
    assert CASE_ID not in repo.cases
    # The delete itself re-checks owner, no lawyer and not closed.
    f = repo.deletes[0]
    assert f["client_id"] == CLIENT and "lawyer_id" in f and "status" in f


async def test_someone_elses_case_reads_as_missing(monkeypatch, linked):
    repo = make_repo(monkeypatch)
    with pytest.raises(NotFoundError):
        await case_service.delete_case_for_client(CASE_ID, "client-2")
    assert CASE_ID in repo.cases


@pytest.mark.parametrize("over", [
    {"lawyer_id": "L1"},
    {"status": "closed"},
    {"messages": [{"text": "hi"}]},
    {"hearing_dates": [{"date": "2026-12-10"}]},
])
async def test_a_case_with_history_is_kept(monkeypatch, linked, over):
    repo = make_repo(monkeypatch, **over)
    with pytest.raises(ConflictError):
        await case_service.delete_case_for_client(CASE_ID, CLIENT)
    assert CASE_ID in repo.cases


@pytest.mark.parametrize("label,name", case_service._CASE_LINKED)
async def test_a_case_with_anything_linked_is_kept_and_says_what(monkeypatch, linked, label, name):
    repo = make_repo(monkeypatch)
    linked[name].rows.append({"_id": "x", "case_id": CASE_ID})
    with pytest.raises(ConflictError) as err:
        await case_service.delete_case_for_client(CASE_ID, CLIENT)
    assert label in str(err.value)
    assert CASE_ID in repo.cases
