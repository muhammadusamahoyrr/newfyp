"""The pilot speech-to-text comparison scores fairly (2026-12-07). Offline."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "voice_bakeoff", Path(__file__).resolve().parents[1] / "scripts" / "voice_bakeoff.py")
vb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vb)


def test_urdu_letter_forms_numbers_and_punctuation_do_not_count_as_errors():
    # Arabic yeh/kaf vs Urdu, Urdu digits, a comma in a number, the Urdu full stop.
    assert vb.normalise("كيا ۳۰۰,۰۰۰ روپے؟") == vb.normalise("کیا 300000 روپے")
    assert vb.wer("Mera landlord, deposit!", "mera LANDLORD deposit") == 0.0


def test_wer_and_cer_count_word_and_letter_edits():
    assert vb.wer("a b c d", "a x c") == 0.5          # one substitution + one deletion
    assert vb.cer("abcd", "abxd") == 0.25
    assert vb.wer("", "anything") == 1.0               # nothing to match: every word is extra


def test_english_words_must_stay_in_latin_letters():
    ref = "میرا landlord deposit واپس نہیں کر رہا"
    assert vb.english_kept(ref, "میرا landlord deposit واپس نہیں کر رہا") == 1.0
    assert vb.english_kept(ref, "میرا لینڈلارڈ ڈپازٹ واپس نہیں کر رہا") == 0.0   # transliterated into Urdu
    assert vb.english_kept("سب اردو میں", "سب اردو میں") is None                # nothing English to keep


def test_keywords_names_and_case_numbers_are_matched_whole():
    hits, total = vb.keyword_hits("Kamran Aslam; 489-F; Gulberg",
                                  "Kamran Aslam ne 489 F ka case Gulberg mein kiya")
    assert (hits, total) == (3, 3)
    assert vb.keyword_hits("Aslam", "Aslamabad")[0] == 0   # a prefix is not a hit
    assert vb.keyword_hits("489 F", "Section 489F")[0] == 1  # written joined or apart, same section


def test_hindi_script_output_is_flagged():
    assert vb.has_devanagari("मेरा मकान") and not vb.has_devanagari("میرا مکان")


def test_english_kept_reads_the_alignment_not_anywhere_in_the_text():
    # "deposit" appears in the hypothesis, but in place of a different word;
    # at its own position the English word came out in Urdu letters.
    # References follow the rule: Urdu in Urdu script, English in Latin.
    ref = "میرے landlord نے deposit واپس نہیں کیا"
    hyp = "میرے landlord نے ڈپازٹ واپس نہیں کیا deposit"
    assert vb.english_kept(ref, hyp) == 0.5
    assert vb.english_kept("bail bail", "bail") == 0.5          # one copy is not two


def test_alignment_matches_wer():
    r, h = "a b c d".split(), "a x c".split()
    pairs = vb.align(r, h)
    edits = sum(1 for ri, hi in pairs if ri is None or hi is None or r[ri] != h[hi])
    assert edits == vb._edits(r, h) == 2


def test_urdu_sukhan_is_told_english_only_for_english_clips():
    assert vb.sukhan_language("en") == "en"
    assert vb.sukhan_language("English") == "en"
    for kind in ("ur", "mix", "punjabi-accent", ""):
        assert vb.sukhan_language(kind) == "ur"
