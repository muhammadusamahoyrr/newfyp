"""Templates the admin uploads (2026-12-08).

The admin uploads a Word file; its text becomes a template whose
`[Square bracket]` phrases are the fields a user fills. Who sees it is the
admin's choice (`audience`): clients, lawyers, both, or nobody ("hidden",
the default -- an uploaded text has not been reviewed by a lawyer).

How it reaches users, without a new rendering path:
  * clients: listed in Documents beside the built-in templates, opened in the
    same template editor (its wording carries `[[FIELD]]` tokens, exactly as a
    built-in template's text does), and drafted as an `uploaded_document` --
    a free-text document rendered like an edited one;
  * lawyers: listed in Legal Drafting as a starting text, with the same
    `[Field]` placeholders the built-in library uses.

The uploaded FILE is never stored or served: only the text read from it,
sanitised by the same cleaner every editor HTML goes through.
"""
from __future__ import annotations

import io
import re
import secrets
import zipfile
from datetime import datetime, timezone
from html import escape

from app.core.exceptions import AppValidationError, NotFoundError

AUDIENCES = ("clients", "lawyers", "both", "hidden")
CATEGORIES = ("Property", "Family", "Civil", "Criminal", "Court", "Corporate", "Employment", "General")
MAX_FILE_BYTES = 5 * 1024 * 1024
_MAX_UNZIPPED = 40 * 1024 * 1024       # a zip bomb is refused before parsing
_MAX_HTML = 400_000
_MAX_PARAGRAPHS = 3000
_MAX_FIELDS = 60
# A field is a bracketed phrase with at least one letter: "[Tenant name]".
# "[2019] SCMR 12" or "[ ]" are not fields.
_FIELD = re.compile(r"\[([^\[\]\n<>]{1,60})\]")
_TOKEN = re.compile(r"\[\[([A-Z0-9_]{1,48})\]\]")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _col():
    from app.db.mongodb import get_database
    return get_database()["uploaded_templates"]


def role_sees(role: str | None, audience: str | None) -> bool:
    if audience == "both":
        return role in ("client", "lawyer")
    if audience == "clients":
        return role == "client"
    if audience == "lawyers":
        return role == "lawyer"
    return False


# ── reading the file ─────────────────────────────────────────────────────────

def parse_docx(data: bytes) -> str:
    """The text of a .docx as simple, sanitised HTML (paragraphs, bold,
    italic, underline, alignment, tables). Refuses anything that is not a
    small, real Word document."""
    if not data:
        raise AppValidationError("The file is empty.")
    if len(data) > MAX_FILE_BYTES:
        raise AppValidationError("The file is larger than 5 MB.")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            names = z.namelist()
            if "word/document.xml" not in names:
                raise AppValidationError("This is not a Word (.docx) file.")
            if sum(i.file_size for i in z.infolist()) > _MAX_UNZIPPED:
                raise AppValidationError("The file is too large to read.")
    except zipfile.BadZipFile:
        raise AppValidationError("This is not a Word (.docx) file.")

    try:
        import docx                                    # python-docx
        from docx.table import Table
        from docx.text.paragraph import Paragraph
        document = docx.Document(io.BytesIO(data))
    except AppValidationError:
        raise
    except Exception:  # noqa: BLE001 -- any unreadable document
        raise AppValidationError("The Word file could not be read. Save it again as .docx and retry.")

    def para_html(p) -> str:
        parts = []
        runs = [r for r in p.runs if r.text]
        if "[" in "".join(r.text for r in runs):
            # A field can span runs ("[Tenant" bold, " name]" not): keep the
            # paragraph's text whole so every [Field] stays one piece, bold
            # only when all of it is.
            text = escape("".join(r.text for r in runs))
            if runs and all(r.bold for r in runs):
                text = f"<strong>{text}</strong>"
            runs = []
            parts.append(text)
        for run in runs:
            text = escape(run.text or "")
            if not text:
                continue
            if run.underline:
                text = f"<u>{text}</u>"
            if run.italic:
                text = f"<em>{text}</em>"
            if run.bold:
                text = f"<strong>{text}</strong>"
            parts.append(text)
        inner = "".join(parts) or "<br>"
        align = {1: "center", 2: "right", 3: "justify"}.get(
            int(p.alignment) if p.alignment is not None else 0)
        style = f' style="text-align:{align}"' if align else ""
        return f"<p{style}>{inner}</p>"

    out: list[str] = []
    count = 0
    body = document.element.body
    for child in body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]
        count += 1
        if count > _MAX_PARAGRAPHS:
            break
        if tag == "p":
            out.append(para_html(Paragraph(child, document)))
        elif tag == "tbl":
            rows = []
            for row in Table(child, document).rows:
                cells = "".join(
                    "<td>" + "".join(para_html(p) for p in cell.paragraphs) + "</td>" for cell in row.cells)
                rows.append(f"<tr>{cells}</tr>")
            out.append("<table><tbody>" + "".join(rows) + "</tbody></table>")
    html = "".join(out)
    # Drop the empty paragraphs at both ends.
    html = re.sub(r"^(<p[^>]*><br></p>)+|(<p[^>]*><br></p>)+$", "", html)
    if not re.sub(r"<[^>]+>", "", html).strip():
        raise AppValidationError("The Word file has no text.")
    return clean_html(html)


