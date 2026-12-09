"""Give the local demo data realistic names (2026-12-07, FYP evaluation prep).

The evaluation asks for "meaningful names, records and transactions; not
test123". The local demo database still carried developer names -- "Test
Client", "UI Check Client", "Smoke Lawyer", cases titled "cc" and "no", and
agreements whose body was the withdrawn-template notice. This script renames
them in place, so every login, case, appointment and payment keeps working.

WHAT IT CHANGES
  * the FICTIONAL developer accounts' display names (emails and passwords are
    untouched). The seeded directory lawyers (seed_demo_lawyers.py) and any
    real person's account are never touched;
  * every copy of those names (agreement parties and text, payment snapshots,
    case messages, meeting proposals, notifications, draft plans);
  * junk case titles (and descriptions where the title was junk too);
  * the agreements whose body was the withdrawn notice get real Pakistani
    sample wording; an agreement whose text changes gets its digest
    (`body_sha256`) recomputed, in the row and in its audit entries, so the
    stored digest still matches the stored text.

NOT CHANGED: generated document PDFs (re-made by seed_demo_doc_flow.py,
which needs Chroma), auth, passwords, emails.

SAFETY
  * LOCAL ONLY: refuses anything but attorney_ai_local on localhost:27018.
  * Dry run by default; --apply writes.
  * Before writing, every old value is saved to a JSON backup.

USAGE
    cd backend
    ./venv/Scripts/python.exe scripts/demo_realistic_names.py            # show
    ./venv/Scripts/python.exe scripts/demo_realistic_names.py --apply    # write
"""
from __future__ import annotations

import argparse
import asyncio
import html
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

MONGO_URL = "mongodb://localhost:27018/?directConnection=true"
DB_NAME = "attorney_ai_local"
BACKUP_DIR = Path.home() / "Documents" / "AttorneyAI demo documents" / "db-backups"
TEMPLATES_JS = BACKEND.parent / "frontend" / "src" / "components" / "client" / "agreementTemplates.js"

# Old display name -> new display name. FICTIONAL developer accounts only.
RENAMES = {
    "Test Client": "Sana Riaz",
    "Test Lawyer": "Imran Haider Bukhari",
    "UI Check Client": "Zeeshan Akhtar",
    "Demo Advocate": "Saadia Mirza",
    "Docshot Client": "Usman Ghani",
    "Smoke Client": "Areeba Khalid",
    "Smoke Lawyer": "Tahir Mehmood Awan",
    "Client Preview": "Mehwish Anwar",
    "Preview Advocate": "Kashif Nawaz",
    "Adv. Preview Lawyer": "Faiza Siddiqui",
    "Demo Admin": "Faisal Nadeem",
    "Smoke Admin": "Nadia Hussain",
}
# Party names typed into agreements by hand.
PARTY_RENAMES = {"test": "Kamran Aslam", "Awais": "Awais Raza"}

# case_number -> (title, description or None to keep)
CASE_FIXES = {
    "SMK-2026-001": ("Cheque dishonour — Rs. 1.2 million (s. 489-F PPC)",
                     "A buyer paid for stock with a post-dated cheque of Rs. 1,200,000 that bounced for insufficient funds. Client wants an FIR and recovery."),
    "SMK-2026-002": ("Wrongful dismissal — unpaid final settlement",
                     "Client was dismissed from a textile mill in Faisalabad after nine years without notice; final settlement and gratuity not paid."),
    "SMK-2026-003": ("Mutation of inherited land — Sheikhupura",
                     "Revenue record still shows the late father as owner of 6 kanal; the brothers refuse to join the inheritance mutation."),
    "ATT-2026-D22AAC10": ("Security deposit not returned — DHA Phase 5 house",
                          "Tenant vacated in October 2026; landlord is withholding the Rs. 300,000 security deposit without giving reasons."),
    "ATT-2026-A52F3ACC": ("Defective car sold by dealer — refund claim",
                          "A used car bought from a Lahore dealer in September 2026 had a concealed engine fault; dealer refuses repair or refund."),
    "ATT-2026-A39B82AC": ("Landlord withholding security deposit", None),
    "ATT-2026-A0774897": ("Security deposit not returned — Johar Town flat", None),
    "ATT-2026-598B0E17": ("کرایہ داری کا تنازعہ — رہنمائی درکار", None),
    "ATT-2026-FDBCBAA0": ("مالک مکان زرِ ضمانت واپس نہیں کر رہا", None),
    "ATT-2026-91CFC5C6": ("دوست کو دیا گیا قرض واپس نہیں ملا", None),
    "ATT-2026-478F166B": ("Business partner refusing to return Rs. 5 lakh investment", None),
    "ATT-2026-BB76D488": ("Online fraud — Rs. 75,000 lost to a fake bank call",
                          "Client received a call from someone posing as her bank, shared an OTP, and Rs. 75,000 was transferred out. Wants to report it to the FIA Cyber Crime Wing."),
    "ATT-2026-BD161BD9": ("Neighbour's construction blocking the street",
                          "A neighbour in Samanabad has extended his boundary wall into the shared street, blocking vehicle access to the client's house."),
    "ATT-2026-DB3B1710": ("Three months' salary unpaid — private school",
                          "Client taught at a private school in Rawalpindi; salary for August–October 2026 (Rs. 45,000 a month) was not paid after she resigned."),
}

