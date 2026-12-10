"""Fictional demo lawyers for Sindh, KPK and Balochistan gaps (2026-12-11).

WHY
---
After seed_demo_pf_lawyers.py filled Punjab and Federal, the client's Lawyers
page still returned NOTHING for:

    sindh        property 0, corporate 0, employment (labour) 0
    kpk          civil 0, property 0, corporate 0, employment (labour) 0
    balochistan  family 0, property 0, corporate 0, employment (labour) 0

This roster fills those cells. As in the Punjab/Federal roster, each lawyer
lists the directory practice area (lowercase, the server's PRACTICE_AREAS)
AND the intake sub-type words (lawyer_service._SUBTYPE_TERMS). Bios name only
statutes that apply across Pakistan, or describe the court, so no provincial
act is cited that has not been checked.

These accounts are FICTIONAL -- not real advocates, the bar numbers are not
real enrolment numbers -- and carry `is_demo_seed: True` plus
`demo_roster: "regional-2026-12-11"`, so this roster can be listed or removed
on its own. They must be removed before any public deployment.

Same mechanics as seed_demo_subtype_lawyers.py (reused): LOCAL DEMO DB ONLY,
no usable password, idempotent by email.

USAGE (from backend/)
    ./venv/Scripts/python.exe scripts/seed_demo_regional_lawyers.py            # dry run
    ./venv/Scripts/python.exe scripts/seed_demo_regional_lawyers.py --apply    # insert
    ./venv/Scripts/python.exe scripts/seed_demo_regional_lawyers.py --remove   # delete this roster only
"""
import asyncio
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

import scripts.seed_demo_subtype_lawyers as base  # noqa: E402

ROSTER_TAG = "regional-2026-12-11"

ROSTER = [
    # ── Sindh ──
    dict(full_name="Zubair Ahmed Qazi", province="sindh", exp=15, rating=0, reviews=0, year=2010, seq=7311,
         specs=["civil", "property", "Property", "Inheritance"],
         bio="Civil advocate, Karachi. Possession and declaration suits under the Specific Relief Act 1877, "
             "partition of inherited property, and title disputes before the civil courts."),
    dict(full_name="Saad Hussain Ansari", province="sindh", exp=12, rating=0, reviews=0, year=2013, seq=7426,
         specs=["corporate", "banking", "civil", "Recovery", "Contract"],
         bio="Corporate advocate, Karachi. Company matters under the Companies Act 2017, banking recovery suits "
             "under the Financial Institutions (Recovery of Finances) Ordinance 2001, and commercial contracts."),
    dict(full_name="Shazia Parveen Laghari", province="sindh", exp=11, rating=0, reviews=0, year=2014, seq=7538,
         specs=["labour", "Service"],
         bio="Labour-law advocate, Karachi and Hyderabad. Wrongful dismissal, unpaid wages and gratuity claims "
             "before the labour courts, and workers' grievance petitions."),
    # ── KPK ──
    dict(full_name="Arif Khan Yousafzai", province="kpk", exp=16, rating=0, reviews=0, year=2009, seq=3411,
         specs=["civil", "property", "Property", "Rent / tenancy", "Recovery"],
         bio="Civil advocate, Peshawar. Possession and partition suits over land and inherited property under "
             "the Specific Relief Act 1877, rent and eviction matters, and recovery suits."),
    dict(full_name="Rabia Gul Khattak", province="kpk", exp=9, rating=0, reviews=0, year=2016, seq=3527,
         specs=["corporate", "banking", "Contract"],
         bio="Corporate advocate, Peshawar. Company registration and disputes under the Companies Act 2017, "
             "banking finance suits, and business contracts."),
    dict(full_name="Irfan Ullah Marwat", province="kpk", exp=13, rating=0, reviews=0, year=2012, seq=3639,
         specs=["labour", "Service"],
         bio="Labour and service advocate, Peshawar. Dismissal and dues claims before the labour courts, and "
             "service matters of provincial employees."),
    # ── Balochistan ──
    dict(full_name="Mahrukh Gul Kakar", province="balochistan", exp=10, rating=0, reviews=0, year=2015, seq=2412,
         specs=["family", "Khula / divorce", "Custody", "Maintenance", "Dowry / haq mehr"],
         bio="Family-court advocate, Quetta. Khula and dissolution suits under the Family Courts Act 1964, custody "
             "under the Guardians and Wards Act 1890, and maintenance under the Muslim Family Laws Ordinance 1961."),
    dict(full_name="Naveed Ahmed Kasi", province="balochistan", exp=14, rating=0, reviews=0, year=2011, seq=2524,
         specs=["civil", "property", "Property", "Inheritance"],
         bio="Civil advocate, Quetta. Land and property possession suits under the Specific Relief Act 1877, "
             "and inheritance and partition disputes."),
    dict(full_name="Asma Rauf Tareen", province="balochistan", exp=8, rating=0, reviews=0, year=2017, seq=2637,
         specs=["corporate", "banking", "Recovery", "Contract"],
         bio="Corporate advocate, Quetta. Company matters under the Companies Act 2017, banking recovery suits, "
             "and commercial contract disputes."),
    dict(full_name="Shahid Hussain Lehri", province="balochistan", exp=12, rating=0, reviews=0, year=2013, seq=2749,
         specs=["labour", "Service"],
         bio="Labour and service advocate, Quetta. Dismissal, unpaid wage and gratuity claims before the labour "
             "courts, and service matters."),
]


def fee_for(entry: dict) -> int:
    """Hourly fee from experience, rounded to Rs 500: 8 yrs ~ Rs 5,500, 16 yrs ~ Rs 8,000
    (inside the Rs 5,000-14,000 the other demo lawyers charge). Added 2026-12-11."""
    return int(round((2500 + entry["exp"] * 350) / 500.0) * 500)


def _doc_with_fee(e, now, _orig=base._doc):
    doc = _orig(e, now)
    doc["lawyer_profile"]["hourly_rate"] = fee_for(e)
    return doc


if __name__ == "__main__":
    base.ROSTER_TAG = ROSTER_TAG
    base.ROSTER = ROSTER
    base._doc = _doc_with_fee
    raise SystemExit(asyncio.run(base.main()))
