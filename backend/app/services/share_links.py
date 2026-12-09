"""Share a document through a link (Module 6, 2026-12-05).

The owner of a document makes a read-only link to ONE revision (the one they
are looking at). Anyone with the link can open that PDF, without signing in,
for 7 days or until the owner revokes it.

  * The token is random (24 bytes) and only its SHA-256 is stored, so the
    database does not hold working links.
  * The link names a revision, so a later edit does not change what was
    shared; the owner makes a new link to share the new version.
  * An unknown, expired and revoked link all answer the same "not found",
    so a guess learns nothing.
"""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from app.core.exceptions import AppValidationError, NotFoundError

LIFETIME = timedelta(days=7)
MAX_ACTIVE_PER_DOC = 5


def _col():
    from app.db.mongodb import get_database
    return get_database()["document_share_links"]


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt):
    return dt.replace(tzinfo=timezone.utc) if dt and dt.tzinfo is None else dt


def _out(row: dict) -> dict:
    return {"id": row["_id"], "revision_id": row["revision_id"], "version": row.get("version"),
            "created_at": row["created_at"], "expires_at": row["expires_at"], "views": row.get("views", 0)}


async def create(owner_id: str, doc_id: str, revision: dict) -> dict:
    if not revision or revision.get("status") != "generated" or not revision.get("artifact_key"):
        raise AppValidationError("Generate the document before sharing it.")
    now = _now()
    active = await _col().count_documents({"doc_id": doc_id, "owner_id": owner_id, "revoked_at": None,
                                           "expires_at": {"$gt": now}})
    if active >= MAX_ACTIVE_PER_DOC:
        raise AppValidationError(f"A document can have at most {MAX_ACTIVE_PER_DOC} active links. Revoke one first.")
    token = secrets.token_urlsafe(24)
    row = {"_id": secrets.token_urlsafe(10), "token_hash": _hash(token), "doc_id": doc_id, "owner_id": owner_id,
           "revision_id": revision["_id"], "version": revision.get("version"), "created_at": now,
           "expires_at": now + LIFETIME, "revoked_at": None, "views": 0}
    await _col().insert_one(row)
    return {**_out(row), "token": token}          # the token is returned once, never stored


async def list_active(owner_id: str, doc_id: str) -> list[dict]:
    rows = await _col().find({"doc_id": doc_id, "owner_id": owner_id, "revoked_at": None,
                              "expires_at": {"$gt": _now()}}).sort("created_at", -1).to_list(length=50)
    return [_out(r) for r in rows]


async def revoke(owner_id: str, link_id: str) -> None:
    res = await _col().update_one({"_id": link_id, "owner_id": owner_id, "revoked_at": None},
                                  {"$set": {"revoked_at": _now()}})
    if not res.matched_count:
        raise NotFoundError("Link")


async def revoke_all_for_document(owner_id: str, doc_id: str) -> int:
    """Turn off every live link to a document (2026-12-09): deleting it to the
    trash used to leave them waiting, and a restore brought them back to life
    without the owner being told."""
    res = await _col().update_many({"doc_id": doc_id, "owner_id": owner_id, "revoked_at": None},
                                   {"$set": {"revoked_at": _now(), "revoked_reason": "document_deleted"}})
    return res.modified_count


async def open_link(token: str) -> tuple[bytes, dict]:
    """The PDF a link points to, or NotFoundError for any link that does not work."""
    if not token or len(token) > 100:
        raise NotFoundError("Link")
    row = await _col().find_one({"token_hash": _hash(token)})
    if not row or row.get("revoked_at") or _aware(row["expires_at"]) <= _now():
        raise NotFoundError("Link")
    # The document must still be there (deleting moves it to the trash; its
    # revisions stay, so the revision alone is not enough) and its owner must
    # be an active account (not closed, not deactivated).
    from app.db.collections import get_documents_col, get_users_col
    doc = await get_documents_col().find_one({"_id": row["doc_id"], "schema_version": 2}, {"client_id": 1})
    if not doc or str(doc.get("client_id")) != row["owner_id"]:
        raise NotFoundError("Link")
    owner = await get_users_col().find_one({"_id": row["owner_id"]}, {"is_active": 1, "is_closed": 1})
    if not owner or owner.get("is_active") is False or owner.get("is_closed"):
        raise NotFoundError("Link")
    from app.repositories import revision_repo
    rev = await revision_repo.find_by_id(row["revision_id"])
    if not rev or rev.get("document_id") != row["doc_id"] or not rev.get("artifact_key"):
        raise NotFoundError("Link")
    from app.services import artifact_store
    data = artifact_store.open_final(rev["artifact_key"])
    await _col().update_one({"_id": row["_id"]}, {"$inc": {"views": 1}})
    return data, row