def clean_html(html: str) -> str:
    from app.services.document_service import _clean_draft_html
    html = _clean_draft_html(str(html or ""))
    if len(html) > _MAX_HTML:
        raise AppValidationError("The template text is too long.")
    return html


# ── fields ───────────────────────────────────────────────────────────────────

def _key_for(label: str) -> str:
    key = re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_")[:40]
    if not key or not key[0].isalpha():
        key = f"field_{key}" if key else "field"
    return key


def fields_in(html: str) -> list[dict]:
    """The `[Label]` phrases in the text, in order, each once, as
    {key, label}. Searched in the visible text, so a tag never splits one."""
    from app.services.document_service import visible_text
    seen: dict[str, dict] = {}
    by_label: dict[str, str] = {}
    for m in _FIELD.finditer(visible_text(html)):
        label = " ".join(m.group(1).split())
        # Any letter, in any script (2026-12-09): an Urdu label like [نام] was
        # skipped, so a template written in Urdu had no fields at all.
        if not re.search(r"[^\W\d_]", label) or re.fullmatch(r"[_.\- ]+", label):
            continue
        if label.lower() in by_label:
            continue
        key = _key_for(label) if re.search(r"[A-Za-z]", label) else f"field_{len(seen) + 1}"
        while key in seen:                      # two labels slugging alike
            key = f"{key}_{len(seen) + 1}"
        by_label[label.lower()] = key
        if key not in seen:
            seen[key] = {"key": key, "label": label}
        if len(seen) >= _MAX_FIELDS:
            break
    return list(seen.values())


def token_html(html: str, fields: list[dict]) -> str:
    """The text with each `[Label]` as the editor's `[[KEY]]` token."""
    by_label = {f["label"].lower(): f["key"] for f in fields}

    def swap(m):
        label = " ".join(m.group(1).split()).lower()
        key = by_label.get(label)
        return f"[[{key.upper()}]]" if key else m.group(0)
    return _FIELD.sub(swap, html)


def fill_tokens(html: str, values: dict, fields: list[dict]) -> str:
    """`[[KEY]]` -> the value typed (escaped). An empty one STAYS `[[KEY]]`
    (2026-12-09): the drafting workspace counts, highlights and fills exactly
    these, so its Placeholders panel lists every detail still to fill."""
    def swap(m):
        name = m.group(1)
        value = str(values.get(name.lower()) or "").strip()
        return escape(value[:2000]) if value else m.group(0)
    return _TOKEN.sub(swap, html)


# ── records ──────────────────────────────────────────────────────────────────

def _check_meta(label, category, audience, plan) -> None:
    from app.services.template_access import PLANS
    if not isinstance(label, str) or not 3 <= len(label.strip()) <= 120:
        raise AppValidationError("Give the template a name of 3 to 120 characters.")
    if category not in CATEGORIES:
        raise AppValidationError("Choose a category from the list.")
    if audience not in AUDIENCES:
        raise AppValidationError("Shown to must be clients, lawyers, both or hidden.")
    if plan not in PLANS:
        raise AppValidationError("Plan must be free, professional or firm.")


def _public(doc: dict, *, with_text: bool = False) -> dict:
    out = {
        "template_type": doc["_id"], "label": doc.get("label"), "category": doc.get("category"),
        "audience": doc.get("audience", "hidden"), "plan": doc.get("plan", "free"),
        "fields": doc.get("fields") or [], "source": doc.get("source") or "uploaded",
        "created_at": doc.get("created_at"), "created_by_name": doc.get("created_by_name"),
        "filename": doc.get("filename"),
    }
    if with_text:
        out["body_html"] = doc.get("body_html") or ""
    return out


