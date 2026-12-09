"""Realistic fee payments for the local demo (2026-12-07, FYP evaluation prep).

The demo had two payments. This adds a short, believable history on the demo
lawyers' accepted engagements: professional and appearance (peshi) fees, some
paid, one waiting, one lapsed.

Each fee is raised through the REAL `payment_service.create_fee_request`, so
the take-rate snapshot, platform fee, net-to-lawyer, payer/payee/case
snapshots and the client's "Fee request" notification are the application's
own. Then the paid ones are settled the way the mock provider settles them
(status, paid_at, provider ref) and dates are moved back so the history spans
the last few weeks. Every row carries `is_demo_seed: True`.

SAFETY: LOCAL ONLY (the analyzer-demo overlay, attorney_ai_local on localhost);
in-app notifications only, no email. --remove deletes exactly these rows.

USAGE
    cd backend
    ./venv/Scripts/python.exe scripts/seed_demo_payments.py            # add
    ./venv/Scripts/python.exe scripts/seed_demo_payments.py --remove   # delete
"""
from __future__ import annotations

import argparse
import asyncio
import secrets
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

# (case_id, purpose, amount, state, days_ago, note)
#   state: paid | waiting | lapsed
FEES = [
    ("demo-doc-case-rent", "professional_fee", 40000, "paid",    18, "Legal notice and suit for rent arrears — first instalment."),
    ("demo-doc-case-rent", "peshi_fee",         5000, "paid",     9, "Appearance before the Rent Controller, Lahore."),
    ("demo-doc-case-rent", "peshi_fee",         5000, "waiting",  1, "Next hearing before the Rent Controller."),
    ("demo-doc-case-loan", "professional_fee", 30000, "paid",    12, "Drafting and filing the recovery suit."),
    ("demo-doc-case-loan", "professional_fee", 30000, "waiting",  2, "Second instalment, due on filing."),
    ("K7hN-aDCoRT8ZAfDSJDkJA", "professional_fee", 75000, "paid", 25, "Land dispute — demarcation application and civil suit."),
    ("K7hN-aDCoRT8ZAfDSJDkJA", "peshi_fee",         7500, "lapsed", 14, "Appearance before the Civil Judge, Sheikhupura."),
    ("ef1DTzowF60RD5DpWxXLbw", "peshi_fee",         5000, "paid",    5, "Hearing on the rent application."),
]


async def remove() -> dict:
    from app.db.collections import get_notifications_col, get_payments_col
    ids = [p["_id"] async for p in get_payments_col().find({"is_demo_seed": True}, {"_id": 1})]
    n = await get_notifications_col().delete_many({"payload.payment_id": {"$in": ids}})
    p = await get_payments_col().delete_many({"_id": {"$in": ids}})
    return {"payments": p.deleted_count, "notifications": n.deleted_count}


async def seed() -> int:
    from app.db.collections import get_cases_col, get_engagements_col, get_notifications_col, get_payments_col
    from app.services import payment_service

    now = datetime.now(timezone.utc)
    made = 0
    for case_id, purpose, amount, state, days_ago, note in FEES:
        case = await get_cases_col().find_one({"_id": case_id})
        eng = await get_engagements_col().find_one({"case_id": case_id, "status": "accepted"})
        if not case or not eng or case.get("lawyer_id") != eng.get("lawyer_id"):
            print(f"  skipped {case_id}: no accepted engagement with the case's lawyer")
            continue
        out = await payment_service.create_fee_request(eng["lawyer_id"], {
            "case_id": case_id, "engagement_id": eng["_id"], "purpose": purpose,
            "amount": amount, "note": note})
        pid = out.get("id") or out.get("_id")
        created = now - timedelta(days=days_ago, hours=3)
        change = {"is_demo_seed": True, "created_at": created, "updated_at": created,
                  "expires_at": created + timedelta(days=5)}
        if state == "paid":
            paid = created + timedelta(hours=20)
            change.update({"status": "paid", "paid_at": paid, "updated_at": paid,
                           "provider": "mock", "provider_ref": f"mock_{pid}",
                           "event_id": f"demo_{secrets.token_hex(6)}"})
        elif state == "lapsed":
            change.update({"status": "expired"})
        await get_payments_col().update_one({"_id": pid}, {"$set": change})
        # The request notice belongs to when it was raised.
        await get_notifications_col().update_many(
            {"payload.payment_id": pid},
            {"$set": {"created_at": created, **({"read": True} if state != "waiting" else {})}})
        made += 1
    return made


async def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--remove", action="store_true", help="delete the demo payments and stop")
    args = ap.parse_args()

    from scripts.seed_demo_doc_flow import _load_overlay
    _load_overlay()
    from app.db.mongodb import connect_db
    await connect_db()
    from app.db.collections import get_payments_col

    if args.remove:
        print("removed:", await remove())
        return 0
    if await get_payments_col().count_documents({"is_demo_seed": True}):
        raise SystemExit("Already seeded. Run with --remove first to replace them.")
    print("added", await seed(), "fee payments")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
