"""Intake short forms, chosen by SUB-TYPE (2026-12-08).

WHY
---
A form keyed only on the category ("civil") asks a property owner, a landlord
and a business partner the same questions. Each sub-type gets its own form;
"Something else" in any category gets the three general questions.

Rules this module enforces (the client owns the category):

  * The form the server accepts is the one REGISTERED for the chosen
    category + sub-type, at its current version. A form id or version that does
    not match is refused, so a family form can never be stored under a property
    case.
  * Answers are validated against the form: unknown questions, unknown options
    and over-long text are refused; questions hidden by a `show_if` are dropped.
  * "Don't know" is an answer, kept as UNKNOWN in the fact ledger -- never
    guessed into a yes or a no.
  * Free text must not carry a CNIC number (it is not needed and is a risk).

The documents lists are SUGGESTED, not legal requirements: they are shown as
"usually asked for" / "can also help", and the readiness level counts papers
only. It is never a case strength or a chance of winning. The wording here has
NOT been reviewed by a lawyer yet.

Pure data + pure functions. Nothing here calls a model or the database.
"""
from __future__ import annotations

import re
from typing import Any

FORMS_VERSION = "intake-forms-2026-12-08"
DONT_KNOW = "dont_know"
_MAX_TEXT = 200
_CNIC = re.compile(r"\b\d{5}[-\s]?\d{7}[-\s]?\d\b")


def L(en: str, ur: str) -> dict:
    return {"en": en, "ur": ur}


def opt(oid: str, en: str, ur: str) -> dict:
    return {"id": oid, "label": L(en, ur)}


def single(fid, en, ur, options, *, required=True, show_if=None, hint=None):
    return {"id": fid, "kind": "single", "label": L(en, ur), "options": options,
            "required": required, "show_if": show_if, "hint": hint}


def multi(fid, en, ur, options, *, required=True, show_if=None, hint=None):
    return {"id": fid, "kind": "multi", "label": L(en, ur), "options": options,
            "required": required, "show_if": show_if, "hint": hint}


def text(fid, en, ur, *, required=True, show_if=None, hint=None, placeholder=None):
    return {"id": fid, "kind": "text", "label": L(en, ur), "options": [],
            "required": required, "show_if": show_if, "hint": hint,
            "placeholder": placeholder}


def when(field: str, *any_of: str) -> dict:
    return {"field": field, "any": list(any_of)}


YES_NO = [opt("yes", "Yes", "ہاں"), opt("no", "No", "نہیں")]

# ── Forms ────────────────────────────────────────────────────────────────────

FORMS: dict[str, dict] = {}


def _form(form_id: str, version: int, title_en: str, title_ur: str, fields: list) -> None:
    FORMS[form_id] = {"form_id": form_id, "version": version,
                      "title": L(title_en, title_ur), "fields": fields}


_form("general", 1, "General questions", "عام سوالات", [
    text("started_when", "When did it start?", "یہ کب شروع ہوا؟", placeholder="e.g. about 3 months ago"),
    single("against_whom", "Who is it against?", "یہ کس کے خلاف ہے؟", [
        opt("person", "A person", "کوئی شخص"), opt("company", "A company", "کوئی کمپنی"),
        opt("government", "Government office", "سرکاری دفتر")]),
    single("deadline", "Is there a deadline or hearing?", "کیا کوئی آخری تاریخ یا پیشی ہے؟", YES_NO),
    text("wanted_text", "What result do you want?", "آپ کیا نتیجہ چاہتے ہیں؟",
         hint="In a line, e.g. get my money back, stop the harassment, get my job back.",
         placeholder="e.g. get my money back"),
])

_form("family.khula", 1, "Khula / divorce", "خلع / طلاق", [
    text("nikah_date", "When was the nikah?", "نکاح کب ہوا؟", placeholder="e.g. March 2019"),
    single("living_together", "Living together now?", "کیا ابھی ساتھ رہ رہے ہیں؟", [
        opt("yes", "Yes", "ہاں"), opt("separated", "Separated", "الگ ہیں")]),
    single("children", "Do you have children?", "کیا بچے ہیں؟", YES_NO, required=False),
    text("children_ages", "Their ages", "ان کی عمریں", required=False,
         show_if=when("children", "yes"), placeholder="e.g. 4 and 2"),
    multi("wanted", "What do you want?", "آپ کیا چاہتی/چاہتے ہیں؟", [
        opt("end_marriage", "End the marriage (khula / divorce)", "نکاح ختم کرنا (خلع / طلاق)"),
        opt("maintenance", "Maintenance", "نان نفقہ"),
        opt("custody", "Custody of children", "بچوں کی حوالگی"),
        opt("dowry_mehr", "Return of dowry / haq mehr", "جہیز / حق مہر کی واپسی")]),
])

_form("family.custody", 1, "Custody of children", "بچوں کی حوالگی", [
    text("children_ages", "How many children, and their ages?", "کتنے بچے ہیں اور ان کی عمریں؟",
         placeholder="e.g. 2 — ages 6 and 3"),
    single("live_with", "Who do they live with now?", "بچے ابھی کس کے ساتھ رہتے ہیں؟", [
        opt("me", "With me", "میرے ساتھ"), opt("other_parent", "With the other parent", "دوسرے والد/والدہ کے ساتھ"),
        opt("someone_else", "With someone else", "کسی اور کے ساتھ")]),
    single("marriage_status", "The marriage is…", "نکاح کی حالت…", [
        opt("separated", "Separated", "الگ ہیں"), opt("divorced", "Divorced", "طلاق ہو چکی")]),
    multi("wanted", "What do you want?", "آپ کیا چاہتے ہیں؟", [
        opt("custody", "Custody", "حوالگی"), opt("visitation", "Time to meet the children", "بچوں سے ملاقات"),
        opt("maintenance", "Maintenance for the children", "بچوں کا خرچہ"),
        opt("stop_removal", "Stop the children being taken away", "بچوں کو لے جانے سے روکنا")]),
])