async def create(actor: dict, *, label: str, category: str, audience: str, plan: str,
                 body_html: str, filename: str | None = None) -> dict:
    label = (label or "").strip()
    _check_meta(label, category, audience, plan)
    html = clean_html(body_html)
    if not re.sub(r"<[^>]+>", "", html).strip():
        raise AppValidationError("The template has no text.")
    doc = {
        "_id": "up_" + secrets.token_hex(6),
        "label": label, "category": category, "audience": audience, "plan": plan,
        "body_html": html, "fields": fields_in(html),
        "filename": (filename or "")[:120] or None,
        "created_by": actor.get("_id"), "created_by_name": actor.get("full_name"),
        "created_at": _now(), "updated_at": _now(), "deleted": False,
    }
    await _col().insert_one(doc)
    from app.services.admin_service import _audit
    await _audit(actor, "template_uploaded", doc["_id"],
                 {"label": label, "audience": audience, "plan": plan, "fields": len(doc["fields"])})
    return _public(doc, with_text=True)


async def _get(tid: str) -> dict:
    doc = await _col().find_one({"_id": tid, "deleted": {"$ne": True}})
    if not doc:
        raise NotFoundError("Template")
    return doc


async def update(actor: dict, tid: str, patch: dict) -> dict:
    doc = await _get(tid)
    s: dict = {}
    label = patch.get("label", doc["label"])
    category = patch.get("category", doc["category"])
    audience = patch.get("audience", doc.get("audience", "hidden"))
    plan = patch.get("plan", doc.get("plan", "free"))
    _check_meta(label.strip() if isinstance(label, str) else label, category, audience, plan)
    s.update(label=label.strip(), category=category, audience=audience, plan=plan)
    if "body_html" in patch:
        html = clean_html(patch["body_html"])
        if not re.sub(r"<[^>]+>", "", html).strip():
            raise AppValidationError("The template has no text.")
        s.update(body_html=html, fields=fields_in(html))
    s["updated_at"] = _now()
    await _col().update_one({"_id": tid}, {"$set": s})
    from app.services.admin_service import _audit
    await _audit(actor, "template_updated", tid, {k: v for k, v in s.items() if k not in ("body_html", "updated_at")}
                 | ({"text_changed": True} if "body_html" in patch else {}))
    return _public({**doc, **s}, with_text=True)


async def remove(actor: dict, tid: str) -> dict:
    """Taken off the list (kept, marked deleted). Drafts already made from it
    are documents of their own and are not touched."""
    await _get(tid)
    await _col().update_one({"_id": tid}, {"$set": {"deleted": True, "audience": "hidden", "updated_at": _now()}})
    from app.services.admin_service import _audit
    await _audit(actor, "template_deleted", tid, {})
    return {"template_type": tid, "deleted": True}


async def admin_rows() -> list[dict]:
    rows = await _col().find({"deleted": {"$ne": True}}).sort("created_at", -1).to_list(length=500)
    return [_public(r) for r in rows]


async def admin_get(tid: str) -> dict:
    return _public(await _get(tid), with_text=True)


# ── templates switched to the other side (2026-12-09) ───────────────────────
# A lawyer-library template the admin gives to clients, and a client built-in
# given to lawyers, are offered exactly like an uploaded template: the same
# record shape, built here from their own text (never stored twice).

def _humanise(key: str) -> str:
    return key.replace("_", " ").strip().capitalize()


_REG_TEXT: dict[str, str | None] = {}


def registry_text(template_type: str) -> str | None:
    """A client built-in's own wording with each detail as `[Label]`, or
    None for a PDF-only one. Composed once per process (the text is fixed)."""
    if template_type not in _REG_TEXT:
        from app.services import template_registry
        html = None
        if template_registry.text_editable(template_type):
            try:
                from app.services.pdf_generator import template_html
                raw = clean_html(template_html(template_type, {}, mark_all=True))
                html = _TOKEN.sub(lambda m: f"[{_humanise(m.group(1).lower())}]", raw)
            except Exception:  # noqa: BLE001 -- a builder that cannot compose blank
                html = None
        _REG_TEXT[template_type] = html
    return _REG_TEXT[template_type]


def _shared_doc(tid: str, label: str, category: str, audience: str, plan: str,
                html: str, source: str) -> dict:
    html = clean_html(html)
    return {"_id": tid, "label": label, "category": category, "audience": audience,
            "plan": plan, "body_html": html, "fields": fields_in(html), "source": source}


