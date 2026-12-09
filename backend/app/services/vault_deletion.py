"""Recoverable deletion of a client's Vault (DOCUMENTS_V2) document.

DELETE = MOVE, NOT DESTROY

Deleting moves the document's row from `documents` to `deleted_documents`,
stamped with `deleted_at`, `deleted_by` and `purge_after` (now +
VAULT_RECOVERY_DAYS). Nothing else is touched: revisions and their PDF
artifacts stay where they are. Because the row has left `documents`, every
existing read -- the Vault list, opening a document, generating, previewing,
submitting -- simply no longer finds it, with no per-read "is it deleted?"
filter that one of them could forget.

Restore moves the row back, any time before `purge_after`.

REVIEW REQUESTS (DOCUMENT_REVIEW_REQUEST_PLAN.md §7.4)

With DOCUMENT_REVIEW_REQUESTS on, the move and
`review_request_lifecycle.end_for_document` share ONE transaction: open
requests are cancelled (`document_deleted`) and accepted ones start their
read-only retention, frozen at the first trigger. Restoring does not undo
either -- a cancelled request stays cancelled and a started retention keeps
its date; the client is told so before deleting. With the flag off, the move
runs without a transaction (insert into the trash first, then remove, so a
crash leaves a duplicate the next attempt resolves, never a lost document),
and the lifecycle sweep catches any request up once the flag is on.

PURGE

`purge_due()` destroys what has passed `purge_after`, through the existing
tombstone-first `document_deletion.delete_revision`, which refuses a revision
a review request still holds (submitted, viewed, or accepted within its
retention) and which only destroys anything when DOCUMENTS_V2_DELETION_ENABLED
is on -- report-only otherwise. A legal hold on the owner or the case skips
the document. The trash row goes last, once no revision of the document is
left; until then the document stays listed as "being removed".
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.config import settings
from app.db.collections import (
    get_deleted_documents_col,
    get_document_review_requests_col,
    get_document_revisions_col,
    get_documents_col,
    get_users_col,
)
from app.models import review_request as rr
from app.services import quick_review
from app.services import review_request_lifecycle as lifecycle

logger = logging.getLogger(__name__)

PURGE_BATCH = 50


class VaultDeletionError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def _not_found() -> VaultDeletionError:
    return VaultDeletionError(404, "not_found", "Not found.")


def _now() -> datetime:
    now = datetime.now(timezone.utc)
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


def _aware(value):
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _iso(value) -> str | None:
    value = _aware(value)
    return value.isoformat(timespec="milliseconds").replace("+00:00", "Z") if value else None


def trash_view(row: dict) -> dict:
    """A deleted document as its owner sees it in "Recently deleted"."""
    return {
        "id": row["_id"],
        "title": row.get("title"),
        "template_type": row.get("template_type"),
        "current_version": row.get("current_version", 0),
        "deleted_at": _iso(row.get("deleted_at")),
        "purge_after": _iso(row.get("purge_after")),
        # Restorable means restore WILL work: also before the deadline, which
        # restore_document enforces (audit 2026-10-15, F1: the button was offered
        # between purge_after and the purge job, and every click failed).
        "restorable": row.get("purge_started_at") is None
        and (row.get("purge_after") is None or _aware(row["purge_after"]) > _now()),
    }


# ── before deleting: what the client must be told ──────────────────────────

async def deletion_preview(*, client_id: str, document_id: str) -> dict:
    doc = await get_documents_col().find_one({"_id": document_id, "client_id": client_id, "schema_version": 2})
    if doc is None:
        raise _not_found()
    now = _now()
    preview = {
        "id": document_id, "title": doc.get("title"),
        "recoverable_days": settings.vault_recovery_days,
        "purge_after": _iso(now + timedelta(days=settings.vault_recovery_days)),
        "blocked": None, "open_review_requests": 0, "accepted_reviews": [],
    }
    if doc.get("review_status") == "submitted":
        preview["blocked"] = ("This document is with a lawyer for review. Withdraw it from review "
                              "before deleting it.")
    if not lifecycle.enabled():
        return preview
    requests = get_document_review_requests_col()
    preview["open_review_requests"] = await requests.count_documents(
        {"document_id": document_id, "client_id": client_id,
         "status": {"$in": [rr.ReviewRequestStatus.SUBMITTED.value, rr.ReviewRequestStatus.VIEWED.value]}})
    accepted = await requests.find(
        {"document_id": document_id, "client_id": client_id, "status": rr.ReviewRequestStatus.ACCEPTED.value},
        {"lawyer_id": 1, "version": 1, "retention_until": 1}).to_list(50)
    names = {u["_id"]: u.get("full_name", "") for u in await get_users_col().find(
        {"_id": {"$in": [a["lawyer_id"] for a in accepted]}}, {"full_name": 1}).to_list(50)} if accepted else {}
    default_until = now + timedelta(days=settings.review_request_retention_days)
    for a in accepted:
        until = _aware(a.get("retention_until")) or default_until       # first trigger wins
        if until <= now:
            continue                                                    # already expired: nothing to warn about
        preview["accepted_reviews"].append({
            "lawyer_name": names.get(a["lawyer_id"]) or "Your lawyer", "version": a.get("version"),
            "read_only_until": _iso(until)})
    return preview


# ── delete / restore ────────────────────────────────────────────────────────

async def delete_document(*, client_id: str, document_id: str) -> dict:
    """Move the document to the trash. Idempotent: deleting a document that is
    already in the caller's trash answers with its trash entry."""
    documents, trash = get_documents_col(), get_deleted_documents_col()
    doc = await documents.find_one({"_id": document_id, "client_id": client_id, "schema_version": 2})
    if doc is None:
        already = await trash.find_one({"_id": document_id, "client_id": client_id})
        if already is not None:
            return trash_view(already)
        raise _not_found()
    if doc.get("review_status") == "submitted":
        raise VaultDeletionError(409, "document_under_review",
                                 "This document is with a lawyer for review. Withdraw it from review before deleting it.")
    now = _now()
    entry = {**doc, "deleted_at": now, "deleted_by": client_id,
             "purge_after": now + timedelta(days=settings.vault_recovery_days), "purge_started_at": None}

    # NOT UNDER REVIEW, IN THE DELETE ITSELF (audit 2026-10-15, B2). The check
    # above reads; a quick-review ACCEPT submitting the document between that
    # read and the delete would otherwise remove a document a lawyer now holds.
    deletable = {"_id": document_id, "client_id": client_id, "schema_version": 2,
                 "review_status": {"$ne": "submitted"}}
    closed: list[dict] = []

    if lifecycle.enabled():
        from app.services.review_request_service import _in_transaction

        async def op(session):
            nonlocal closed
            await trash.replace_one({"_id": document_id}, entry, upsert=True, session=session)
            removed = await documents.delete_one(deletable, session=session)
            if removed.deleted_count != 1:
                raise _UnderReviewOrGone()
            await lifecycle.end_for_document(session, document_id=document_id, now=now)
            # Its quick-review requests close with it (kept, with an audit entry).
            closed = await quick_review.close_for_deleted_document(
                doc_id=document_id, by=client_id, now=now, session=session)

        try:
            await _in_transaction(op)
        except _UnderReviewOrGone:
            # Rolled back, trash write included: only the answer is left to give.
            return await _after_failed_delete(documents, trash, document_id, client_id)
        except Exception as exc:
            # The transaction wrapper's own refusal carries a status; surface it.
            if getattr(exc, "status", None) == 503:
                raise VaultDeletionError(503, exc.code, exc.message) from None
            raise
    else:
        # No transaction: trash first, then remove -- a crash in between
        # leaves a duplicate (resolved by the next attempt), never a loss.
        await trash.replace_one({"_id": document_id}, entry, upsert=True)
        removed = await documents.delete_one(deletable)
        if removed.deleted_count != 1:
            # Take back our trash entry ONLY while the document is still here
            # (it went under review). If it is gone, a concurrent delete moved
            # it, and the trash entry -- ours may have replaced theirs -- is now
            # its only copy: removing it would lose the document.
            if await documents.find_one({"_id": document_id}, {"_id": 1}) is not None:
                await trash.delete_one({"_id": document_id, "deleted_at": now})
            return await _after_failed_delete(documents, trash, document_id, client_id)
        closed = await quick_review.close_for_deleted_document(doc_id=document_id, by=client_id, now=now)
    await quick_review.notify_closed_for_deleted_document(closed)
    # Its share links end with it (2026-12-09); a restore does not revive them.
    try:
        from app.services import share_links
        await share_links.revoke_all_for_document(client_id, document_id)
    except Exception:  # noqa: BLE001 - a link to a trashed document already fails to open
        pass
    return trash_view(entry)