_form("family.maintenance", 1, "Maintenance (nafqa)", "نان نفقہ", [
    multi("who_for", "Maintenance for…", "خرچہ کس کے لیے…", [
        opt("me", "Me", "میرے لیے"), opt("children", "The children", "بچوں کے لیے")]),
    text("stopped_when", "When did payments stop?", "خرچہ کب سے بند ہے؟", placeholder="e.g. August 2026"),
    single("living_together", "Living together now?", "کیا ابھی ساتھ رہ رہے ہیں؟", [
        opt("yes", "Yes", "ہاں"), opt("separated", "Separated", "الگ ہیں")]),
    text("his_work", "What does he do for work, if you know?", "وہ کیا کام کرتا ہے، اگر معلوم ہو؟",
         required=False),
    multi("wanted", "What do you want?", "آپ کیا چاہتی ہیں؟", [
        opt("monthly", "Monthly maintenance", "ماہانہ خرچہ"),
        opt("past", "Unpaid past maintenance", "پچھلا بقایا خرچہ")]),
])

_form("family.dowry", 1, "Dowry / haq mehr", "جہیز / حق مہر", [
    multi("claim", "What is this about?", "یہ کس بارے میں ہے؟", [
        opt("dowry_items", "Dowry items (jahez)", "جہیز کا سامان"), opt("haq_mehr", "Haq mehr", "حق مہر")]),
    text("mehr_amount", "Haq mehr written in the nikah nama", "نکاح نامے میں لکھا حق مہر",
         required=False, show_if=when("claim", "haq_mehr"), placeholder="e.g. PKR 200,000"),
    single("items_where", "Where are the dowry items now?", "جہیز کا سامان ابھی کہاں ہے؟", [
        opt("with_husband", "With the husband", "شوہر کے پاس"),
        opt("with_his_family", "With his family", "اس کے گھر والوں کے پاس")],
        show_if=when("claim", "dowry_items")),
    single("marriage_status", "The marriage is…", "نکاح کی حالت…", [
        opt("married", "Still married", "ابھی نکاح میں"), opt("separated", "Separated", "الگ ہیں"),
        opt("divorced", "Divorced", "طلاق ہو چکی")]),
    multi("wanted", "What do you want?", "آپ کیا چاہتی ہیں؟", [
        opt("return_items", "Return of the items", "سامان کی واپسی"),
        opt("value_of_items", "Their value in money", "سامان کی قیمت"),
        opt("mehr_payment", "Payment of haq mehr", "حق مہر کی ادائیگی")]),
])

_form("civil.property", 1, "Property / qabza", "جائیداد / قبضہ", [
    single("kind", "What kind of property?", "کس قسم کی جائیداد؟", [
        opt("house", "House", "مکان"), opt("plot", "Plot", "پلاٹ"), opt("shop", "Shop", "دکان"),
        opt("agricultural", "Agricultural land", "زرعی زمین")]),
    text("location", "Where is it?", "یہ کہاں ہے؟", placeholder="e.g. Gulshan-e-Iqbal, Karachi"),
    single("possession", "Who holds it now?", "ابھی قبضہ کس کے پاس ہے؟", [
        opt("me", "I do", "میرے پاس"), opt("other_side", "The other side", "دوسرے فریق کے پاس"),
        opt("someone_else", "Someone else", "کسی اور کے پاس")]),
    single("other_side", "The dispute is with…", "جھگڑا کس سے ہے…", [
        opt("family_member", "A family member", "خاندان کا فرد"), opt("buyer_seller", "A buyer / seller", "خریدار / بیچنے والا"),
        opt("tenant", "A tenant", "کرایہ دار"), opt("occupier", "A neighbour / occupier", "پڑوسی / قابض"),
        opt("government", "A government office", "سرکاری دفتر")]),
    multi("papers", "Which papers do you have?", "آپ کے پاس کون سے کاغذات ہیں؟", [
        opt("registry", "Registry / sale deed", "رجسٹری / بیع نامہ"), opt("fard_intiqal", "Fard / intiqal", "فرد / انتقال"),
        opt("stamp_agreement", "Stamp-paper agreement", "اسٹامپ پیپر معاہدہ"), opt("none", "None yet", "ابھی کوئی نہیں")],
        hint="You attach them in step 2 — nothing is uploaded here."),
    multi("wanted", "What do you want?", "آپ کیا چاہتے ہیں؟", [
        opt("possession_back", "Get possession back", "قبضہ واپس لینا"),
        opt("stop_construction", "Stop construction", "تعمیر رکوانا"),
        opt("partition", "Partition / my share", "تقسیم / میرا حصہ"),
        opt("compensation", "Payment / compensation", "رقم / معاوضہ")]),
])

_form("civil.rent", 1, "Rent / tenant", "کرایہ / کرایہ دار", [
    single("you_are", "You are the…", "آپ ہیں…", [
        opt("landlord", "Landlord", "مالک مکان"), opt("tenant", "Tenant", "کرایہ دار")]),
    single("property_kind", "What is rented?", "کیا کرائے پر ہے؟", [
        opt("house", "House / flat", "مکان / فلیٹ"), opt("shop", "Shop / office", "دکان / دفتر")]),
    single("written_agreement", "Is there a written rent agreement?", "کیا کرایہ نامہ لکھا ہوا ہے؟", YES_NO),
    text("monthly_rent", "Monthly rent", "ماہانہ کرایہ", required=False, placeholder="e.g. PKR 45,000"),
    multi("problem", "What is the problem?", "مسئلہ کیا ہے؟", [
        opt("unpaid_rent", "Rent not paid", "کرایہ ادا نہیں ہوا"), opt("eviction", "Eviction / vacating", "خالی کروانا"),
        opt("deposit", "Security deposit", "سیکیورٹی ڈپازٹ"), opt("rent_increase", "Rent increase", "کرائے میں اضافہ")]),
    multi("wanted", "What do you want?", "آپ کیا چاہتے ہیں؟", [
        opt("get_rent", "Get the rent paid", "کرایہ وصول کرنا"), opt("vacate", "Get the property vacated", "جگہ خالی کروانا"),
        opt("stay", "Keep living / working there", "وہیں رہنا / کام جاری رکھنا"),
        opt("deposit_back", "Deposit back", "ڈپازٹ واپس لینا")]),
])