# Agreement title -> template key in agreementTemplates.js, for bodies that are
# still the withdrawn notice.
NOTICE_TEMPLATE = {"Employment Contract": "EMPLOYMENT", "Non-Disclosure Agreement": "NDA",
                   "Partnership Agreement": "PARTNERSHIP"}
FILL = {
    "[CITY]": "Lahore", "[DATE]": "1 December 2026",
    "[EMPLOYER NAME]": "Tariq Textiles (Pvt) Ltd", "[EMPLOYER ADDRESS]": "21-A, Industrial Estate, Kot Lakhpat, Lahore",
    "[EMPLOYEE NAME]": "Kamran Aslam", "[FATHER'S NAME]": "Muhammad Aslam", "[CNIC]": "35202-XXXXXXX-X",
    "[EMPLOYEE ADDRESS]": "House 9, Street 3, Township, Lahore", "[JOB TITLE]": "Accounts Officer",
    "[DEPARTMENT]": "Finance", "[START DATE]": "1 January 2027", "[WORK LOCATION]": "the Employer's office at Kot Lakhpat, Lahore",
    "[AMOUNT]": "85,000", "[AMOUNT IN WORDS]": "eighty-five thousand", "[ANNUAL LEAVE]": "14",
    "[CASUAL LEAVE]": "10", "[SICK LEAVE]": "8", "[AUTHORISED PERSON AND DESIGNATION]": "Zeeshan Akhtar, Director",
    "[DISCLOSING PARTY NAME]": "Zeeshan Akhtar", "[RECEIVING PARTY NAME]": "Tahir Mehmood Awan",
    "[ADDRESS]": "Lahore", "[PURPOSE, e.g. evaluating a possible business arrangement]": "evaluating a possible joint venture in textile exports",
    "[FIRM NAME]": "Tariq & Raza Traders", "[NATURE OF BUSINESS]": "wholesale trading of cotton yarn",
    "[PARTNER 1 NAME]": "Zeeshan Akhtar", "[PARTNER 2 NAME]": "Awais Raza", "[PARTNER 1]": "Zeeshan Akhtar",
    "[PARTNER 2]": "Awais Raza", "[RATIO]": "50:50", "[BANK AND BRANCH]": "Meezan Bank, Shah Alam Market branch",
    "[PARTNER NAME]": "Awais Raza", "[NAME]": "", "[NAME, CNIC]": "",
}


def _refuse_unless_local(url: str, name: str) -> None:
    if "localhost:27018" not in url or name != DB_NAME:
        raise SystemExit("REFUSED: this script only runs on attorney_ai_local at localhost:27018.")


def _template_bodies() -> dict[str, str]:
    src = TEMPLATES_JS.read_text(encoding="utf-8")
    return dict(re.findall(r"^const ([A-Z]+) = `(.*?)`;", src, flags=re.S | re.M))


def _fill(text: str) -> str:
    for k, v in FILL.items():
        text = text.replace(k, v)
    text = text.replace("[2]", "2").replace("[3]", "3").replace("[7]", "7").replace("[30]", "30")
    text = text.replace("[8]", "8").replace("[6]", "6").replace("[7th]", "7th").replace("[30 June]", "30 June")
    text = text.replace("[both Partners jointly / either Partner]", "both Partners jointly")
    text = text.replace("[borrowing, buying or selling property, and admitting a new partner]",
                        "borrowing, buying or selling property, and admitting a new partner")
    text = text.replace("[50% / 50%]", "50% / 50%")
    return text


def _to_html(text: str) -> str:
    return "".join(f"<p>{html.escape(line, quote=False)}</p>" for line in text.replace("\r\n", "\n").split("\n") if line.strip())


def _replace_names(s: str) -> str:
    for old, new in RENAMES.items():
        s = s.replace(old, new)
    return s


class Plan:
    def __init__(self):
        self.ops: list[tuple[str, dict, dict]] = []   # (collection, filter, $set)
        self.backup: list[dict] = []

    def set(self, col: str, doc: dict, changes: dict):
        changes = {k: v for k, v in changes.items() if _get(doc, k) != v}
        if not changes:
            return
        self.backup.append({"collection": col, "_id": doc["_id"], "old": {k: _get(doc, k) for k in changes}})
        self.ops.append((col, {"_id": doc["_id"]}, changes))


