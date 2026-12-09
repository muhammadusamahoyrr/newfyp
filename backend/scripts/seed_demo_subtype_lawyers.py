"""Fictional demo lawyers, one or more per intake SUB-TYPE (2026-12-08).

WHY
---
Intake now matches on the sub-type a client chose (Property, Rent, Cheque
bounce, ...): a lawyer who LISTS that sub-type moves up and the reason says so
("Lists property · ..."). The existing rosters list only the four categories,
so in the demo that reason could never appear and could not be verified.

These accounts are FICTIONAL -- not real advocates, the bar numbers are not
real enrolment numbers -- and carry the same `is_demo_seed: True` marker as
seed_demo_lawyers.py, plus `demo_roster: "subtype-2026-12-08"` so this roster
can be listed or removed on its own. They must be removed before any public
deployment.

LOCAL DEMO DB ONLY. The connection comes from the demo overlay
(.env.analyzer-demo.local) and the run is refused unless it points at
attorney_ai_local on localhost -- never the hosted database in .env.

No usable password is set: each account gets a random hash that is never
printed. Nobody can sign in as these lawyers; they exist to be matched and
booked against in the demo.

USAGE (from backend/)
    ./venv/Scripts/python.exe scripts/seed_demo_subtype_lawyers.py            # dry run
    ./venv/Scripts/python.exe scripts/seed_demo_subtype_lawyers.py --apply    # insert
    ./venv/Scripts/python.exe scripts/seed_demo_subtype_lawyers.py --remove   # delete this roster only

Idempotent: an existing email is skipped. Not added to the vector store --
matching still finds them through their listed specializations.
"""
import argparse
import asyncio
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path

import bcrypt

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

ROSTER_TAG = "subtype-2026-12-08"
_COUNCIL = {"punjab": "PBC", "sindh": "SBC", "kpk": "KPBC", "balochistan": "BBC", "federal": "IBC"}

# Specializations: the category first (what category matching reads), then
# the sub-type words the sub-type signal looks for (lawyer_service._SUBTYPE_TERMS).
ROSTER = [
    # ── Punjab ──
    dict(full_name="Saima Rafiq Butt", province="punjab", exp=11, rating=4.6, reviews=34, year=2014, seq=6121,
         specs=["family", "Khula / divorce", "Custody", "Maintenance"],
         bio="Family-court advocate in Lahore. Khula and dissolution suits, custody and guardianship under the "
             "Guardians and Wards Act 1890, and maintenance claims under the Muslim Family Laws Ordinance 1961."),
    dict(full_name="Adnan Yousaf Cheema", province="punjab", exp=15, rating=4.5, reviews=47, year=2010, seq=3307,
         specs=["civil", "Property", "Inheritance", "Rent / tenancy"],
         bio="Civil advocate, Lahore. Possession and partition suits over inherited property, mutation (intiqal) "
             "disputes, and eviction and rent matters under the Punjab Rented Premises Act 2009."),
    dict(full_name="Mehwish Anwar Malik", province="punjab", exp=9, rating=4.4, reviews=21, year=2016, seq=8842,
         specs=["civil", "Recovery", "Banking", "Partnership", "Contract"],
         bio="Commercial litigator, Lahore. Recovery suits for money owed, partnership dissolution and accounts "
             "under the Partnership Act 1932, and contract disputes under the Contract Act 1872."),
    dict(full_name="Tariq Mehmood Bhatti", province="punjab", exp=17, rating=4.7, reviews=58, year=2008, seq=1459,
         specs=["criminal", "Bail", "FIR", "Cheque bounce (489-F)"],
         bio="Criminal advocate, Rawalpindi. Pre-arrest and post-arrest bail under the Criminal Procedure Code 1898, "
             "FIR quashment, and cheque dishonour cases under section 489-F of the Pakistan Penal Code 1860."),
    dict(full_name="Rubina Iftikhar", province="punjab", exp=8, rating=4.3, reviews=17, year=2017, seq=7015,
         specs=["criminal", "Fraud", "Cyber / harassment (PECA)"],
         bio="Criminal advocate, Lahore. Fraud and cheating complaints, and online harassment and cybercrime "
             "matters under the Prevention of Electronic Crimes Act 2016."),
    dict(full_name="Waqas Ali Chaudhry", province="punjab", exp=13, rating=4.5, reviews=29, year=2012, seq=2276,
         specs=["constitutional", "Writ", "Service", "Police"],
         bio="High Court advocate, Lahore. Article 199 writ petitions against government departments, service "
             "matters, and petitions where police refuse to register an FIR or harass a citizen."),
    # ── Sindh ──
    dict(full_name="Areeba Siddiqui", province="sindh", exp=10, rating=4.6, reviews=26, year=2015, seq=4483,
         specs=["family", "Khula / divorce", "Dowry / mehr", "Maintenance", "Custody"],
         bio="Family advocate, Karachi. Khula, recovery of dowry articles and haq mehr, maintenance and custody "
             "in the family courts of Karachi."),
    dict(full_name="Imtiaz Hussain Soomro", province="sindh", exp=18, rating=4.4, reviews=52, year=2007, seq=1128,
         specs=["civil", "Property", "Rent / tenancy", "Recovery"],
         bio="Civil advocate, Hyderabad and Karachi. Property possession and partition suits, tenancy matters "
             "under the Sindh Rented Premises Ordinance 1979, and recovery suits."),
    dict(full_name="Kashif Memon", province="sindh", exp=12, rating=4.5, reviews=31, year=2013, seq=5590,
         specs=["criminal", "Cheque bounce (489-F)", "Bail", "FIR", "Fraud"],
         bio="Criminal advocate, Karachi. Section 489-F cheque cases, bail applications, FIR matters and fraud "
             "complaints before the sessions courts."),
    dict(full_name="Nadia Shaikh", province="sindh", exp=9, rating=4.3, reviews=14, year=2016, seq=6634,
         specs=["constitutional", "Writ", "Police", "Service"],
         bio="High Court advocate, Karachi. Constitutional petitions against government offices, police "
             "inaction and illegal detention, and service matters."),
]


