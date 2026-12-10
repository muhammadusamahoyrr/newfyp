"""A Word (.docx) copy of a document revision's TEXT (2026-12-10).

Built from the same sanitised HTML the editor shows (`_clean_draft_html`
output): headings, paragraphs, lists, line breaks, bold / italic / underline
and simple tables. It is a convenience copy for editing in Word; the PDF stays
the document of record.
"""
from __future__ import annotations

import io
import re
from html.parser import HTMLParser

from docx import Document
from docx.shared import Pt

_BLOCK = {"p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "pre"}
_HEAD = {"h1": 1, "h2": 2, "h3": 3, "h4": 4, "h5": 4, "h6": 4}
_INLINE = {"b": "bold", "strong": "bold", "i": "italic", "em": "italic", "u": "underline"}


class _Builder(HTMLParser):
    def __init__(self, doc):
        super().__init__(convert_charrefs=True)
        self.doc = doc
        self.para = None
        self.fmt = {"bold": 0, "italic": 0, "underline": 0}
        self.lists: list[str] = []
        self.table = None
        self.row = None
        self.cell = None
        self.skip = 0

    # -- helpers
    def _new_para(self, tag: str):
        if self.cell is not None:
            self.para = self.cell.add_paragraph() if self.cell.paragraphs[0].text else self.cell.paragraphs[0]
            return
        if tag in _HEAD:
            self.para = self.doc.add_heading(level=_HEAD[tag])
        elif tag == "li":
            style = "List Number" if self.lists and self.lists[-1] == "ol" else "List Bullet"
            self.para = self.doc.add_paragraph(style=style)
        else:
            self.para = self.doc.add_paragraph()

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
            return
        if tag in ("ul", "ol"):
            self.lists.append(tag)
        elif tag in _BLOCK:
            self._new_para(tag)
        elif tag in _INLINE:
            self.fmt[_INLINE[tag]] += 1
        elif tag == "br":
            if self.para is None:
                self._new_para("p")
            self.para.add_run().add_break()
        elif tag == "table":
            self.table = self.doc.add_table(rows=0, cols=0)
            self.table.style = "Table Grid"
        elif tag == "tr" and self.table is not None:
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.row.append([])

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = max(0, self.skip - 1)
            return
        if tag in ("ul", "ol") and self.lists:
            self.lists.pop()
        elif tag in _BLOCK:
            self.para = None
        elif tag in _INLINE:
            self.fmt[_INLINE[tag]] = max(0, self.fmt[_INLINE[tag]] - 1)
        elif tag == "tr" and self.table is not None and self.row is not None:
            cells = self.row
            self.row = None
            if not cells:
                return
            while len(self.table.columns) < len(cells):
                self.table.add_column(Pt(100))
            r = self.table.add_row()
            for i, text in enumerate(cells):
                r.cells[i].text = " ".join("".join(text).split())
        elif tag == "table":
            self.table = None
            self.para = None

    def handle_data(self, data):
        if self.skip:
            return
        if self.row is not None and self.row:
            self.row[-1].append(data)
            return
        text = re.sub(r"\s+", " ", data)
        if not text.strip() and self.para is None:
            return
        if self.para is None:
            self._new_para("p")
        run = self.para.add_run(text)
        run.bold = bool(self.fmt["bold"]) or None
        run.italic = bool(self.fmt["italic"]) or None
        run.underline = bool(self.fmt["underline"]) or None


def html_to_docx(title: str | None, html: str) -> bytes:
    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "Times New Roman"
    style.font.size = Pt(12)
    doc.core_properties.title = (title or "Document")[:200]
    doc.core_properties.author = "Attorney.AI"
    _Builder(doc).feed(html or "")
    if not any(p.text.strip() for p in doc.paragraphs) and not doc.tables:
        raise ValueError("no text")
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
