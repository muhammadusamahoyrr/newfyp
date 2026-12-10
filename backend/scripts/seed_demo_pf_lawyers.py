"""Fictional demo lawyers for Punjab and Federal (Islamabad) gaps (2026-12-11).

WHY
---
On the client's Lawyers page these filters returned NOTHING:

    punjab   property 0, corporate 0, employment (labour) 0, constitutional 1
    federal  property 0, corporate 0, employment (labour) 0, constitutional 0
             (and only 3 federal lawyers in all)

so a client searching there was told no lawyer exists. This roster fills those
cells. Each lawyer lists the directory practice area (lowercase, the server's
PRACTICE_AREAS: what the Lawyers-page chips filter on) AND the intake sub-type
words (lawyer_service._SUBTYPE_TERMS), so both the directory and intake
matching find them.

These accounts are FICTIONAL -- not real advocates, the bar numbers are not
real enrolment numbers -- and carry `is_demo_seed: True` plus
`demo_roster: "pf-2026-12-11"`, so this roster can be listed or removed on its
own. They must be removed before any public deployment.

Same mechanics as seed_demo_subtype_lawyers.py (reused, not copied): LOCAL DEMO
DB ONLY (refused unless the overlay points at the local database), no usable
password (a random hash, never printed), idempotent by email.

USAGE (from backend/)
    ./venv/Scripts/python.exe scripts/seed_demo_pf_lawyers.py            # dry run
    ./venv/Scripts/python.exe scripts/seed_demo_pf_lawyers.py --apply    # insert
    ./venv/Scripts/python.exe scripts/seed_demo_pf_lawyers.py --remove   # delete this roster only
"""
import asyncio
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

import scripts.seed_demo_subtype_lawyers as base  # noqa: E402

ROSTER_TAG = "pf-2026-12-11"

ROSTER = [
    # ── Punjab ──
    dict(full_name="Hamza Saleem Warraich", province="punjab", exp=14, rating=0, reviews=0, year=2011, seq=8412,
         specs=["civil", "property", "Property", "Inheritance"],
         bio="Civil advocate, Lahore. Possession and declaration suits under the Specific Relief Act 1877, "
             "illegal dispossession complaints under the Illegal Dispossession Act 2005, and inheritance and "
             "mutation (intiqal) disputes."),
    dict(full_name="Mehwish Anjum Sheikh", province="punjab", exp=10, rating=0, reviews=0, year=2015, seq=8530,
         specs=["corporate", "banking", "civil", "Recovery", "Contract"],
         bio="Corporate and banking advocate, Lahore. Company matters under the Companies Act 2017, banking "
             "suits under the Financial Institutions (Recovery of Finances) Ordinance 2001, and contract disputes."),
    dict(full_name="Faisal Javed Sindhu", province="punjab", exp=16, rating=0, reviews=0, year=2009, seq=8619,
         specs=["labour", "civil", "Service"],
         bio="Labour-law advocate, Faisalabad and Lahore. Wrongful dismissal and unpaid dues before the labour "
             "courts under the Punjab Industrial Relations Act 2010, and workers' grievance petitions."),
    dict(full_name="Sadia Kanwal Gill", province="punjab", exp=12, rating=0, reviews=0, year=2013, seq=8744,
         specs=["constitutional", "Writ", "Police", "Service"],
         bio="High Court advocate, Lahore. Article 199 writ petitions against government departments, petitions "
             "where police refuse to register an FIR, and civil service matters."),
    dict(full_name="Noman Akram Bajwa", province="punjab", exp=9, rating=0, reviews=0, year=2016, seq=8851,
         specs=["family", "Dowry / haq mehr", "Maintenance"],
         bio="Family-court advocate, Gujranwala and Lahore. Recovery of dowry articles under the Dowry and Bridal "
             "Gifts (Restriction) Act 1976, haq mehr and maintenance suits under the Family Courts Act 1964."),
    dict(full_name="Uzma Tahir Malik", province="punjab", exp=8, rating=0, reviews=0, year=2017, seq=8968,
         specs=["criminal", "cyber", "Cyber / harassment (PECA)", "Fraud"],
         bio="Criminal advocate, Lahore. Online harassment, fake profiles and cybercrime complaints under the "
             "Prevention of Electronic Crimes Act 2016, and fraud complaints."),
    # ── Federal (Islamabad) ──
    dict(full_name="Bilal Ahmed Abbasi", province="federal", exp=15, rating=0, reviews=0, year=2010, seq=5121,
         specs=["constitutional", "Writ", "Service"],
         bio="Advocate, Islamabad High Court. Article 199 writ petitions against federal ministries and "
             "authorities, and federal civil service matters."),
    dict(full_name="Hina Zafar Qureshi", province="federal", exp=11, rating=0, reviews=0, year=2014, seq=5236,
         specs=["constitutional", "Police", "Writ"],
         bio="Advocate, Islamabad High Court. Petitions on police inaction and illegal detention, harassment by "
             "officials, and fundamental-rights writs."),
    dict(full_name="Owais Rehman Satti", province="federal", exp=13, rating=0, reviews=0, year=2012, seq=5348,
         specs=["civil", "property", "Property", "Rent / tenancy"],
         bio="Civil advocate, Islamabad. Property possession and title disputes, CDA plot matters, and eviction "
             "and rent cases under the Islamabad Rent Restriction Ordinance 2001."),
    dict(full_name="Samina Yaqoob Raja", province="federal", exp=12, rating=0, reviews=0, year=2013, seq=5457,
         specs=["corporate", "banking", "civil", "Recovery", "Contract"],
         bio="Corporate advocate, Islamabad. SECP and company matters, banking court recovery suits, and "
             "commercial contract disputes."),
    dict(full_name="Junaid Haider Kiani", province="federal", exp=14, rating=0, reviews=0, year=2011, seq=5563,
         specs=["labour", "Service"],
         bio="Labour-law advocate, Islamabad. Trans-provincial establishments before the National Industrial "
             "Relations Commission under the Industrial Relations Act 2012, and unpaid wage and dismissal claims."),
    dict(full_name="Ayesha Farooq Janjua", province="federal", exp=10, rating=0, reviews=0, year=2015, seq=5672,
         specs=["family", "Khula / divorce", "Custody", "Maintenance"],
         bio="Family-court advocate, Islamabad. Khula and dissolution suits, custody under the Guardians and Wards "
             "Act 1890, and maintenance under the Muslim Family Laws Ordinance 1961."),
    dict(full_name="Kamran Nazir Dar", province="federal", exp=13, rating=0, reviews=0, year=2012, seq=5789,
         specs=["criminal", "Bail", "FIR", "Cheque bounce (489-F)", "Cyber / harassment (PECA)"],
         bio="Criminal advocate, Islamabad. Bail applications under the Criminal Procedure Code 1898, FIR "
             "matters, section 489-F cheque cases, and FIA cybercrime complaints."),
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
