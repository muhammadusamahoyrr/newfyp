"""Pilot comparison of speech-to-text engines on OUR recordings (2026-12-07).

Why: published Urdu numbers are not comparable to our use. The UrduSpeech
benchmark that favours Gemini built its references by correcting Gemini's own
output (anchoring), and Urdu Sukhan's mixed-language result joins an Urdu clip
to an English clip rather than switching inside a sentence. So the only fair
test is the same audio, given to every engine, scored against references a
person wrote WITHOUT looking at any engine's output.

ENGINES
  groq     Whisper large-v3 on Groq, through the app's own whisper_service
           (language auto, Hindi re-read as Urdu) -- what the app uses today.
  gemini   Gemini with a VERBATIM-only prompt (no clean-up, no Roman
           conversion; that is a separate step, so the transcript is not
           paraphrased).
  sukhan   Urdu Sukhan ASR v1 run LOCALLY with faster-whisper (CPU, int8).
           Optional: pass --sukhan-model <path to its CTranslate2 folder>
           once access is granted (gated, CC BY-NC 4.0, non-commercial).

INPUT (a folder)
  references.csv   columns: file, reference, kind, keywords
                     kind      ur | en | mix | punjabi-accent | ... (free text, used to group)
                     keywords  names / case numbers / legal terms that must come out right, ";"-separated
  <the audio files named in `file`> (wav / webm / mp3 / m4a)

OUTPUT (written next to the input)
  bakeoff-results.csv   one row per clip and engine
  bakeoff-summary.md    per engine (and per kind): WER, CER, English-kept-in-Latin,
                        keyword hits, Hindi-script outputs, failures, median latency

WHERE THE AUDIO GOES (report this, not a guessed region)
  groq    https://api.groq.com/openai/v1/audio/transcriptions
  gemini  https://generativelanguage.googleapis.com (Gemini API)
  sukhan  nowhere -- this computer
  Use recordings made for the test, never a real client's matter.

USAGE
  cd backend
  ./venv/Scripts/python.exe scripts/voice_bakeoff.py <folder>
  ./venv/Scripts/python.exe scripts/voice_bakeoff.py <folder> --engines groq,gemini --sukhan-model D:/models/urdu-sukhan-ct2

This is a PILOT comparison: 10-15 clips show direction, not accuracy claims.
"""
from __future__ import annotations

import argparse
import asyncio
import base64
import csv
import re
import statistics
import sys
import time
import unicodedata
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

ENDPOINTS = {
    "groq": "https://api.groq.com/openai/v1/audio/transcriptions",
    "gemini": "https://generativelanguage.googleapis.com (Gemini API)",
    "sukhan": "local (this computer)",
}
MIME = {".wav": "audio/wav", ".webm": "audio/webm", ".mp3": "audio/mp3", ".m4a": "audio/mp4", ".ogg": "audio/ogg"}

GEMINI_PROMPT = (
    "Transcribe this audio VERBATIM, exactly as spoken. The speaker is Pakistani and may speak Urdu, "
    "English, or mix both inside one sentence.\n"
    "- Write Urdu words in Urdu script (never Hindi/Devanagari script).\n"
    "- Write English words in English (Latin) letters, as spoken -- do not translate or transliterate them.\n"
    "- Keep names, numbers and case numbers exactly as heard.\n"
    "- Do not correct grammar, summarise, translate or add anything. No commentary.\n"
    "Return only the transcript text."
)

# ── normalisation and metrics (pure; unit-tested) ──────────────────────────────

_URDU_FOLD = str.maketrans({
    "ي": "ی", "ى": "ی", "ك": "ک", "ه": "ہ", "ۀ": "ۂ", "ة": "ہ",
    "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
    "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
})
_DIACRITICS = re.compile("[\u064B-\u065F\u0670\u06D6-\u06ED]")
_PUNCT = re.compile(r"[^\w\s]|_", re.UNICODE)
_LATIN = re.compile(r"^[a-z0-9]+$")
_DEVANAGARI = re.compile("[\u0900-\u097F]")
_DIGIT_LETTER = re.compile(r"(?<=[0-9])(?=[a-z])|(?<=[a-z])(?=[0-9])")


def normalise(text: str) -> str:
    t = unicodedata.normalize("NFC", text or "").translate(_URDU_FOLD).lower()
    t = _DIACRITICS.sub("", t)
    t = t.replace(",", "")          # 300,000 -> 300000
    t = _PUNCT.sub(" ", t)
    t = _DIGIT_LETTER.sub(" ", t)   # 489F == 489-F == 489 F
    return " ".join(t.split())


def _edits(a: list, b: list) -> int:
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i] + [0] * len(b)
        for j, y in enumerate(b, 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y))
        prev = cur
    return prev[-1]


