"""Recompute every lawyer's rating and review count from the reviews that exist.

Seed scripts used to write ratings like "4.8 (47)" with no reviews behind them,
so a profile said "4.8 (47)" beside "No reviews yet", and the first real
review replaced it with that one review's stars (2026-12-09).

DRY RUN by default: prints what would change and writes nothing.
    venv/Scripts/python.exe scripts/recompute_lawyer_ratings.py           # report
    venv/Scripts/python.exe scripts/recompute_lawyer_ratings.py --apply   # write
Run against a database only with its owner's say-so.
"""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


async def main(apply: bool) -> None:
    from app.db.mongodb import connect_db
    from app.db.collections import get_lawyer_reviews_col, get_users_col
    from app.repositories.user_repo import UserRepository
    await connect_db()
    repo = UserRepository()
    changed = 0
    async for lawyer in get_users_col().find({"role": "lawyer"}, {"full_name": 1, "lawyer_profile": 1}):
        prof = lawyer.get("lawyer_profile") or {}
        rows = await get_lawyer_reviews_col().aggregate([
            {"$match": {"lawyer_id": lawyer["_id"], "hidden": {"$ne": True}}},
            {"$group": {"_id": None, "avg": {"$avg": "$stars"}, "n": {"$sum": 1}}},
        ]).to_list(length=1)
        rating = round(float(rows[0]["avg"]), 2) if rows else 0.0
        total = int(rows[0]["n"]) if rows else 0
        if (prof.get("rating") or 0) != rating or (prof.get("total_reviews") or 0) != total:
            changed += 1
            print(f"{lawyer.get('full_name')}: {prof.get('rating')} ({prof.get('total_reviews')}) -> {rating} ({total})")
            if apply:
                await repo.recompute_rating(lawyer["_id"])
    print(f"{changed} lawyer(s) {'updated' if apply else 'would change'}.")


if __name__ == "__main__":
    asyncio.run(main("--apply" in sys.argv))