_form("civil.money_owed", 1, "Money owed / business deal", "واجب الادا رقم / کاروباری معاملہ", [
    text("amount", "How much is owed?", "کتنی رقم واجب ہے؟", placeholder="e.g. PKR 850,000"),
    text("due_when", "When was it due?", "یہ کب ادا ہونی تھی؟", placeholder="e.g. January 2026"),
    single("notice_sent", "Legal notice sent?", "کیا قانونی نوٹس بھیجا؟", YES_NO),
    single("purpose", "What was the money for?", "یہ رقم کس لیے تھی؟", [
        opt("loan", "Loan to a person", "کسی کو قرض"), opt("business", "Business / partnership", "کاروبار / شراکت"),
        opt("goods_services", "Goods or services", "سامان یا خدمات"), opt("salary", "Salary / dues", "تنخواہ / واجبات")]),
    multi("proof", "Written proof you have", "آپ کے پاس لکھا ہوا ثبوت", [
        opt("agreement", "Written agreement", "تحریری معاہدہ"), opt("cheque", "Cheque", "چیک"),
        opt("bank_transfer", "Bank transfer / receipts", "بینک ٹرانسفر / رسیدیں"),
        opt("messages", "Messages", "پیغامات"), opt("nothing", "Nothing written", "کچھ لکھا ہوا نہیں")]),
    single("partnership_registered", "Is the partnership registered?", "کیا شراکت رجسٹرڈ ہے؟", YES_NO,
           show_if=when("purpose", "business")),
    text("share", "Your share", "آپ کا حصہ", required=False, show_if=when("purpose", "business"),
         placeholder="e.g. 40%"),
    single("is_company", "Is it a company (Pvt Ltd)?", "کیا یہ کمپنی (پرائیویٹ لمیٹڈ) ہے؟", YES_NO,
           show_if=when("purpose", "business")),
    multi("wanted", "What do you want?", "آپ کیا چاہتے ہیں؟", [
        opt("money_back", "Get the money back", "رقم واپس لینا"),
        opt("end_partnership", "End the partnership", "شراکت ختم کرنا"),
        opt("accounts", "Accounts of the business", "کاروبار کا حساب"), opt("settle", "Settle", "صلح / تصفیہ")]),
])

_form("criminal.cheque_bounce", 1, "Cheque bounce", "چیک باؤنس", [
    single("side", "You are…", "آپ…", [
        opt("received", "The one who got the cheque", "جسے چیک ملا"),
        opt("gave", "The one who gave it", "جس نے چیک دیا")]),
    text("amount", "Cheque amount", "چیک کی رقم", placeholder="e.g. PKR 300,000"),
    text("cheque_date", "Date on the cheque", "چیک پر تاریخ", placeholder="e.g. 2 October 2026"),
    single("return_memo", "Bank's return slip?", "بینک کی واپسی کی پرچی؟", [
        opt("have", "I have it", "میرے پاس ہے"), opt("no", "No", "نہیں")],
        hint="The slip the bank gives when a cheque bounces."),
    single("fir_filed", "Police complaint or FIR filed?", "کیا پولیس شکایت یا ایف آئی آر درج ہوئی؟", YES_NO),
    single("drawer", "Who gave the cheque?", "چیک کس نے دیا؟", [
        opt("person", "A person", "کوئی شخص"), opt("business", "A business", "کوئی کاروبار")], required=False),
    multi("wanted", "What do you want?", "آپ کیا چاہتے ہیں؟", [
        opt("money", "Get the money", "رقم لینا"), opt("criminal_case", "Start a criminal case", "فوجداری مقدمہ"),
        opt("settle", "Settle", "صلح / تصفیہ")]),
])

_form("criminal.fir", 1, "FIR / police case", "ایف آئی آر / پولیس کیس", [
    single("role", "Which is it?", "کون سی صورت ہے؟", [
        opt("against_me", "An FIR is against me / my family", "ایف آئی آر میرے / میرے گھر والوں کے خلاف ہے"),
        opt("want_to_file", "I want to register an FIR", "میں ایف آئی آر درج کروانا چاہتا ہوں"),
        opt("filed_by_me", "I registered an FIR", "میں نے ایف آئی آر درج کروائی")]),
    text("police_station", "Police station", "تھانہ", required=False, placeholder="e.g. Saddar, Rawalpindi"),
    text("happened_when", "When did it happen?", "یہ کب ہوا؟", placeholder="e.g. 14 November 2026"),
    single("arrested", "Has anyone been arrested?", "کیا کوئی گرفتار ہوا ہے؟", YES_NO),
    single("injuries", "Was anyone hurt?", "کیا کسی کو چوٹ آئی؟", YES_NO, required=False),
    multi("wanted", "What do you want?", "آپ کیا چاہتے ہیں؟", [
        opt("bail", "Bail", "ضمانت"), opt("register_fir", "Get the FIR registered", "ایف آئی آر درج کروانا"),
        opt("defend", "Defend the case", "کیس کا دفاع"), opt("compromise", "Compromise", "صلح")]),
])

_form("criminal.bail", 1, "Bail", "ضمانت", [
    single("who", "Bail for…", "ضمانت کس کے لیے…", [
        opt("me", "Me", "میرے لیے"), opt("family_member", "A family member", "گھر کے فرد کے لیے")]),
    single("arrest_status", "Arrested yet?", "کیا گرفتاری ہو چکی؟", [
        opt("arrested", "Already arrested", "گرفتار ہو چکا"),
        opt("fear_arrest", "Not yet — fear of arrest", "ابھی نہیں — گرفتاری کا ڈر")]),
    single("fir_known", "Do you know the FIR number?", "کیا ایف آئی آر نمبر معلوم ہے؟", YES_NO),
    single("applied_before", "Applied for bail before?", "کیا پہلے ضمانت کی درخواست دی؟", [
        opt("no", "No", "نہیں"), opt("rejected", "Yes, it was refused", "ہاں، مسترد ہوئی")], required=False),
])