class _UnderReviewOrGone(Exception):
    """The atomic delete matched nothing; the transaction rolls back."""


async def _after_failed_delete(documents, trash, document_id: str, client_id: str) -> dict:
    """The atomic delete matched nothing: the document went under review
    (409), or a concurrent delete already moved it -- answered like any repeat
    delete, with its trash entry."""
    now_doc = await documents.find_one({"_id": document_id, "client_id": client_id})
    if now_doc is not None and now_doc.get("review_status") == "submitted":
        raise VaultDeletionError(409, "document_under_review",
                                 "This document is with a lawyer for review. Withdraw it from review before deleting it.")
    if now_doc is None:
        already = await trash.find_one({"_id": document_id, "client_id": client_id})
        if already is not None:
            return trash_view(already)
    raise _not_found()


async def restore_document(*, client_id: str, document_id: str) -> dict:
    """Move a trashed document back, before `purge_after`. Idempotent: a
    document already back in the Vault answers with its id."""
    documents, trash = get_documents_col(), get_deleted_documents_col()
    entry = await trash.find_one({"_id": document_id, "client_id": client_id})
    if entry is None:
        live = await documents.find_one({"_id": document_id, "client_id": client_id, "schema_version": 2},
                                        {"_id": 1, "title": 1})
        if live is not None:
            return {"id": document_id, "title": live.get("title"), "restored": True}
        raise _not_found()
    # CLAIM THE ENTRY FIRST (audit 2026-11-22, #11). Restore is two writes -- put
    # the document back, then drop its trash entry -- and the purge reads only
    # the trash. A crash between the two left a live document beside a trash
    # entry, and the purge later destroyed the revisions of a document the
    # client could still see. The claim and the purge's claim exclude each
    # other: whichever sets its marker first wins, atomically, and the purge
    # also refuses to destroy anything whose document is live again.
    # A retry may claim again (a marker left by a crashed restore is no bar).
    now = _now()
    claimed = await trash.find_one_and_update(
        {"_id": document_id, "client_id": client_id, "purge_started_at": None, "purge_after": {"$gt": now}},
        {"$set": {"restore_started_at": now}}, return_document=ReturnDocument.AFTER)
    if claimed is None:
        raise VaultDeletionError(409, "recovery_expired",
                                 "This document can no longer be restored: its recovery period has ended.")
    doc = {k: v for k, v in claimed.items() if k not in _TRASH_ONLY_FIELDS}
    try:
        await documents.insert_one(doc)
    except DuplicateKeyError:
        pass                                   # a retry already put it back
    await trash.delete_one({"_id": document_id, "client_id": client_id})
    return {"id": document_id, "title": doc.get("title"), "restored": True}


