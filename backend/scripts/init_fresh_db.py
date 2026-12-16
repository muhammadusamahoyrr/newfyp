"""One-time setup of a BRAND-NEW, EMPTY database so the app can start on it.

WHY THIS EXISTS

The app refuses to start until the appointment overlap/idempotency indexes
exist and the preflight reports `safe_to_activate` (see
app/db/appointment_slot_preflight.py). By design it never creates those
indexes itself. On an existing database that is an operator procedure with a
write freeze, a backfill and a review (the 12-step order in that module).

On a database with NO appointments, none of that has anything to act on:
there are no rows to repair or backfill and no booking can arrive during the
build, because the app is not running yet. This script covers exactly that
case and refuses every other one.

    python -m scripts.init_fresh_db          (from backend/, with the env set)

WHAT IT DOES

    1. connect with the normal settings (MONGODB_URL, DB_NAME)
    2. REFUSE if the appointments collection has any document
    3. create the normal indexes (the same call startup makes)
    4. create_appointment_correctness_indexes()
    5. validate_appointment_indexes()  - must be empty
    6. preflight()                     - safe_to_activate must be true

Exit 0 when the app can start; 1 when something is wrong. Safe to re-run: on
a database that already passed, every step is a no-op.

Output is counts and index names only - never the connection URL.
"""
from __future__ import annotations

import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


async def _main() -> int:
    from app.db.mongodb import connect_db, close_db, get_database
    from app.db.indexes import (create_all_indexes, create_appointment_correctness_indexes,
                                validate_appointment_indexes)
    from app.db.appointment_slot_preflight import preflight

    await connect_db()
    try:
        db = get_database()
        print(f"database: {db.name}")

        existing = await db["appointments"].count_documents({}, limit=1)
        if existing:
            print("REFUSED: the appointments collection is not empty.\n"
                  "This script is only for a brand-new database. For an existing one, follow\n"
                  "the activation order in app/db/appointment_slot_preflight.py\n"
                  "(run `python -m app.db.appointment_slot_preflight` first). Nothing was changed.")
            return 1
        print("appointments: empty - fresh database, continuing")

        await create_all_indexes()
        print("normal indexes: created")

        await create_appointment_correctness_indexes()
        print("appointment correctness indexes: created")

        problems = await validate_appointment_indexes()
        if problems:
            print(f"FAILED: {len(problems)} appointment index problem(s):")
            for p in problems:
                print(f"  - {getattr(p, 'collection', '?')}.{getattr(p, 'name', '?')}: {getattr(p, 'code', p)}")
            return 1
        print("validate_appointment_indexes: no problems")

        result = await preflight()
        if not result.get("safe_to_activate"):
            print("FAILED: preflight is not safe to activate. Failed gates: "
                  + ", ".join(result.get("failed_gates", [])))
            print("Run `python -m app.db.appointment_slot_preflight` for the full report.")
            return 1
        print("preflight: safe_to_activate = True")
        print("DONE - the app can now start on this database.")
        return 0
    finally:
        await close_db()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(_main()))