def wer(ref: str, hyp: str) -> float:
    r, h = normalise(ref).split(), normalise(hyp).split()
    return _edits(r, h) / max(1, len(r))


def cer(ref: str, hyp: str) -> float:
    r, h = list(normalise(ref).replace(" ", "")), list(normalise(hyp).replace(" ", ""))
    return _edits(r, h) / max(1, len(r))


def align(ref: list, hyp: list) -> list[tuple[int | None, int | None]]:
    """The word alignment behind WER: (ref index, hyp index) pairs along one
    minimum-edit path; None on the other side is a deletion / insertion."""
    n, m = len(ref), len(hyp)
    d = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        d[i][0] = i
    for j in range(m + 1):
        d[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ref[i - 1] != hyp[j - 1]))
    pairs, i, j = [], n, m
    while i or j:
        if i and j and d[i][j] == d[i - 1][j - 1] + (ref[i - 1] != hyp[j - 1]):
            pairs.append((i - 1, j - 1)); i -= 1; j -= 1
        elif i and d[i][j] == d[i - 1][j] + 1:
            pairs.append((i - 1, None)); i -= 1
        else:
            pairs.append((None, j - 1)); j -= 1
    return pairs[::-1]


def english_kept(ref: str, hyp: str) -> float | None:
    """Of the reference's English (Latin) words, the share that came out at
    the SAME place in the transcript, in Latin letters -- read off the WER
    alignment, so a repeated or reordered word elsewhere does not count.
    None when the reference has no English word. Relies on the reference
    rule (Urdu in Urdu script, English in Latin): a Latin word in the
    reference IS an English word."""
    r, h = normalise(ref).split(), normalise(hyp).split()
    eng = {i for i, w in enumerate(r) if _LATIN.match(w) and not w.isdigit()}
    if not eng:
        return None
    kept = sum(1 for ri, hi in align(r, h) if ri in eng and hi is not None and h[hi] == r[ri])
    return kept / len(eng)


def keyword_hits(keywords: str, hyp: str) -> tuple[int, int]:
    keys = [normalise(k) for k in (keywords or "").split(";") if k.strip()]
    h = " " + normalise(hyp) + " "
    return sum(1 for k in keys if f" {k} " in h), len(keys)


def has_devanagari(text: str) -> bool:
    return bool(_DEVANAGARI.search(text or ""))


# ── engines ───────────────────────────────────────────────────────────────────

async def run_groq(data: bytes, name: str) -> str:
    from app.services.whisper_service import transcribe_with_groq
    out = await transcribe_with_groq(data, name, "auto")
    return out.get("transcript", "")


def _gemini_model():
    from langchain_google_genai import ChatGoogleGenerativeAI
    from app.core.config import settings
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured")
    return ChatGoogleGenerativeAI(model=settings.gemini_model_main, google_api_key=settings.gemini_api_key,
                                  temperature=0, max_retries=1)


async def run_gemini(data: bytes, name: str, model) -> str:
    from langchain_core.messages import HumanMessage
    mime = MIME.get(Path(name).suffix.lower(), "audio/wav")
    msg = HumanMessage(content=[
        {"type": "text", "text": GEMINI_PROMPT},
        {"type": "media", "mime_type": mime, "data": base64.b64encode(data).decode()},
    ])
    res = await asyncio.to_thread(model.invoke, [msg])
    content = res.content
    if isinstance(content, list):
        content = " ".join(p.get("text", "") if isinstance(p, dict) else str(p) for p in content)
    return str(content).strip()


def _sukhan_model(path: str):
    from faster_whisper import WhisperModel
    return WhisperModel(path, device="cpu", compute_type="int8")


def sukhan_language(kind: str) -> str:
    """Urdu Sukhan is told the clip's language from the reference's `kind`:
    English for an English clip, Urdu for everything else (Urdu, mixed,
    accents). Forcing Urdu on an English clip would score it unfairly, while
    Groq and Gemini detect the language themselves. The language used is
    recorded in the results."""
    return "en" if (kind or "").strip().lower() in ("en", "english") else "ur"


async def run_sukhan(path: Path, model, language: str) -> str:
    def go():
        segments, _info = model.transcribe(str(path), language=language, beam_size=1, vad_filter=True)
        return " ".join(s.text.strip() for s in segments)
    return await asyncio.to_thread(go)


# ── the run ───────────────────────────────────────────────────────────────────

