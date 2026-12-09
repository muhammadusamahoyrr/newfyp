"""RevisionRepository — the CAS spine of the DOCUMENTS_V2 revision chain.

Every method here is a single-document conditional write. The correctness of
the whole model rests on these predicates: version reservation is an atomic
counter, promotion and heartbeat both key on (owner, fence, status), and a
steal advances the fence so a resumed stale worker can no longer win.

DORMANT until DOCUMENTS_V2 is flipped.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from pymongo import ReturnDocument

from app.db.collections import get_document_revisions_col, get_documents_col

# Lease parameters (v5.1 §4). Tunable; heartbeat < TTL, steal only past TTL+GRACE.
LEASE_TTL_SECONDS = 120
HEARTBEAT_SECONDS = 30
GRACE_SECONDS = 30


def _now() -> datetime:
    return datetime.now(timezone.utc)


def lease_deadline(now: datetime | None = None) -> datetime:
    return (now or _now()) + timedelta(seconds=LEASE_TTL_SECONDS)


# While a document is with its lawyer, the CLIENT may not make a new version: an
# approval could otherwise land on the reviewed revision while the document's
# current file is a newer one the lawyer never saw (audit 2026-10-15, B1). In the
# reservation's own filter, so a submit racing the generate cannot slip between
# a check and the write. The lawyer's return-with-edits passes False -- it is the
# one generation that belongs to the review itself.
_NOT_UNDER_REVIEW = {"review_status": {"$ne": "submitted"}}


async def reserve_version(document_id: str, *, refuse_when_submitted: bool = False) -> int | None:
    """Atomic version reservation — the source of version numbers.

    A single-document $inc, so two concurrent generations can never compute the
    same version. Returns the reserved version (1 for a document's first), or
    None when no document matched -- it is under review (refuse_when_submitted)
    or no longer exists (a delete racing the generate used to raise a TypeError
    here, a 500).
    """
    query: dict = {"_id": document_id}
    if refuse_when_submitted:
        query.update(_NOT_UNDER_REVIEW)
    doc = await get_documents_col().find_one_and_update(
        query,
        {"$inc": {"rev_seq": 1, "content_epoch": 1},
         "$set": {"updated_at": _now()}},
        return_document=ReturnDocument.AFTER,
    )
    return int(doc["rev_seq"]) if doc else None


async def reserve_version_if_current(
    document_id: str, *, expected_revision_id: str,
    expected_version: int, expected_content_epoch: int,
    refuse_when_submitted: bool = False,
    under_review_by: str | None = None,
) -> int | None:
    """Reserve a version only if an editor still has the current document.

    ``under_review_by`` (the lawyer's return-with-edits, 2026-12-09): only
    while the document is still submitted to that lawyer, on this revision --
    in the same atomic write, so a withdraw in between wins cleanly.

    ``current_version`` cannot be used as the concurrency token on its own: it
    advances only after a render finishes, so two slow renders can both observe
    the same current revision.  ``content_epoch`` advances at reservation time
    for *every* generation path.  Consequently only one editor can publish
    from a given workspace snapshot, even while its PDF is still rendering.

    Old documents have no epoch.  They are treated as epoch zero so the first
    edit after deployment does not require a migration.
    """
    query: dict = {
        "_id": document_id,
        "current_revision_id": expected_revision_id,
        "current_version": expected_version,
    }
    if expected_content_epoch == 0:
        query["$or"] = [
            {"content_epoch": 0},
            {"content_epoch": {"$exists": False}},
        ]
    else:
        query["content_epoch"] = expected_content_epoch
    if refuse_when_submitted:
        query.update(_NOT_UNDER_REVIEW)
    if under_review_by:
        query.update({"review_status": "submitted", "submitted_to": under_review_by,
                      "submitted_revision_id": expected_revision_id})

    doc = await get_documents_col().find_one_and_update(
        query,
        {"$inc": {"rev_seq": 1, "content_epoch": 1},
         "$set": {"updated_at": _now()}},
        return_document=ReturnDocument.AFTER,
    )
    return int(doc["rev_seq"]) if doc else None


async def find_by_idempotency(document_id: str, idempotency_key: str) -> dict | None:
    return await get_document_revisions_col().find_one(
        {"document_id": document_id, "idempotency_key": idempotency_key})


async def find_by_id(revision_id: str) -> dict | None:
    return await get_document_revisions_col().find_one({"_id": revision_id})


async def insert_pending(rev: dict) -> None:
    await get_document_revisions_col().insert_one(rev)


async def heartbeat(revision_id: str, owner: str, fence: int) -> bool:
    """Extend a lease the worker still holds. Same predicate as promotion: if the
    fence advanced or the row moved on, the worker has been superseded and must
    abort rather than keep rendering."""
    res = await get_document_revisions_col().update_one(
        {"_id": revision_id, "lease_owner": owner, "fence": fence, "status": "pending"},
        {"$set": {"lease_expires_at": lease_deadline()}},
    )
    return res.modified_count == 1


async def promote(revision_id: str, owner: str, fence: int, updates: dict) -> dict | None:
    """Select this render as the winner: pending → generated, in one CAS.

    Only the holder of the current fence with a live lease can win. A stale
    worker (fence advanced by a steal) misses and returns None — it may have
    published its own fence-specific final, but that file is an unreferenced
    orphan the sweeper removes.
    """
    return await get_document_revisions_col().find_one_and_update(
        {"_id": revision_id, "status": "pending", "lease_owner": owner,
         "fence": fence, "lease_expires_at": {"$gt": _now()}},
        {"$set": {**updates, "status": "generated"}},
        return_document=ReturnDocument.AFTER,
    )


async def mark_failed(revision_id: str, owner: str, fence: int) -> bool:
    """Fail a revision ONLY if the caller still owns it at this fence.

    Guarded on (owner, fence, status) for the same reason as promotion: a stale
    worker whose lease was stolen (fence advanced, owner changed to the
    reconciler) must never fail a revision the reconciler is now re-rendering.
    """
    res = await get_document_revisions_col().update_one(
        {"_id": revision_id, "status": "pending", "lease_owner": owner, "fence": fence},
        {"$set": {"status": "failed"}},
    )
    return res.modified_count == 1


async def steal_expired(new_owner: str) -> dict | None:
    """Reclaim one pending revision whose lease has lapsed past the grace window,
    bumping the fence so the previous owner can no longer promote."""
    threshold = _now() - timedelta(seconds=GRACE_SECONDS)
    return await get_document_revisions_col().find_one_and_update(
        {"status": "pending", "lease_expires_at": {"$lt": threshold}},
        {"$set": {"lease_owner": new_owner, "lease_expires_at": lease_deadline()},
         "$inc": {"fence": 1}},
        return_document=ReturnDocument.AFTER,
    )


async def repoint_document(document_id: str, revision_id: str, version: int,
                           under_review_by: str | None = None) -> bool:
    """Advance the document's current pointer to this revision — only forward.

    The `current_version < version` guard makes repointing idempotent and
    monotonic: a replay or an out-of-order reconcile can never move the pointer
    backwards.
    """
    query = {"_id": document_id, "current_version": {"$lt": version}}
    if under_review_by:
        # A lawyer's edit (2026-12-09): only while the document is still
        # submitted to them. A withdraw or an ended engagement during the
        # render left the lawyer's wording as the client's current version.
        query.update({"review_status": "submitted", "submitted_to": under_review_by})
    res = await get_documents_col().update_one(
        query,
        [{"$set": {
            "current_revision_id": revision_id,
            "current_version": version,
            "updated_at": _now(),
            # An approval is bound to exact immutable bytes.  A newer working
            # revision cannot inherit that approval merely because it belongs
            # to the same document identity.
            "review_status": {
                "$cond": [
                    {"$eq": ["$review_status", "approved"]},
                    "needs_reapproval",
                    "$review_status",
                ]
            },
            # WHY it needs approval again. Here the reason is an edit: the
            # client changed an approved document. The migration's own
            # needs_reapproval (approved file lost) leaves this unset, and the
            # two must not share an explanation (document_migration.recovery_for).
            "reapproval_reason": {
                "$cond": [
                    {"$eq": ["$review_status", "approved"]},
                    "edited_after_approval",
                    "$reapproval_reason",
                ]
            },
            # The old submit path archived an approval only when the next
            # submit still observed status=approved.  Repointing now correctly
            # invalidates that status immediately, so preserve its exact-byte
            # evidence here in the same atomic update instead of losing it.
            "approval_history": {
                "$cond": [
                    # Archive only an approval that names its bytes. A legacy
                    # row approved before those fields existed must not gain a
                    # history entry of nulls that claims evidence it lacks.
                    {"$and": [
                        {"$eq": ["$review_status", "approved"]},
                        {"$ne": [{"$ifNull": ["$approved_revision_id", None]}, None]},
                    ]},
                    {"$concatArrays": [
                        {"$ifNull": ["$approval_history", []]},
                        [{
                            "revision_id": "$approved_revision_id",
                            "pdf_sha256": "$approved_pdf_sha256",
                            "reviewer_id": "$approved_by",
                            "reviewed_at": "$reviewed_at",
                        }],
                    ]},
                    {"$ifNull": ["$approval_history", []]},
                ]
            },
        }}],
    )
    return res.modified_count == 1


async def find_generated_not_current(limit: int = 100) -> list[dict]:
    """Generated revisions whose document has not caught up to them — the
    'generated but not repointed' crash boundary."""
    from app.db.collections import get_documents_col
    out: list[dict] = []
    cur = get_document_revisions_col().find({"status": "generated"}).sort("version", -1)
    async for rev in cur:
        # A lawyer's edit is made current only by its own request, together
        # with the return it belongs to (2026-12-09); one left behind by a
        # withdraw must not be swept forward later.
        if rev.get("under_review_by"):
            continue
        doc = await get_documents_col().find_one({"_id": rev["document_id"]})
        if doc and doc.get("current_version", 0) < rev["version"]:
            out.append(rev)
            if len(out) >= limit:
                break
    return out
