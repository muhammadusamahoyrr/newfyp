"""Review QA fixes (2026-12-09).

Ratings: a hidden review stops counting and showing; a client withdraws their
own; a lawyer reports one; over-long comments are refused, not cut.
Document reviews: ending an engagement leaves a quick review alone; accept
re-checks the lawyer; decline is refused after the window; the review
decision closes the quick request; unanswered review requests expire.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

import pytest

from app.core.exceptions import ConflictError, ForbiddenError, NotFoundError

pytestmark = pytest.mark.integration


@pytest.fixture
async def w(mongo):
    from app.db.collections import get_lawyer_reviews_col, get_users_col
    tag = secrets.token_hex(4)
    ids = {"lawyer": f"RQ-L-{tag}", "c1": f"RQ-C1-{tag}", "c2": f"RQ-C2-{tag}"}
    await get_users_col().insert_many([
        {"_id": ids["lawyer"], "role": "lawyer", "full_name": "Adv Q", "email": f"l{tag}@x.test", "is_active": True,
         "lawyer_profile": {"rating": 4.8, "total_reviews": 47}},
        {"_id": ids["c1"], "role": "client", "full_name": "Sana Riaz", "email": f"a{tag}@x.test"},
        {"_id": ids["c2"], "role": "client", "full_name": "Omar Khan", "email": f"b{tag}@x.test"},
    ])
    now = datetime.now(timezone.utc)
    await get_lawyer_reviews_col().insert_many([
        {"_id": f"r1-{tag}", "lawyer_id": ids["lawyer"], "client_id": ids["c1"], "stars": 5, "comment": "Great", "created_at": now},
        {"_id": f"r2-{tag}", "lawyer_id": ids["lawyer"], "client_id": ids["c2"], "stars": 1, "comment": "CNIC 12345", "created_at": now},
    ])
    ids.update(r1=f"r1-{tag}", r2=f"r2-{tag}")
    yield ids
    await get_users_col().delete_many({"_id": {"$in": [ids["lawyer"], ids["c1"], ids["c2"]]}})
    await get_lawyer_reviews_col().delete_many({"lawyer_id": ids["lawyer"]})


async def _rating(uid):
    from app.db.collections import get_users_col
    p = (await get_users_col().find_one({"_id": uid}))["lawyer_profile"]
    return p["rating"], p["total_reviews"]


async def test_report_hide_and_withdraw(w):
    from app.services import lawyer_service as ls
    await ls.report_review(w["r2"], w["lawyer"], "It contains a CNIC number")
    queue = await ls.admin_reported_reviews()
    assert any(r["id"] == w["r2"] for r in queue)
    with pytest.raises(NotFoundError):          # only the reviewed lawyer reports
        await ls.report_review(w["r1"], "someone-else", "no")
    await ls.admin_moderate_review(w["r2"], "admin-1", hide=True)
    assert await _rating(w["lawyer"]) == (5.0, 1)
    page = await ls.list_reviews(w["lawyer"], page=1, page_size=10)
    assert [i["id"] for i in page["items"]] == [w["r1"]]
    await ls.delete_own_review(w["lawyer"], w["c1"])
    assert await _rating(w["lawyer"]) == (0.0, 0)
    mine = await ls.my_reviews(w["lawyer"])
    assert mine["items"] == []


def test_long_comments_are_refused_not_cut():
    from pydantic import ValidationError
    from app.schemas.lawyer import LawyerReview
    with pytest.raises(ValidationError):
        LawyerReview(stars=4, comment="x" * 1001)


def test_seeds_write_no_rating_without_reviews():
    from pathlib import Path
    root = Path(__file__).resolve().parents[1]
    seeds = (root / "seed_lawyers.py").read_text(encoding="utf8")
    assert '"rating":       4.8' not in seeds and '"total_reviews": 47' not in seeds
    for rel in ("scripts/seed_demo_lawyers.py", "scripts/seed_demo_subtype_lawyers.py"):
        text = (root / rel).read_text(encoding="utf8")
        assert '"rating": 0.0' in text and '"total_reviews": 0,' in text


async def test_an_ended_engagement_leaves_a_quick_review_alone(mongo):
    from app.db.collections import get_documents_col
    from app.services import document_transitions as tx
    tag = secrets.token_hex(4)
    doc = {"_id": f"QD-{tag}", "client_id": f"QC-{tag}", "submitted_to": f"QL-{tag}",
           "review_status": "submitted", "quick_review_id": "qr-1", "schema_version": 2}
    await get_documents_col().insert_one(doc)
    try:
        n = await tx.end_reviews_for_engagement(client_id=doc["client_id"], lawyer_id=doc["submitted_to"],
                                                case_id=None, engagement_id=f"E-{tag}")
        assert n == 0
        assert (await get_documents_col().find_one({"_id": doc["_id"]}))["review_status"] == "submitted"
    finally:
        await get_documents_col().delete_one({"_id": doc["_id"]})


async def test_quick_accept_rechecks_and_decline_respects_the_window(mongo):
    from app.db.collections import get_users_col
    from app.services import quick_review as qr
    tag = secrets.token_hex(4)
    lawyer = f"QL2-{tag}"
    await get_users_col().insert_one({"_id": lawyer, "role": "lawyer", "is_active": True,
                                      "lawyer_profile": {"kyc_verified": False}})
    now = datetime.now(timezone.utc)
    rid = f"QR-{tag}"
    await qr._col().insert_one({"_id": rid, "lawyer_id": lawyer, "client_id": f"QC2-{tag}", "doc_id": f"QD2-{tag}",
                                "status": qr.OPEN, "expires_at": now + timedelta(hours=5), "created_at": now,
                                "version": 1, "pdf_sha256": "x" * 64})
    try:
        with pytest.raises((ForbiddenError, ConflictError)):
            await qr.accept(lawyer_id=lawyer, request_id=rid)
        await qr._col().update_one({"_id": rid}, {"$set": {"expires_at": now - timedelta(minutes=1)}})
        with pytest.raises(ConflictError):
            await qr.decline(lawyer_id=lawyer, request_id=rid)
        assert (await qr._col().find_one({"_id": rid}))["status"] == qr.EXPIRED
    finally:
        await get_users_col().delete_one({"_id": lawyer})
        await qr._col().delete_one({"_id": rid})


async def test_the_review_decision_closes_the_quick_request(mongo):
    from app.services import quick_review as qr
    tag = secrets.token_hex(4)
    rid = f"QR3-{tag}"
    await qr._col().insert_one({"_id": rid, "doc_id": f"QD3-{tag}", "status": qr.ACCEPTED,
                                "lawyer_id": "l", "client_id": "c", "created_at": datetime.now(timezone.utc)})
    try:
        await qr.close_for_document(f"QD3-{tag}", "completed")
        assert (await qr._col().find_one({"_id": rid}))["status"] == qr.COMPLETED
    finally:
        await qr._col().delete_one({"_id": rid})
