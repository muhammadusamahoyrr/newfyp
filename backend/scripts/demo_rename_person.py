"""Rename one FICTIONAL demo person everywhere in the local demo DB (2026-12-08).

Asked for: no "Hamza" anywhere in the demo, client or lawyer. The only such
account is the fictional developer client "Hamza Tariq" (example.com), named
by demo_realistic_names.py. This renames that person and every stored copy of
the name (agreement parties and text, payment snapshots, notifications,
outbox messages, meeting / review requests, draft plans).

Agreements whose text changes get their digest (`body_sha256`) recomputed, in
the row and in its audit entries, as demo_realistic_names.py does. Encrypted
signature blobs are not touched (the name is not stored in clear there).

SAFETY: local only (attorney_ai_local on localhost:27018); dry run by default;
every old value is written to a JSON backup before --apply writes.

    ./venv/Scripts/python.exe scripts/demo_rename_person.py            # show
    ./venv/Scripts/python.exe scripts/demo_rename_person.py --apply    # write
"""
from __future__ import annotations

import argparse
import asyncio
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

MONGO_URL = "mongodb://localhost:27018/?directConnection=true"
DB_NAME = "attorney_ai_local"
BACKUP_DIR = Path.home() / "Documents" / "AttorneyAI demo documents" / "db-backups"

# Full name first, then the first name alone (e.g. "Dear Hamza").
REPLACE = [("Hamza Tariq", "Zeeshan Akhtar"), ("Hamza", "Zeeshan")]
COLLECTIONS = ("agreements", "payments", "notifications", "event_outbox", "meeting_proposals",
               "quick_review_requests", "document_draft_plans", "cases", "appointments", "documents")
SKIP_KEYS = {"signature_data", "password_hash", "_id"}


def _swap(s: str) -> str:
    for old, new in REPLACE:
        s = s.replace(old, new)
    return s


def _walk(value):
    """(new value, changed?) with every string swapped, recursively."""
    if isinstance(value, str):
        new = _swap(value)
        return new, new != value
    if isinstance(value, list):
        out, changed = [], False
        for v in value:
            nv, c = _walk(v)
            out.append(nv)
            changed |= c
        return out, changed
    if isinstance(value, dict):
        out, changed = {}, False
        for k, v in value.items():
            if k in SKIP_KEYS:
                out[k] = v
                continue
            nv, c = _walk(v)
            out[k] = nv
            changed |= c
        return out, changed
    return value, False


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()
    from motor.motor_asyncio import AsyncIOMotorClient
    from app.services.agreement_service import body_digest
    db = AsyncIOMotorClient(MONGO_URL)[DB_NAME]
    if "localhost:27018" not in MONGO_URL or DB_NAME != "attorney_ai_local":
        raise SystemExit("REFUSED: local demo DB only.")

    ops, backup = [], []
    users = [u async for u in db.users.find({"full_name": {"$regex": "hamza", "$options": "i"}})]
    for u in users:
        if u.get("role") != "client" or not str(u.get("email", "")).endswith("@example.com"):
            raise SystemExit(f"REFUSED: {u['_id']} is not the fictional example.com client - check by hand.")
        ch = {"full_name": _swap(u["full_name"])}
        if isinstance(u.get("name"), str):
            ch["name"] = _swap(u["name"])
        backup.append({"collection": "users", "_id": u["_id"], "old": {k: u.get(k) for k in ch}})
        ops.append(("users", u["_id"], ch))

    for col in COLLECTIONS:
        async for d in db[col].find({}):
            ch = {}
            for k, v in d.items():
                if k in SKIP_KEYS:
                    continue
                nv, changed = _walk(v)
                if changed:
                    ch[k] = nv
            if not ch:
                continue
            if col == "agreements" and "body_html" in ch:
                old_digest, new_digest = d.get("body_sha256"), body_digest(ch["body_html"])
                ch["body_sha256"] = new_digest
                log = ch.get("audit_log", d.get("audit_log") or [])
                ch["audit_log"] = [{**e, "body_sha256": new_digest} if old_digest and e.get("body_sha256") == old_digest else e
                                   for e in log]
            backup.append({"collection": col, "_id": d["_id"], "old": {k: d.get(k) for k in ch}})
            ops.append((col, d["_id"], ch))

    by = {}
    for col, _id, ch in ops:
        by[col] = by.get(col, 0) + 1
    print("rows to change:", by or "none")
    for col, _id, ch in ops:
        if col in ("users", "agreements"):
            print(f"  {col:10s} {str(_id)[:10]:10s} fields={sorted(ch)}")
    if not args.apply:
        print("\nDry run. Run again with --apply to write.")
        return 0
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    path = BACKUP_DIR / f"demo_rename_person-{stamp}.json"
    path.write_text(json.dumps(backup, default=str, ensure_ascii=False, indent=1), encoding="utf-8")
    print("backup written:", path)
    for col, _id, ch in ops:
        await db[col].update_one({"_id": _id}, {"$set": ch})
    print("applied", len(ops), "updates")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