_form("constitutional.govt_decision", 1, "A government office's decision", "سرکاری دفتر کا فیصلہ", [
    text("office", "Which government office?", "کون سا سرکاری دفتر؟", placeholder="e.g. the city development authority"),
    single("what_they_did", "What did they do?", "انہوں نے کیا کیا؟", [
        opt("refused", "Refused my application", "میری درخواست رد کی"), opt("delayed", "Have not decided for a long time", "بہت دیر سے فیصلہ نہیں کیا"),
        opt("wrong_order", "Passed an order against me", "میرے خلاف حکم دیا")]),
    single("applied_before", "Did you apply or complain to them first?", "کیا آپ نے پہلے ان کو درخواست یا شکایت دی؟", YES_NO),
    text("when", "When did this happen?", "یہ کب ہوا؟", placeholder="e.g. June 2026"),
    multi("wanted", "What do you want?", "آپ کیا چاہتے ہیں؟", [
        opt("reverse", "The decision changed", "فیصلہ بدلوانا"), opt("decide", "My application decided", "درخواست پر فیصلہ"),
        opt("compensation", "Compensation", "معاوضہ")]),
])

_form("constitutional.police_inaction", 1, "Police not acting", "پولیس کارروائی نہیں کر رہی", [
    single("issue", "What is happening?", "کیا ہو رہا ہے؟", [
        opt("no_fir", "Police will not register my FIR", "پولیس ایف آئی آر درج نہیں کر رہی"),
        opt("harassment", "Police are harassing me", "پولیس مجھے ہراساں کر رہی ہے"),
        opt("detention", "Someone is held without a case", "کسی کو بغیر کیس کے روکا ہوا ہے")]),
    multi("applied_to", "Who have you gone to already?", "آپ پہلے کس کے پاس جا چکے ہیں؟", [
        opt("police_station", "The police station", "تھانہ"), opt("senior_officer", "A senior police officer", "سینئر پولیس افسر"),
        opt("none", "Nobody yet", "ابھی کسی کے پاس نہیں")]),
    text("when", "Since when?", "کب سے؟", placeholder="e.g. 2 weeks"),
    multi("wanted", "What do you want?", "آپ کیا چاہتے ہیں؟", [
        opt("register_fir", "FIR registered", "ایف آئی آر درج ہو"), opt("stop_harassment", "Harassment stopped", "ہراسانی بند ہو"),
        opt("release", "The person released", "اس شخص کی رہائی")]),
])

# ── Categories and sub-types ─────────────────────────────────────────────────


def sub(sid: str, en: str, ur: str, form_id: str) -> dict:
    return {"id": sid, "label": L(en, ur), "form_id": form_id}


CATEGORIES: list[dict] = [
    {"id": "family", "label": L("Family", "خاندانی"), "subtypes": [
        sub("khula", "Khula / divorce", "خلع / طلاق", "family.khula"),
        sub("custody", "Custody", "حوالگی", "family.custody"),
        sub("maintenance", "Maintenance (nafqa)", "نان نفقہ", "family.maintenance"),
        sub("dowry", "Dowry / haq mehr", "جہیز / حق مہر", "family.dowry"),
        sub("other", "Something else", "کچھ اور", "general")]},
    {"id": "civil", "label": L("Civil", "دیوانی"), "subtypes": [
        sub("property", "Property / qabza", "جائیداد / قبضہ", "civil.property"),
        sub("rent", "Rent / tenant", "کرایہ / کرایہ دار", "civil.rent"),
        sub("money_owed", "Money owed / business deal", "واجب رقم / کاروباری معاملہ", "civil.money_owed"),
        sub("other", "Something else", "کچھ اور", "general")]},
    {"id": "criminal", "label": L("Criminal", "فوجداری"), "subtypes": [
        sub("fir", "FIR / police case", "ایف آئی آر / پولیس کیس", "criminal.fir"),
        sub("bail", "Bail", "ضمانت", "criminal.bail"),
        sub("cheque_bounce", "Cheque bounce", "چیک باؤنس", "criminal.cheque_bounce"),
        sub("fraud", "Fraud", "دھوکہ دہی", "general"),
        sub("harassment", "Harassment / cyber", "ہراسانی / سائبر", "general"),
        sub("other", "Something else", "کچھ اور", "general")]},
    {"id": "constitutional", "label": L("Constitutional", "آئینی"), "subtypes": [
        sub("govt_decision", "A government office's decision", "سرکاری دفتر کا فیصلہ", "constitutional.govt_decision"),
        sub("police_inaction", "Police not acting", "پولیس کارروائی نہیں کر رہی", "constitutional.police_inaction"),
        sub("other", "Something else", "کچھ اور", "general")]},
]

_CATEGORY_IDS = {c["id"] for c in CATEGORIES}


def subtype_entry(category: str | None, subtype: str | None) -> dict | None:
    for c in CATEGORIES:
        if c["id"] == category:
            for s in c["subtypes"]:
                if s["id"] == subtype:
                    return s
    return None


def form_for(category: str | None, subtype: str | None) -> dict | None:
    s = subtype_entry(category, subtype)
    return FORMS.get(s["form_id"]) if s else None


# ── Suggested documents (NOT legal requirements) ─────────────────────────────


def doc(did, en, ur, why_en, why_ur, *, tier="usual", show_if=None, upload=True,
        how_en=None, how_ur=None, unsure_en=None, unsure_ur=None) -> dict:
    return {"id": did, "label": L(en, ur), "why": L(why_en, why_ur), "tier": tier,
            "show_if": show_if, "upload": upload,
            "how_to_get": L(how_en, how_ur) if how_en else None,
            "unsure_hint": L(unsure_en, unsure_ur) if unsure_en else None}


_CNIC_DOC = doc("cnic", "A valid CNIC", "درست شناختی کارڈ",
                "The court needs it to identify you.", "عدالت کو آپ کی شناخت کے لیے چاہیے۔",
                upload=False,
                how_en="Apply or renew at a NADRA office.", how_ur="نادرا دفتر سے بنوائیں یا تجدید کروائیں۔")
_NIKAH = doc("nikah_nama", "Nikah nama", "نکاح نامہ",
             "Proves the marriage and the haq mehr.", "نکاح اور حق مہر کا ثبوت۔",
             how_en="A copy is kept at the Union Council where the nikah was registered.",
             how_ur="جس یونین کونسل میں نکاح رجسٹر ہوا وہاں اس کی کاپی ہوتی ہے۔")
