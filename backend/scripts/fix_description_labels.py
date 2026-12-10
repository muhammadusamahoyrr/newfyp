"""Replace the AI-instruction labels in stored case descriptions (2026-12-09).

Cases converted from intake before this date carry the model's instructions in
their description -- "(state them as the client's answers; do not contradict or
rewrite them)", "Unknown to the client (do not assume either way)" -- and the
lawyer read them in the client's shared appointment summary. New cases get
plain labels (intake_understanding._PEOPLE_LABELS). This rewrites the old ones,
in `cases.description` and in saved `appointment_summaries.text`.

Dry run by default: counts and shows nothing of the text. `--apply` writes.
Run from backend/ with the demo overlay, never on the hosted database:

    venv/Scripts/python.exe scripts/fix_description_labels.py --env-overlay .env.analyzer-demo.local
"""
from __future__ import annotations

import argparse
import asyncio
import os
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

OLD_TO_NEW = [
    ("The client's own answers in the intake form (state them as the client's answers; "
     "do not contradict or rewrite them):", "The client's answers in the intake form:"),
    ("Facts the client CONFIRMED:", "Facts the client confirmed:"),
    ("Facts the client said are NOT the case (do not treat them as true):",
     "Facts the client said are not the case:"),
    ("The client's answers to clarifying questions (the QUESTIONS are not facts):",
     "The client's answers to follow-up questions:"),
    ("Unknown to the client (do not assume either way):", "Not known to the client:"),
]


def relabel(text: str) -> str:
    out = text
    for old, new in OLD_TO_NEW:
        out = out.replace(old, new)
    # The negated list's "- NOT: x" lines read as "- x" under their plain label.
    if "Facts the client said are not the case:" in out:
        out = out.replace("\n- NOT: ", "\n- ")
    return out


async def main(apply: bool) -> int:
    from motor.motor_asyncio import AsyncIOMotorClient
    from app.core.config import settings

    host = (urlparse(settings.mongodb_url).hostname or "").lower()
    if host not in ("localhost", "127.0.0.1", "::1"):
        print("REFUSING: the database is not on this computer (only the local demo DB may be changed).")
        return 2
    db = AsyncIOMotorClient(settings.mongodb_url)[settings.db_name]
    print(f"database: {settings.db_name} on {host}")
    needle = {"$regex": "do not contradict or rewrite them|do not assume either way|"
                        "do not treat them as true|the QUESTIONS are not facts|Facts the client CONFIRMED"}
    totals = {}
    for col_name, field in (("cases", "description"), ("appointment_summaries", "text")):
        col = db[col_name]
        rows = await col.find({field: needle}, {field: 1}).to_list(length=5000)
        changed = 0
        for row in rows:
            new = relabel(row.get(field) or "")
            if new != row.get(field):
                changed += 1
                if apply:
                    await col.update_one({"_id": row["_id"], field: row[field]}, {"$set": {field: new}})
        totals[col_name] = changed
        print(f"{col_name}.{field}: {changed} to fix" + (" -- FIXED" if apply else ""))
    if not apply:
        print("Dry run: nothing was changed. Run again with --apply to write.")
    return 0


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--apply", action="store_true")
    p.add_argument("--env-overlay", required=True, metavar="FILE")
    a = p.parse_args()
    from scripts.serve import read_env_overlay
    os.environ.update(read_env_overlay(Path(a.env_overlay)))
    sys.exit(asyncio.run(main(a.apply)))