async def _shared_for(role: str | None) -> list[dict]:
    """Templates from the other side this role is shown: the lawyer library
    for clients; client built-ins (their text) for lawyers. A role's own
    built-ins come through its own catalogue, not here."""
    import asyncio
    out: list[dict] = []
    if role == "client":
        from app.services import lawyer_library as lib
        flags = await lib._flags()
        for t in lib.library():
            row = flags.get(lib.flag_id(t["id"]))
            aud = lib._audience(row)
            if aud in ("clients", "both"):
                out.append(_shared_doc(lib.flag_id(t["id"]), t["name"], t["cat"], aud,
                                       lib._plan(row), t["html"], "library"))
    elif role == "lawyer":
        from app.services import template_access, template_registry
        aud_map = await template_access.audience_map()
        plans = await template_access.plan_map()
        for t in template_registry.listing():
            aud = aud_map.get(t["template_type"], "clients")
            if aud not in ("lawyers", "both"):
                continue
            html = await asyncio.to_thread(registry_text, t["template_type"])
            if html:
                out.append(_shared_doc(f"reg_{t['template_type']}", t.get("label") or t["template_type"],
                                       t.get("category") or "General", aud,
                                       plans.get(t["template_type"], "free"), html, "built-in"))
    return out


# ── what users see ───────────────────────────────────────────────────────────

async def visible_for(user: dict) -> list[dict]:
    """The uploaded templates this user's role is shown, and the templates
    switched over from the other side."""
    role = user.get("role")
    want = [a for a in AUDIENCES if role_sees(role, a)]
    if not want:
        return []
    try:
        rows = await _col().find({"deleted": {"$ne": True}, "audience": {"$in": want}}) \
            .sort("label", 1).to_list(length=300)
    except Exception:  # noqa: BLE001 -- the catalogue still lists the built-ins
        rows = []
    try:
        shared = await _shared_for(role)
    except Exception:  # noqa: BLE001
        shared = []
    return [_public(r, with_text=True) for r in rows] + \
        [{**_public(d, with_text=True), "source": d["source"]} for d in shared]


async def get_visible(user: dict, tid: str) -> dict:
    if tid.startswith(("lib_", "reg_")):
        doc = next((d for d in await _shared_for(user.get("role")) if d["_id"] == tid), None)
        if not doc:
            raise NotFoundError("Template")
        return doc
    doc = await _col().find_one({"_id": tid, "deleted": {"$ne": True}})
    if not doc or not role_sees(user.get("role"), doc.get("audience")):
        raise NotFoundError("Template")
    return doc


async def copy_from(actor: dict, source: str) -> dict:
    """An uploaded copy of any template, Hidden, to edit and show to anyone.
    The original never changes."""
    import asyncio

    from app.services import lawyer_library as lib
    from app.services import template_registry
    if source.startswith("up_"):
        src = await _get(source)
        label, category, html = src["label"], src.get("category") or "General", src.get("body_html") or ""
    elif source.startswith("lib_"):
        t = next((t for t in lib.library() if lib.flag_id(t["id"]) == source), None)
        if not t:
            raise NotFoundError("Template")
        label, category, html = t["name"], t["cat"], t["html"]
    else:
        if not template_registry.known(source) or source in template_registry.SYSTEM_ISSUED \
                or source in template_registry.FREEFORM:
            raise NotFoundError("Template")
        html = await asyncio.to_thread(registry_text, source)
        if not html:
            raise AppValidationError(
                "This template exists only as a PDF (calculated or in Urdu): it has no text to copy.")
        spec = template_registry.spec(source) or {}
        label, category = spec.get("label") or source, spec.get("category") or "General"
    if category not in CATEGORIES:
        category = "General"
    return await create(actor, label=f"Copy of {label}"[:120], category=category, audience="hidden",
                        plan="free", body_html=html, filename=None)


async def assert_plan(user: dict, doc: dict) -> None:
    from fastapi import HTTPException

    from app.services.template_access import _RANK, PLAN_NAMES, user_plan
    need = doc.get("plan") or "free"
    # A plan gates lawyers only; clients cannot buy one (2026-12-09).
    if need == "free" or user.get("role") != "lawyer":
        return
    if _RANK[await user_plan(user)] < _RANK[need]:
        raise HTTPException(status_code=403, detail={
            "code": "paid_template", "plan": need,
            "message": f"This template is available on the {PLAN_NAMES[need]} plan."})