_BFORM = doc("children_bform", "Children's B-forms", "بچوں کے ب-فارم",
             "Usually asked for when children are part of the case.", "جب کیس میں بچے شامل ہوں تو عموماً مانگے جاتے ہیں۔",
             how_en="From a NADRA office, with the parent's CNIC.", how_ur="والد/والدہ کے شناختی کارڈ کے ساتھ نادرا دفتر سے۔")

DOCUMENTS: dict[str, list[dict]] = {
    "general": [
        _CNIC_DOC,
        doc("any_papers", "Any papers about the matter", "اس معاملے سے متعلق کوئی بھی کاغذات",
            "Letters, receipts, agreements or messages.", "خطوط، رسیدیں، معاہدے یا پیغامات۔", tier="helpful"),
    ],
    "family.khula": [
        _NIKAH, _CNIC_DOC,
        doc("husband_address", "Husband's name and last known address", "شوہر کا نام اور آخری معلوم پتہ",
            "So the court can send him notice.", "تاکہ عدالت اسے نوٹس بھیج سکے۔", upload=False),
        {**_BFORM, "show_if": [when("children", "yes"), when("wanted", "maintenance", "custody")]},
        doc("separation_proof", "Proof of when you separated", "الگ ہونے کی تاریخ کا ثبوت",
            "Shows the date he left.", "دکھاتا ہے کہ وہ کب گیا۔", tier="helpful",
            show_if=when("living_together", "separated"),
            unsure_en="This can be messages from that time, or a relative or neighbour who can confirm it.",
            unsure_ur="اس وقت کے پیغامات، یا کوئی رشتہ دار یا پڑوسی جو تصدیق کر سکے۔"),
        doc("husband_income", "Proof of his income", "اس کی آمدنی کا ثبوت",
            "Helps the court decide the maintenance amount.", "عدالت کو خرچے کی رقم طے کرنے میں مدد دیتا ہے۔",
            tier="helpful", show_if=when("wanted", "maintenance"),
            how_en="Not essential — tell your lawyer what you know about his work.",
            how_ur="ضروری نہیں — وکیل کو بتائیں کہ آپ اس کے کام کے بارے میں کیا جانتی ہیں۔"),
        doc("dowry_list", "List of dowry items", "جہیز کے سامان کی فہرست",
            "Shows what was given.", "دکھاتی ہے کہ کیا دیا گیا۔", tier="helpful",
            show_if=when("wanted", "dowry_mehr")),
    ],
    "family.custody": [
        _BFORM, _NIKAH, _CNIC_DOC,
        doc("divorce_papers", "Divorce papers", "طلاق کے کاغذات", "Shows the marriage has ended.",
            "دکھاتے ہیں کہ نکاح ختم ہو چکا۔", show_if=when("marriage_status", "divorced")),
        doc("school_records", "School or medical records of the children", "بچوں کے اسکول یا طبی ریکارڈ",
            "Show who has been caring for them.", "دکھاتے ہیں کہ ان کی دیکھ بھال کون کر رہا ہے۔", tier="helpful"),
    ],
    "family.maintenance": [
        _NIKAH, _CNIC_DOC,
        {**_BFORM, "show_if": when("who_for", "children")},
        doc("expense_proof", "Proof of expenses", "اخراجات کا ثبوت",
            "School fees, medical bills or rent.", "اسکول فیس، طبی بل یا کرایہ۔", tier="helpful"),
        doc("husband_income", "Proof of his income", "اس کی آمدنی کا ثبوت",
            "Helps the court decide the amount.", "عدالت کو رقم طے کرنے میں مدد دیتا ہے۔", tier="helpful"),
        doc("payment_stop", "Records showing payments stopped", "خرچہ بند ہونے کا ریکارڈ",
            "Bank or message records.", "بینک یا پیغامات کا ریکارڈ۔", tier="helpful"),
    ],
    "family.dowry": [
        _NIKAH, _CNIC_DOC,
        doc("dowry_list", "List of dowry items", "جہیز کے سامان کی فہرست", "Shows what was given.",
            "دکھاتی ہے کہ کیا دیا گیا۔", show_if=when("claim", "dowry_items")),
        doc("dowry_receipts", "Receipts or photos of the items", "سامان کی رسیدیں یا تصاویر",
            "Show the items and their value.", "سامان اور اس کی قیمت دکھاتی ہیں۔", tier="helpful",
            show_if=when("claim", "dowry_items")),
        doc("divorce_papers", "Divorce papers", "طلاق کے کاغذات", "Shows the marriage has ended.",
            "دکھاتے ہیں کہ نکاح ختم ہو چکا۔", tier="helpful", show_if=when("marriage_status", "divorced")),
    ],
    "civil.property": [
        doc("ownership_papers", "Registry / sale deed", "رجسٹری / بیع نامہ", "Shows who owns the property.",
            "دکھاتا ہے کہ جائیداد کا مالک کون ہے۔",
            how_en="A certified copy can be asked for at the Sub-Registrar's office.",
            how_ur="سب رجسٹرار کے دفتر سے مصدقہ نقل لی جا سکتی ہے۔"),
        doc("fard", "Fard / land record", "فرد / زمین کا ریکارڈ", "The official land record entry.",
            "زمین کے سرکاری ریکارڈ کا اندراج۔",
            how_en="From the land record office (patwari / record centre).",
            how_ur="لینڈ ریکارڈ آفس (پٹواری / ریکارڈ سینٹر) سے۔"),
        _CNIC_DOC,
        doc("death_certificate", "Death certificate", "وفات کا سرٹیفکیٹ",
            "Usually asked for when the property was inherited.", "جب جائیداد وراثت میں ملی ہو تو عموماً مانگا جاتا ہے۔",
            show_if=when("other_side", "family_member"),
            how_en="From the Union Council where the death was registered.",
            how_ur="جس یونین کونسل میں وفات درج ہوئی وہاں سے۔"),
        doc("heirs_list", "List of legal heirs", "قانونی ورثاء کی فہرست",
            "Shows who shares the property.", "دکھاتی ہے کہ جائیداد میں کون شریک ہے۔",
            show_if=when("other_side", "family_member"),
            how_en="Your lawyer can help get a succession certificate.",
            how_ur="آپ کا وکیل وراثتی سرٹیفکیٹ بنوانے میں مدد کر سکتا ہے۔"),
        doc("photos_now", "Photos of the property now", "جائیداد کی موجودہ تصاویر",
            "Show the current state or construction.", "موجودہ حالت یا تعمیر دکھاتی ہیں۔", tier="helpful"),
        doc("bills", "Property tax or utility bills", "پراپرٹی ٹیکس یا بجلی گیس کے بل",
            "Can show who has been using the property.", "دکھا سکتے ہیں کہ جائیداد کون استعمال کر رہا ہے۔", tier="helpful"),
    ],
    "civil.rent": [
        doc("rent_agreement", "Rent agreement", "کرایہ نامہ", "Shows the rent and the terms.",
            "کرایہ اور شرائط دکھاتا ہے۔", show_if=when("written_agreement", "yes")),
        _CNIC_DOC,
        doc("rent_receipts", "Rent receipts or bank transfers", "کرائے کی رسیدیں یا بینک ٹرانسفر",
            "Show what was paid and when.", "دکھاتی ہیں کہ کیا اور کب ادا ہوا۔", tier="helpful"),
        doc("tenant_registration", "Tenant registration form (police)", "کرایہ دار رجسٹریشن فارم (پولیس)",
            "Shows the tenancy was registered.", "دکھاتا ہے کہ کرایہ داری رجسٹر ہوئی۔", tier="helpful"),
        doc("notices", "Notices or messages between you", "آپس کے نوٹس یا پیغامات",
            "Show what each side asked for.", "دکھاتے ہیں کہ ہر فریق نے کیا مانگا۔", tier="helpful"),
    ],
    "civil.money_owed": [
        doc("payment_proof", "Proof the money was given", "رقم دینے کا ثبوت",
            "A bank transfer, receipt or cheque.", "بینک ٹرانسفر، رسید یا چیک۔"),
        _CNIC_DOC,
        doc("partnership_deed", "Partnership deed", "شراکت نامہ", "Shows the partners and their shares.",
            "شراکت داروں اور ان کے حصے دکھاتا ہے۔", show_if=when("purpose", "business")),
        doc("agreement_copy", "The written agreement", "تحریری معاہدہ", "Shows what was agreed.",
            "دکھاتا ہے کہ کیا طے ہوا تھا۔", tier="helpful"),
        doc("legal_notice_copy", "Copy of the legal notice", "قانونی نوٹس کی کاپی", "Shows you asked first.",
            "دکھاتی ہے کہ آپ نے پہلے مطالبہ کیا۔", tier="helpful", show_if=when("notice_sent", "yes")),
        doc("admission_messages", "Messages where they admit the debt", "پیغامات جن میں قرض مانا گیا ہو",
            "Can support your claim.", "آپ کے دعوے کی تائید کر سکتے ہیں۔", tier="helpful"),
    ],
    "criminal.cheque_bounce": [
        doc("cheque", "The cheque", "چیک", "Keep the original safe; attach a photo.",
            "اصل چیک محفوظ رکھیں؛ تصویر لگائیں۔", show_if=when("side", "received")),
        doc("return_memo", "Bank's return slip", "بینک کی واپسی کی پرچی", "Shows the cheque bounced.",
            "دکھاتی ہے کہ چیک باؤنس ہوا۔", show_if=when("side", "received"),
            how_en="Ask your bank for the cheque return memo.", how_ur="اپنے بینک سے چیک ریٹرن میمو مانگیں۔"),
        _CNIC_DOC,
        doc("deal_proof", "Why the cheque was given", "چیک کیوں دیا گیا",
            "An agreement or messages about the deal.", "معاملے کے بارے میں معاہدہ یا پیغامات۔", tier="helpful"),
        doc("paid_proof", "Proof of anything already paid", "پہلے سے ادا شدہ رقم کا ثبوت",
            "Shows what was settled.", "دکھاتا ہے کہ کیا ادا ہو چکا۔", tier="helpful", show_if=when("side", "gave")),
    ],
    "criminal.fir": [
        doc("fir_copy", "Copy of the FIR", "ایف آئی آر کی کاپی", "Shows the exact allegation.",
            "الزام کی تفصیل دکھاتی ہے۔", show_if=when("role", "against_me", "filed_by_me"),
            how_en="Ask at the police station; your lawyer can also get it.",
            how_ur="تھانے سے مانگیں؛ وکیل بھی حاصل کر سکتا ہے۔"),
        _CNIC_DOC,
        doc("medical_report", "Medical report (MLC)", "میڈیکل رپورٹ (ایم ایل سی)", "Records the injuries.",
            "چوٹوں کا ریکارڈ۔", show_if=when("injuries", "yes")),
        doc("witnesses", "Names of people who saw it", "دیکھنے والوں کے نام", "They can confirm what happened.",
            "وہ تصدیق کر سکتے ہیں کہ کیا ہوا۔", tier="helpful", upload=False),
        doc("photos_videos", "Photos, videos or messages", "تصاویر، ویڈیو یا پیغامات",
            "Can support your account.", "آپ کے بیان کی تائید کر سکتے ہیں۔", tier="helpful"),
    ],
    "criminal.bail": [
        doc("fir_copy", "Copy of the FIR", "ایف آئی آر کی کاپی", "The bail application is based on it.",
            "ضمانت کی درخواست اسی پر مبنی ہوتی ہے۔",
            how_en="Ask at the police station; your lawyer can also get it.",
            how_ur="تھانے سے مانگیں؛ وکیل بھی حاصل کر سکتا ہے۔"),
        _CNIC_DOC,
        doc("previous_order", "The earlier bail order", "پچھلا ضمانت کا حکم", "Shows why it was refused.",
            "دکھاتا ہے کہ کیوں مسترد ہوئی۔", show_if=when("applied_before", "rejected")),
        doc("surety_proof", "Proof of address or job", "پتے یا ملازمت کا ثبوت",
            "Can help show the person will appear in court.", "دکھانے میں مدد دیتا ہے کہ وہ عدالت میں پیش ہوگا۔",
            tier="helpful"),
    ],
    "constitutional.govt_decision": [
        doc("order_letter", "The order or letter you received", "موصول ہونے والا حکم یا خط",
            "Shows exactly what was decided.", "دکھاتا ہے کہ بالکل کیا فیصلہ ہوا۔"),
        doc("application_copy", "Copy of your application", "آپ کی درخواست کی کاپی", "Shows what you asked for and when.",
            "دکھاتی ہے کہ آپ نے کیا اور کب مانگا۔", show_if=when("applied_before", "yes")),
        _CNIC_DOC,
        doc("follow_ups", "Reminders, diary numbers or receipts", "یاد دہانیاں، ڈائری نمبر یا رسیدیں",
            "Show you followed up.", "دکھاتے ہیں کہ آپ نے پیروی کی۔", tier="helpful"),
    ],
    "constitutional.police_inaction": [
        doc("complaint_copy", "Copy of your complaint", "آپ کی شکایت کی کاپی", "Shows you went to the police first.",
            "دکھاتی ہے کہ آپ پہلے پولیس کے پاس گئے۔", show_if=when("applied_to", "police_station", "senior_officer")),
        _CNIC_DOC,
        doc("witnesses", "Names of people who saw it", "دیکھنے والوں کے نام", "They can confirm what happened.",
            "وہ تصدیق کر سکتے ہیں کہ کیا ہوا۔", tier="helpful", upload=False),
    ],
}