def _email(full_name: str) -> str:
    parts = full_name.lower().split()
    return f"{parts[0]}.{parts[-1]}.demo@attorney.ai"


def _doc(e: dict, now: datetime) -> dict:
    unusable = bcrypt.hashpw(secrets.token_urlsafe(32).encode(), bcrypt.gensalt(rounds=10)).decode()
    return {
        "_id": secrets.token_urlsafe(16),
        "role": "lawyer",
        "email": _email(e["full_name"]),
        "password_hash": unusable,
        "full_name": e["full_name"],
        "phone": None,
        "province": e["province"],
        "avatar_url": None,
        "is_active": True,
        "is_demo_seed": True,
        "demo_roster": ROSTER_TAG,
        "lawyer_profile": {
            "bar_number": f"{_COUNCIL[e['province']]}/{e['year']}/{e['seq']:04d}",
            "specializations": e["specs"],
            "bio": e["bio"],
            "kyc_verified": True,
            "kyc_status": "approved",
            "kyc_rejection_reason": None,
            "rating": 0.0,          # a rating needs reviews behind it (2026-12-09)
            "total_reviews": 0,
            "availability": True,
            "experience_years": e["exp"],
        },
        "created_at": now,
        "updated_at": now,
    }


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--remove", action="store_true")
    args = ap.parse_args()

    from scripts.seed_demo_doc_flow import _load_overlay
    _load_overlay()   # refuses unless attorney_ai_local on localhost
    from app.core.config import settings
    from motor.motor_asyncio import AsyncIOMotorClient
    db = AsyncIOMotorClient(settings.mongodb_url, serverSelectionTimeoutMS=8000)[settings.db_name]
    users = db.users
    print(f"database: {settings.db_name} (local)")

    if args.remove:
        res = await users.delete_many({"is_demo_seed": True, "demo_roster": ROSTER_TAG, "role": "lawyer"})
        print(f"removed {res.deleted_count} roster accounts")
        return 0

    now = datetime.now(timezone.utc)
    added = skipped = 0
    for e in ROSTER:
        email = _email(e["full_name"])
        if await users.find_one({"email": email}, {"_id": 1}):
            print(f"  skip   {e['full_name']} (exists)")
            skipped += 1
            continue
        print(f"  {'add ' if args.apply else 'would add'} {e['full_name']:<24} {e['province']:<7} {', '.join(e['specs'])}")
        if args.apply:
            await users.insert_one(_doc(e, now))
            added += 1
    print(f"{'added' if args.apply else 'dry run —'} {added if args.apply else len(ROSTER) - skipped}, skipped {skipped}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