# Fields that exist only on the trash entry, never on the live document.
_TRASH_ONLY_FIELDS = ("deleted_at", "deleted_by", "purge_after", "purge_started_at", "restore_started_at")

# A restore marker older than this belongs to a restore that crashed before it
# put the document back. The purge clears it so the entry can be purged (its
# recovery period is over by then); until then the client can simply retry.
RESTORE_STALE_AFTER = timedelta(minutes=10)


async def list_trash(*, client_id: str, limit: int = 50) -> dict:
    rows = await get_deleted_documents_col().find({"client_id": client_id}).sort(
        "deleted_at", -1).limit(max(1, min(limit, 100))).to_list(100)
    return {"items": [trash_view(r) for r in rows], "recoverable_days": settings.vault_recovery_days}


# ── purge (background) ─────────────────────────────────────────────────────

async def purge_due(*, limit: int = PURGE_BATCH, now: datetime | None = None) -> dict:
    """Destroy trashed documents past `purge_after`, a bounded batch at a time.
    Report-only unless DOCUMENTS_V2_DELETION_ENABLED is on."""
    from app.services import document_deletion, legal_holds

    now = now or _now()
    trash, documents = get_deleted_documents_col(), get_documents_col()
    due = await trash.find({"purge_after": {"$lte": now}}).sort("purge_after", 1).limit(limit).to_list(limit)
    totals = {"enabled": settings.documents_v2_deletion_enabled, "due": len(due), "purged": 0,
              "held": 0, "legal_hold": 0, "revisions_deleted": 0,
              "restore_finished": 0, "restore_in_progress": 0}
    if not due:
        return totals
    holds = await legal_holds.active()
    for entry in due:
        if legal_holds.covers(holds, owner_id=entry.get("client_id"), case_id=entry.get("case_id")):
            totals["legal_hold"] += 1
            continue
        if not settings.documents_v2_deletion_enabled:
            continue                                                    # report-only
        # THE DOCUMENT IS BACK (audit 2026-11-22, #11): a restore put it in the
        # Vault and stopped before removing this entry. The entry is a leftover;
        # finishing that restore is the only safe move. Its revisions belong to
        # a document the client can see, so nothing is destroyed.
        if await documents.find_one({"_id": entry["_id"]}, {"_id": 1}) is not None:
            await trash.delete_one({"_id": entry["_id"]})
            totals["restore_finished"] += 1
            continue
        restoring = _aware(entry.get("restore_started_at"))
        if restoring is not None:
            if now - restoring < RESTORE_STALE_AFTER:
                totals["restore_in_progress"] += 1                      # leave it to the restore
                continue
            # A restore claimed it and crashed before putting it back. Release
            # the marker; the next run purges it (its recovery period is over).
            await trash.update_one({"_id": entry["_id"], "restore_started_at": entry["restore_started_at"]},
                                   {"$unset": {"restore_started_at": ""}})
            continue
        # From here the document can no longer be restored. The claim excludes
        # a restore that claimed first; a purge that already started (and was
        # held) resumes, since its own marker is the one already there.
        claim = await trash.update_one(
            {"_id": entry["_id"], "purge_started_at": None, "restore_started_at": None},
            {"$set": {"purge_started_at": now}})
        if claim.modified_count == 0:
            current = await trash.find_one({"_id": entry["_id"]},
                                           {"purge_started_at": 1, "restore_started_at": 1})
            if (current is None or current.get("restore_started_at") is not None
                    or current.get("purge_started_at") is None):
                totals["restore_in_progress"] += int(bool(current and current.get("restore_started_at")))
                continue
        held = False
        async for rev in get_document_revisions_col().find({"document_id": entry["_id"]}, {"_id": 1}):
            outcome = await document_deletion.delete_revision(rev["_id"], reason="vault_deleted")
            if outcome.get("status") == "held":
                held = True                    # a review request still needs these bytes
            elif outcome.get("status") == "deleted":
                totals["revisions_deleted"] += 1
        if held:
            totals["held"] += 1
            continue
        await trash.delete_one({"_id": entry["_id"]})
        totals["purged"] += 1
    return totals