# "What usually happens next" -- general guidance only.
NEXT_STEPS: dict[str, list[dict]] = {
    "family.khula": [
        L("A lawyer files your suit in the Family Court of your district.", "وکیل آپ کے ضلع کی فیملی کورٹ میں دعویٰ دائر کرتا ہے۔"),
        L("The court sends notice and first tries reconciliation.", "عدالت نوٹس بھیجتی ہے اور پہلے صلح کی کوشش کرتی ہے۔"),
        L("If that fails, the court hears both sides.", "صلح نہ ہو تو عدالت دونوں فریقوں کو سنتی ہے۔"),
        L("The court decides on khula; maintenance with it or separately.", "عدالت خلع کا فیصلہ کرتی ہے؛ خرچہ ساتھ یا الگ طے ہوتا ہے۔"),
    ],
    "civil.property": [
        L("A lawyer checks your papers and the land record.", "وکیل آپ کے کاغذات اور زمین کا ریکارڈ دیکھتا ہے۔"),
        L("Often a legal notice is sent to the other side first.", "اکثر پہلے دوسرے فریق کو قانونی نوٹس بھیجا جاتا ہے۔"),
        L("A suit is filed in the civil court; a stay can be asked for.", "دیوانی عدالت میں دعویٰ دائر ہوتا ہے؛ حکم امتناعی مانگا جا سکتا ہے۔"),
        L("Both sides give evidence, then the court decides.", "دونوں فریق ثبوت دیتے ہیں، پھر عدالت فیصلہ کرتی ہے۔"),
    ],
    "civil.money_owed": [
        L("A lawyer usually sends a legal notice first.", "وکیل عموماً پہلے قانونی نوٹس بھیجتا ہے۔"),
        L("If unpaid, a recovery suit is filed in the civil court.", "ادائیگی نہ ہو تو دیوانی عدالت میں ریکوری کا دعویٰ دائر ہوتا ہے۔"),
        L("The court hears both sides and decides.", "عدالت دونوں فریقوں کو سن کر فیصلہ کرتی ہے۔"),
    ],
    "criminal.cheque_bounce": [
        L("A lawyer reviews the cheque and the return slip.", "وکیل چیک اور واپسی کی پرچی دیکھتا ہے۔"),
        L("A criminal complaint, a money claim, or both may be filed.", "فوجداری شکایت، رقم کا دعویٰ، یا دونوں دائر ہو سکتے ہیں۔"),
        L("The court hears the case; settlement is possible at any stage.", "عدالت کیس سنتی ہے؛ کسی بھی مرحلے پر صلح ممکن ہے۔"),
    ],
}