def _get(doc, dotted):
    cur = doc
    for part in dotted.split("."):
        if isinstance(cur, list):
            cur = cur[int(part)]
        elif isinstance(cur, dict):
            cur = cur.get(part)
        else:
            return None
    return cur


async def build(db) -> Plan:
    from app.services.agreement_service import body_digest, is_unreviewed_template

    plan = Plan()

    # users
    async for u in db.users.find({"full_name": {"$in": list(RENAMES)}}):
        ch = {"full_name": RENAMES[u["full_name"]]}
        if u.get("name") in RENAMES:
            ch["name"] = RENAMES[u["name"]]
        plan.set("users", u, ch)

    # agreements
    bodies = _template_bodies()
    async for a in db.agreements.find({}):
        ch = {}
        for i, p in enumerate(a.get("parties") or []):
            n = p.get("full_name")
            new = RENAMES.get(n) or PARTY_RENAMES.get(n)
            if new:
                ch[f"parties.{i}.full_name"] = new
        body = a.get("body_html") or ""
        new_body = body
        if is_unreviewed_template(body) and a.get("title") in NOTICE_TEMPLATE:
            new_body = _to_html(_fill(bodies[NOTICE_TEMPLATE[a["title"]]]))
        new_body = _replace_names(new_body)
        if new_body != body:
            ch["body_html"] = new_body
            old_digest = a.get("body_sha256")
            new_digest = body_digest(new_body)
            ch["body_sha256"] = new_digest
            for i, e in enumerate(a.get("audit_log") or []):
                if old_digest and e.get("body_sha256") == old_digest:
                    ch[f"audit_log.{i}.body_sha256"] = new_digest
        plan.set("agreements", a, ch)

    # cases
    async for c in db.cases.find({}):
        ch = {}
        fix = CASE_FIXES.get(c.get("case_number"))
        if fix:
            ch["title"] = fix[0]
            if fix[1]:
                ch["description"] = fix[1]
        for i, m in enumerate(c.get("messages") or []):
            if m.get("sender_name") in RENAMES:
                ch[f"messages.{i}.sender_name"] = RENAMES[m["sender_name"]]
        for i, m in enumerate(c.get("milestones") or []):
            t = m.get("title") or ""
            if _replace_names(t) != t:
                ch[f"milestones.{i}.title"] = _replace_names(t)
        plan.set("cases", c, ch)

    # snapshots and copies
    async for p in db.payments.find({}):
        ch = {}
        for f in ("payer_snapshot.name", "payee_snapshot.name"):
            v = _get(p, f)
            if v in RENAMES:
                ch[f] = RENAMES[v]
        plan.set("payments", p, ch)
    for col, fields in (("meeting_proposals", ("client_name", "lawyer_name")),
                        ("quick_review_requests", ("client_name", "lawyer_name"))):
        async for d in db[col].find({}):
            plan.set(col, d, {f: RENAMES[d[f]] for f in fields if d.get(f) in RENAMES})
    async for n in db.notifications.find({}):
        b = n.get("body") or ""
        plan.set("notifications", n, {"body": _replace_names(b)})
    async for e in db.event_outbox.find({"payload.body": {"$type": "string"}}):
        b = e["payload"]["body"]
        plan.set("event_outbox", e, {"payload.body": _replace_names(b)})
    async for d in db.document_draft_plans.find({}):
        ch = {}
        for f in ("fields.sender_name", "fields.notice_body", "prompt"):
            v = _get(d, f)
            if isinstance(v, str) and _replace_names(v) != v:
                ch[f] = _replace_names(v)
        plan.set("document_draft_plans", d, ch)
    return plan


async def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--apply", action="store_true", help="write the changes (default: show them)")
    args = ap.parse_args()
    _refuse_unless_local(MONGO_URL, DB_NAME)

    from motor.motor_asyncio import AsyncIOMotorClient
    db = AsyncIOMotorClient(MONGO_URL)[DB_NAME]
    plan = await build(db)

    by_col: dict[str, int] = {}
    for col, _f, ch in plan.ops:
        by_col[col] = by_col.get(col, 0) + 1
    print("rows to change:", by_col or "none")
    for col, f, ch in plan.ops:
        if col in ("users", "cases", "agreements"):
            shown = {k: (v[:60] + "…" if isinstance(v, str) and len(v) > 60 else v) for k, v in ch.items()
                     if not k.startswith("audit_log") and k != "body_sha256"}
            print(f"  {col:11s} {str(f['_id'])[:10]:10s} {shown}")
    if not args.apply:
        print("\nDry run. Run again with --apply to write.")
        return 0

    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    path = BACKUP_DIR / f"demo_realistic_names-{stamp}.json"
    path.write_text(json.dumps(plan.backup, default=str, ensure_ascii=False, indent=1), encoding="utf-8")
    print("backup written:", path)
    for col, f, ch in plan.ops:
        await db[col].update_one(f, {"$set": ch})
    print("applied", len(plan.ops), "updates")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