def _summary(rows: list[dict], engines: list[str]) -> str:
    def block(sel, title):
        lines = [f"### {title}", "",
                 "| Engine | Clips | WER | CER | English kept in Latin | Keyword hits | Hindi script | Failures | Median latency |",
                 "|---|---|---|---|---|---|---|---|---|"]
        for e in engines:
            rs = [r for r in sel if r["engine"] == e]
            ok = [r for r in rs if not r["error"]]
            if not rs:
                continue
            eng = [float(r["english_kept"]) for r in ok if r["english_kept"] != ""]
            kh = sum(int(r["keyword_hits"]) for r in ok); kt = sum(int(r["keyword_total"]) for r in ok)
            lines.append("| {e} | {n} | {w} | {c} | {en} | {kw} | {dv} | {f} | {lat} |".format(
                e=e, n=len(rs),
                w=f"{statistics.mean(float(r['wer']) for r in ok):.1%}" if ok else "–",
                c=f"{statistics.mean(float(r['cer']) for r in ok):.1%}" if ok else "–",
                en=f"{statistics.mean(eng):.0%}" if eng else "–",
                kw=f"{kh}/{kt}" if kt else "–",
                dv=sum(1 for r in ok if r["devanagari"] == "yes"),
                f=len(rs) - len(ok),
                lat=f"{statistics.median(float(r['latency_s']) for r in ok):.1f}s" if ok else "–"))
        return "\n".join(lines) + "\n"
    out = ["# Speech-to-text pilot comparison", "",
           "PILOT: a small set of our own recordings. It shows direction, not an accuracy claim.", "",
           "Where the audio went: " + "; ".join(f"**{e}** {ENDPOINTS[e]}" for e in engines), "",
           "Language: groq and gemini detect it themselves; sukhan is TOLD it from the clip's `kind` "
           "(English for `en`, Urdu otherwise) -- it was given that hint, the others were not.", "",
           block(rows, "All clips")]
    for kind in sorted({r["kind"] for r in rows}):
        out.append(block([r for r in rows if r["kind"] == kind], f"Kind: {kind}"))
    return "\n".join(out)


async def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("folder", type=Path)
    ap.add_argument("--engines", default="groq,gemini,sukhan")
    ap.add_argument("--sukhan-model", default="", help="path to Urdu Sukhan's CTranslate2 folder")
    args = ap.parse_args()

    from scripts.seed_demo_doc_flow import _load_overlay   # same settings the demo backend uses
    _load_overlay()

    folder: Path = args.folder
    refs = list(csv.DictReader(open(folder / "references.csv", encoding="utf-8-sig")))
    engines = [e.strip() for e in args.engines.split(",") if e.strip()]
    if "sukhan" in engines and not args.sukhan_model:
        print("sukhan skipped: no --sukhan-model given")
        engines.remove("sukhan")
    gem = _gemini_model() if "gemini" in engines else None
    suk = _sukhan_model(args.sukhan_model) if "sukhan" in engines else None

    rows = []
    for ref in refs:
        path = folder / ref["file"]
        data = path.read_bytes()
        for e in engines:
            t0 = time.perf_counter()
            hyp, err = "", ""
            try:
                if e == "groq":
                    hyp = await run_groq(data, path.name)
                elif e == "gemini":
                    hyp = await run_gemini(data, path.name, gem)
                elif e == "sukhan":
                    hyp = await run_sukhan(path, suk, sukhan_language(ref.get("kind", "")))
            except Exception as exc:   # noqa: BLE001 -- a failure is a result
                err = f"{type(exc).__name__}: {str(exc)[:120]}"
            lat = time.perf_counter() - t0
            hits, total = keyword_hits(ref.get("keywords", ""), hyp)
            ek = english_kept(ref["reference"], hyp) if not err else None
            rows.append({"file": ref["file"], "kind": ref.get("kind", ""), "engine": e,
                         "language_given": sukhan_language(ref.get("kind", "")) if e == "sukhan" else "auto",
                         "reference": ref["reference"], "hypothesis": hyp,
                         "wer": f"{wer(ref['reference'], hyp):.4f}" if not err else "",
                         "cer": f"{cer(ref['reference'], hyp):.4f}" if not err else "",
                         "english_kept": "" if ek is None else f"{ek:.4f}",
                         "keyword_hits": hits, "keyword_total": total,
                         "devanagari": "yes" if has_devanagari(hyp) else "no",
                         "latency_s": f"{lat:.2f}", "error": err})
            print(f"{ref['file']:28s} {e:7s} {lat:5.1f}s {'ERROR ' + err if err else hyp[:70]}")

    with open(folder / "bakeoff-results.csv", "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader(); w.writerows(rows)
    (folder / "bakeoff-summary.md").write_text(_summary(rows, engines), encoding="utf-8")
    print("\nwritten:", folder / "bakeoff-results.csv", "and", folder / "bakeoff-summary.md")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