# ── Conditions and validation ────────────────────────────────────────────────


def _cond_ok(cond: Any, answers: dict) -> bool:
    if not cond:
        return True
    if isinstance(cond, list):
        return all(_cond_ok(c, answers) for c in cond)
    val = answers.get(cond.get("field"))
    wanted = set(cond.get("any") or [])
    if isinstance(val, list):
        return bool(wanted & set(val))
    return val in wanted


def visible_fields(form: dict, answers: dict) -> list[dict]:
    return [f for f in form["fields"] if _cond_ok(f.get("show_if"), answers)]


class FormError(ValueError):
    """A form payload that does not belong to the chosen sub-type, or bad answers."""


def _clean_value(field: dict, value: Any) -> Any:
    kind = field["kind"]
    option_ids = {o["id"] for o in field["options"]}
    if kind == "single":
        if not isinstance(value, str) or (value not in option_ids and value != DONT_KNOW):
            raise FormError(f"'{field['id']}' has an answer that is not one of its choices.")
        return value
    if kind == "multi":
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise FormError(f"'{field['id']}' must be a list of choices.")
        seen = list(dict.fromkeys(value))
        if DONT_KNOW in seen and len(seen) > 1:
            raise FormError(f"'{field['id']}' cannot be both 'don't know' and an answer.")
        if any(v not in option_ids and v != DONT_KNOW for v in seen):
            raise FormError(f"'{field['id']}' has an answer that is not one of its choices.")
        return seen
    # text
    if not isinstance(value, str):
        raise FormError(f"'{field['id']}' must be text.")
    v = value.strip()
    if len(v) > _MAX_TEXT:
        raise FormError(f"'{field['id']}' is too long (max {_MAX_TEXT} characters).")
    if _CNIC.search(v):
        raise FormError("Please don't type a CNIC number here — it is not needed.")
    return v


def _is_answered(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, list):
        return len(value) > 0
    return str(value).strip() != ""


def validate_answers(category: str, subtype: str, form_id: str, form_version: int,
                     answers: dict, *, partial: bool = False) -> dict:
    """The cleaned answers for the form registered to this sub-type.

    Refuses a form id or version that does not belong to `category`/`subtype`.
    `partial=True` (drafts) skips the required-answer check only.
    """
    if category not in _CATEGORY_IDS:
        raise FormError("Unknown case category.")
    form = form_for(category, subtype)
    if form is None:
        raise FormError("This sub-type does not belong to the chosen category.")
    if form_id != form["form_id"] or int(form_version) != form["version"]:
        raise FormError("This form does not match the chosen sub-type. Reload the page.")
    if not isinstance(answers, dict):
        raise FormError("Answers must be an object.")
    by_id = {f["id"]: f for f in form["fields"]}
    unknown = set(answers) - set(by_id)
    if unknown:
        raise FormError(f"Unknown question(s): {', '.join(sorted(unknown))}.")
    cleaned: dict[str, Any] = {}
    for fid, value in answers.items():
        if value is None or value == "" or value == []:
            continue
        cleaned[fid] = _clean_value(by_id[fid], value)
    # Questions hidden by an earlier answer are dropped, not stored.
    visible = {f["id"] for f in visible_fields(form, cleaned)}
    cleaned = {k: v for k, v in cleaned.items() if k in visible}
    if not partial:
        missing = [f["id"] for f in visible_fields(form, cleaned)
                   if f.get("required") and not _is_answered(cleaned.get(f["id"]))]
        if missing:
            raise FormError(f"Please answer: {', '.join(missing)}.")
    return cleaned


# ── Documents, readiness and the fact ledger ─────────────────────────────────


def documents_for(category: str | None, subtype: str | None, answers: dict | None) -> list[dict]:
    """Suggested documents that apply to these answers."""
    s = subtype_entry(category, subtype)
    if not s:
        return list(DOCUMENTS["general"])
    key = s["form_id"]
    items = DOCUMENTS.get(key) or DOCUMENTS["general"]
    return [d for d in items if _cond_ok(d.get("show_if"), answers or {})]


DOC_STATES = ("have", "no", "unsure")


def clean_document_answers(category: str | None, subtype: str | None, form_answers: dict | None,
                           doc_answers: dict) -> dict:
    if not isinstance(doc_answers, dict):
        raise FormError("Document answers must be an object.")
    known = {d["id"] for d in documents_for(category, subtype, form_answers)}
    out = {}
    for did, state in doc_answers.items():
        if did not in known:
            raise FormError(f"Unknown document: {did}.")
        if state not in DOC_STATES:
            raise FormError(f"'{did}' must be have, no or unsure.")
        out[did] = state
    return out


def papers_readiness(category: str | None, subtype: str | None, form_answers: dict | None,
                     doc_answers: dict | None) -> dict:
    """How complete the PAPERS are. Never a case strength or chance of winning."""
    docs = documents_for(category, subtype, form_answers)
    answers = doc_answers or {}
    usual = [d for d in docs if d["tier"] == "usual"]
    have = [d["id"] for d in usual if answers.get(d["id"]) == "have"]
    missing = [d["id"] for d in usual if answers.get(d["id"]) == "no"]
    to_check = [d["id"] for d in docs if answers.get(d["id"]) == "unsure"]
    unanswered = [d["id"] for d in docs if d["id"] not in answers]
    if not usual:
        level = "not_applicable"
    elif not any(d["id"] in answers for d in usual):
        level = "not_started"
    elif len(have) == len(usual):
        level = "ready"
    elif len(have) * 2 >= len(usual):
        level = "partly_ready"
    else:
        level = "needs_documents"
    return {"level": level, "usual_have": len(have), "usual_total": len(usual),
            "missing": missing, "to_check": to_check, "unanswered": unanswered,
            "basis": "papers_only"}


def _label_of(field: dict, value: Any) -> str:
    names = {o["id"]: o["label"]["en"] for o in field["options"]}
    if isinstance(value, list):
        return ", ".join(names.get(v, v) for v in value)
    return names.get(value, value) if field["kind"] == "single" else str(value)


def form_facts(category: str | None, subtype: str | None, answers: dict | None) -> list[dict]:
    """Form answers as ledger entries, each tied to its question id."""
    form = form_for(category, subtype)
    if not form or not answers:
        return []
    out = []
    for f in visible_fields(form, answers):
        if f["id"] not in answers:
            continue
        v = answers[f["id"]]
        unknown = v == DONT_KNOW or v == [DONT_KNOW]
        out.append({
            "question_id": f"form:{form['form_id']}:{f['id']}",
            "question": f["label"]["en"],
            "answer": None if unknown else _label_of(f, v),
            "status": "unknown" if unknown else "stated",
            "kind": f["kind"],
            "source": "intake_form",
        })
    return out


_HINT_SKIP = {"yes", "no", DONT_KNOW}


def retrieval_hint(category: str | None, subtype: str | None, answers: dict | None) -> str:
    """Words for the law SEARCH only (2026-12-10): the sub-type's name and the
    topic options the client picked ("Security deposit", "The one who got the
    cheque"). A short story such as "what can I do next" gave the retriever
    nothing to match, so no law was found. Never shown to the analysis model as
    something the client said; yes / no / don't-know answers stay out."""
    s = subtype_entry(category, subtype)
    if not s or s["id"] == "other":
        return ""
    parts = [s["label"]["en"]]
    form = FORMS.get(s["form_id"])
    if form and form["form_id"] != "general" and answers:
        for f in visible_fields(form, answers):
            v = answers.get(f["id"])
            if f["kind"] != "single" or not v or v in _HINT_SKIP:
                continue
            parts.append(_label_of(f, v))
    return ". ".join(dict.fromkeys(p for p in parts if p))


def registry() -> dict:
    """Everything the intake UI needs to draw the forms (served by GET /intake/forms)."""
    return {"version": FORMS_VERSION, "dont_know": DONT_KNOW, "categories": CATEGORIES,
            "forms": FORMS, "documents": DOCUMENTS, "next_steps": NEXT_STEPS}
